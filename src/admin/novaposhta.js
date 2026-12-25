// Nova Poshta API 2.0 (https://developers.novaposhta.ua): cities, branches, sender details,
// creating a waybill (ТТН), its label and its status. The API key lives only in the program's settings.
const API_URL = 'https://api.novaposhta.ua/v2.0/json/';

class NovaPoshtaError extends Error {}

function connectionError(error) {
  if (error.name === 'TimeoutError') throw error;
  throw new NovaPoshtaError("Не вдалося з'єднатися з Новою Поштою, спробуйте ще раз");
}

async function call(apiKey, modelName, calledMethod, methodProperties = {}) {
  if (!apiKey) throw new NovaPoshtaError('Вкажіть API-ключ Нової Пошти в налаштуваннях');
  const response = await fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ apiKey, modelName, calledMethod, methodProperties }),
    signal: AbortSignal.timeout(20000),
  }).catch(connectionError);
  if (!response.ok) throw new NovaPoshtaError(`Нова Пошта не відповіла (HTTP ${response.status})`);
  const result = await response.json();
  if (!result.success) {
    const message = [...(result.errors || []), ...(result.warnings || [])].filter((m) => typeof m === 'string').join('; ');
    throw new NovaPoshtaError(message || 'Нова Пошта повернула помилку');
  }
  return result.data || [];
}

async function searchCities(apiKey, query) {
  const data = await call(apiKey, 'Address', 'getCities', { FindByString: query, Limit: '20' });
  return data.map((c) => ({ ref: c.Ref, name: c.Description, area: c.AreaDescription || '', type: c.SettlementTypeDescription || '' }));
}

async function searchWarehouses(apiKey, cityRef, query = '') {
  const data = await call(apiKey, 'Address', 'getWarehouses', { CityRef: cityRef, FindByString: query, Limit: '50' });
  return data.map((w) => ({ ref: w.Ref, name: w.Description, number: w.Number, maxWeight: Number(w.PlaceMaxWeightAllowed) || null }));
}

// The sender (the company's own counterparty in the business cabinet) and its contact persons
async function senderInfo(apiKey) {
  const senders = await call(apiKey, 'Counterparty', 'getCounterparties', { CounterpartyProperty: 'Sender', Page: '1' });
  const result = [];
  for (const s of senders.slice(0, 5)) {
    const contacts = await call(apiKey, 'Counterparty', 'getCounterpartyContactPersons', { Ref: s.Ref, Page: '1' });
    result.push({
      ref: s.Ref,
      name: s.Description,
      contacts: contacts.map((c) => ({ ref: c.Ref, name: c.Description, phone: c.Phones || '' })),
    });
  }
  return result;
}

function splitName(fullName) {
  const parts = String(fullName || '').trim().split(/\s+/);
  return { lastName: parts[0] || '', firstName: parts[1] || parts[0] || '', middleName: parts.slice(2).join(' ') };
}

const npPhone = (phone) => {
  const digits = String(phone || '').replace(/\D/g, '');
  if (/^380\d{9}$/.test(digits)) return digits;
  if (/^0\d{9}$/.test(digits)) return `38${digits}`;
  return digits;
};

const npDate = (d = new Date()) => d.toLocaleDateString('uk-UA', { timeZone: 'Europe/Kyiv', day: '2-digit', month: '2-digit', year: 'numeric' });

// Creates the recipient as a private person, then the waybill «відділення — відділення»
async function createWaybill(np, input) {
  const { apiKey } = np;
  for (const key of ['senderRef', 'contactSenderRef', 'citySenderRef', 'senderAddressRef', 'senderPhone']) {
    if (!np[key]) throw new NovaPoshtaError('Заповніть дані відправника Нової Пошти в налаштуваннях');
  }
  const name = splitName(input.recipientName);
  const recipientPhone = npPhone(input.recipientPhone);
  if (!/^380\d{9}$/.test(recipientPhone)) throw new NovaPoshtaError('Телефон отримувача має бути українським номером');
  if (!input.cityRef || !input.warehouseRef) throw new NovaPoshtaError('Оберіть місто і відділення отримувача');
  const [recipient] = await call(apiKey, 'Counterparty', 'save', {
    FirstName: name.firstName,
    LastName: name.lastName,
    MiddleName: name.middleName,
    Phone: recipientPhone,
    Email: '',
    CounterpartyType: 'PrivatePerson',
    CounterpartyProperty: 'Recipient',
  });
  const contactRef = recipient?.ContactPerson?.data?.[0]?.Ref;
  if (!recipient?.Ref || !contactRef) throw new NovaPoshtaError('Нова Пошта не створила отримувача');
  const weight = Math.max(0.1, Number(input.weight) || 1);
  const seats = Math.max(1, Math.round(Number(input.seats) || 1));
  const props = {
    PayerType: input.payer === 'Sender' ? 'Sender' : 'Recipient',
    PaymentMethod: 'Cash',
    DateTime: npDate(),
    CargoType: weight > 30 ? 'Cargo' : 'Parcel',
    Weight: String(weight),
    ServiceType: 'WarehouseWarehouse',
    SeatsAmount: String(seats),
    Description: String(input.description || 'Обладнання для резервного живлення').slice(0, 100),
    Cost: String(Math.max(1, Math.round(Number(input.declaredCost) || 1))),
    CitySender: np.citySenderRef,
    Sender: np.senderRef,
    SenderAddress: np.senderAddressRef,
    ContactSender: np.contactSenderRef,
    SendersPhone: npPhone(np.senderPhone),
    CityRecipient: input.cityRef,
    Recipient: recipient.Ref,
    RecipientAddress: input.warehouseRef,
    ContactRecipient: contactRef,
    RecipientsPhone: recipientPhone,
  };
  const dims = ['length', 'width', 'height'].map((k) => Number(input[k]) || 0);
  if (dims.every((v) => v > 0)) {
    props.OptionsSeat = Array.from({ length: seats }, () => ({
      volumetricLength: String(dims[0]),
      volumetricWidth: String(dims[1]),
      volumetricHeight: String(dims[2]),
      weight: String(Math.round((weight / seats) * 100) / 100),
    }));
  }
  const cod = Math.round(Number(input.codAmount) || 0);
  if (cod > 0) {
    props.BackwardDeliveryData = [{ PayerType: 'Recipient', CargoType: 'Money', RedeliveryString: String(cod) }];
  }
  const [doc] = await call(apiKey, 'InternetDocument', 'save', props);
  if (!doc?.IntDocNumber) throw new NovaPoshtaError('Нова Пошта не повернула номер ТТН');
  return {
    number: doc.IntDocNumber,
    ref: doc.Ref,
    cost: Number(doc.CostOnSite) || null,
    estimatedDelivery: doc.EstimatedDeliveryDate || null,
    city: input.cityName || '',
    warehouse: input.warehouseName || '',
    weight,
    seats,
    codAmount: cod || 0,
    payer: props.PayerType,
    createdAt: new Date().toISOString(),
    status: 'Створено',
  };
}

async function trackingStatus(apiKey, number, phone) {
  const [doc] = await call(apiKey, 'TrackingDocument', 'getStatusDocuments', { Documents: [{ DocumentNumber: number, Phone: npPhone(phone) }] });
  return doc ? { status: doc.Status, statusCode: doc.StatusCode, updatedAt: new Date().toISOString() } : null;
}

// The 100×100 label as PDF, fetched on the server so the API key never reaches the browser
async function labelPdf(apiKey, ref) {
  const url = `https://my.novaposhta.ua/orders/printMarking100x100/orders[]/${encodeURIComponent(ref)}/type/pdf/apiKey/${encodeURIComponent(apiKey)}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(20000) }).catch(connectionError);
  const type = response.headers.get('content-type') || '';
  if (!response.ok || !type.includes('pdf')) throw new NovaPoshtaError('Не вдалося отримати наліпку з Нової Пошти');
  return Buffer.from(await response.arrayBuffer());
}

module.exports = { searchCities, searchWarehouses, senderInfo, createWaybill, trackingStatus, labelPdf, NovaPoshtaError };
