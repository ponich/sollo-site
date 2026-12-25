const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const site = require('../src/site');
const { readReviews, approvedReviewsFor } = require('../src/reviews');
const { thankYouPage, THANKS_PATH, extraPages, servicesPage, SERVICES_PATH, prepareProjects, projectsListPage, projectPage, projectPath, PROJECTS_PATH, prepareCatalog, homePage, categoryPage, productPage, notFoundPage, categoryPath, productPath, absoluteUrl, CATEGORIES } = require('../src/render');

const ROOT = path.join(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const DIST_DIR = path.join(ROOT, 'dist');
const PRODUCTS_FILE = path.join(ROOT, 'data', 'products.json');
const PROJECTS_FILE = path.join(ROOT, 'data', 'projects.json');

async function writePage(urlPath, html) {
  const file = path.join(DIST_DIR, urlPath, urlPath.endsWith('/') ? 'index.html' : '');
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, html);
}

async function assetVersion() {
  const hash = crypto.createHash('sha1');
  // Only top-level files (CSS, JS) are versioned; folders such as products/ hold images.
  for (const entry of await fs.readdir(PUBLIC_DIR, { withFileTypes: true })) {
    if (entry.isFile()) hash.update(await fs.readFile(path.join(PUBLIC_DIR, entry.name)));
  }
  return hash.digest('hex').slice(0, 10);
}

function sitemap(paths, lastmod) {
  const urls = paths.map((p) => `  <url><loc>${absoluteUrl(p)}</loc><lastmod>${lastmod}</lastmod></url>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

function robots() {
  if (site.noindexAll) return 'User-agent: *\nDisallow: /\n';
  return `User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /admin/\n\nSitemap: ${absoluteUrl('/sitemap.xml')}\n`;
}

async function loadData() {
  const products = prepareCatalog(JSON.parse(await fs.readFile(PRODUCTS_FILE, 'utf8')));
  const projects = prepareProjects(JSON.parse(await fs.readFile(PROJECTS_FILE, 'utf8')), products);
  const reviews = await readReviews();
  return { products, projects, reviews, version: await assetVersion() };
}

async function build() {
  const { products, projects, reviews, version } = await loadData();
  await fs.rm(DIST_DIR, { recursive: true, force: true });
  await fs.cp(PUBLIC_DIR, DIST_DIR, { recursive: true });

  const pages = [['/', homePage(products, projects, version)]];
  for (const category of Object.keys(CATEGORIES)) pages.push([categoryPath(category), categoryPage(category, products, version)]);
  for (const product of products) pages.push([productPath(product), productPage(product, products, projects, version, approvedReviewsFor(reviews, product.id))]);
  pages.push([PROJECTS_PATH, projectsListPage(projects, version)]);
  pages.push([SERVICES_PATH, servicesPage(version)]);
  pages.push([extraPages.OSBB_PATH, extraPages.osbbPage(products, version)]);
  pages.push([extraPages.BUSINESS_PATH, extraPages.businessPage(products, version)]);
  pages.push([extraPages.ARTICLES_PATH, extraPages.articlesListPage(version)]);
  for (const article of extraPages.ARTICLES) pages.push([extraPages.articlePath(article), extraPages.articlePage(article, products, version)]);
  for (const project of projects) pages.push([projectPath(project), projectPage(project, projects, version)]);

  await Promise.all(pages.map(([urlPath, html]) => writePage(urlPath, html)));
  await writePage('/404.html', notFoundPage(version));
  // Not in the sitemap: the thank-you page is noindex and only reached after sending a lead
  await writePage(THANKS_PATH, thankYouPage(version));
  await fs.writeFile(path.join(DIST_DIR, 'sitemap.xml'), sitemap(pages.map(([p]) => p).filter((p) => !projects.some((project) => project.draft && projectPath(project) === p)), new Date().toISOString().slice(0, 10)));
  await fs.writeFile(path.join(DIST_DIR, 'robots.txt'), robots());
  return pages.length;
}

// After a review is approved or removed: re-render only that product page, without touching the rest of dist/
async function rebuildProductPage(productId) {
  const { products, projects, reviews, version } = await loadData();
  const product = products.find((p) => p.id === productId);
  if (!product) return false;
  const file = path.join(DIST_DIR, productPath(product), 'index.html');
  const temp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(temp, productPage(product, products, projects, version, approvedReviewsFor(reviews, product.id)));
  await fs.rename(temp, file);
  return true;
}

if (require.main === module) {
  build()
    .then((count) => console.log(`Зібрано ${count} сторінок у dist/`))
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}

module.exports = { build, rebuildProductPage, DIST_DIR };
