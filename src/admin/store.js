// Storage for the admin program: one JSON file in data/admin/ (kept out of git, since the repo is public).
// Every change goes through a queue and is written atomically (temp file + rename),
// and the previous version of each day is kept as a backup.
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const ADMIN_DIR = path.join(__dirname, '..', '..', 'data', 'admin');
const DB_FILE = path.join(ADMIN_DIR, 'db.json');
const BACKUP_DIR = path.join(ADMIN_DIR, 'backups');
const BACKUPS_KEPT = 30;

const DEFAULT_SETTINGS = {
  company: {
    name: '',
    edrpou: '',
    address: '',
    taxation: '',
    vatPayer: false,
    ipn: '',
    iban: '',
    bank: '',
    phone: '',
    email: '',
    directorPosition: 'Директор',
    director: '',
    basis: 'Статуту',
  },
  documents: {
    city: 'Київ',
    googleReviewUrl: '',
    invoiceValidDays: 3,
    defaultWarrantyMonths: 12,
    serviceAfterMonths: 12,
    deliveryTerm: 'протягом 5 робочих днів з дня оплати',
  },
  novaposhta: {
    apiKey: '',
    senderRef: '',
    contactSenderRef: '',
    senderPhone: '',
    citySenderRef: '',
    citySenderName: '',
    senderAddressRef: '',
    senderAddressName: '',
  },
};

function emptyDb() {
  return {
    version: 1,
    settings: structuredClone(DEFAULT_SETTINGS),
    counters: {},
    products: [],
    movements: [],
    clients: [],
    orders: [],
  };
}

// Fills in fields added in later versions without touching what is already saved
function withDefaults(db) {
  const base = emptyDb();
  const merged = { ...base, ...db };
  merged.settings = {
    company: { ...base.settings.company, ...(db.settings?.company || {}) },
    documents: { ...base.settings.documents, ...(db.settings?.documents || {}) },
    novaposhta: { ...base.settings.novaposhta, ...(db.settings?.novaposhta || {}) },
  };
  return merged;
}

let cache = null;
let queue = Promise.resolve();

async function load() {
  if (cache) return cache;
  try {
    cache = withDefaults(JSON.parse(await fs.readFile(DB_FILE, 'utf8')));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    cache = emptyDb();
  }
  return cache;
}

async function backupOnceADay() {
  const day = new Date().toISOString().slice(0, 10);
  const target = path.join(BACKUP_DIR, `db-${day}.json`);
  try {
    await fs.access(target);
    return;
  } catch {
    // no backup for today yet
  }
  try {
    await fs.mkdir(BACKUP_DIR, { recursive: true });
    await fs.copyFile(DB_FILE, target);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return;
  }
  const files = (await fs.readdir(BACKUP_DIR)).filter((f) => /^db-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
  for (const old of files.slice(0, Math.max(0, files.length - BACKUPS_KEPT))) {
    await fs.unlink(path.join(BACKUP_DIR, old)).catch(() => {});
  }
}

async function save(db) {
  await fs.mkdir(ADMIN_DIR, { recursive: true });
  await backupOnceADay();
  const tmp = `${DB_FILE}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(db, null, 1), { mode: 0o600 });
  await fs.rename(tmp, DB_FILE);
}

// Runs fn(db) under the write lock; whatever fn returns is passed back.
// If fn throws, nothing is saved and the in-memory copy is reloaded from disk.
function update(fn) {
  const run = queue.then(async () => {
    const db = await load();
    try {
      const result = await fn(db);
      await save(db);
      return result;
    } catch (error) {
      cache = null;
      throw error;
    }
  });
  queue = run.catch(() => {});
  return run;
}

async function read() {
  await queue;
  return load();
}

const newId = (prefix) => `${prefix}_${crypto.randomBytes(6).toString('hex')}`;

module.exports = { read, update, newId, DB_FILE, ADMIN_DIR, DEFAULT_SETTINGS };
