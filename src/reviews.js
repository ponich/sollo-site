// Customer reviews of products, stored in data/reviews.json (not in git, like leads).
// A new review is "pending" and appears on the site only after the owner approves it.
const fs = require('node:fs/promises');
const path = require('node:path');

const REVIEWS_FILE = path.join(__dirname, '..', 'data', 'reviews.json');
const STATUSES = ['pending', 'approved', 'rejected'];

async function readReviews() {
  try {
    return JSON.parse(await fs.readFile(REVIEWS_FILE, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

// Newest first
function approvedReviewsFor(reviews, productId) {
  return reviews
    .filter((review) => review.productId === productId && review.status === 'approved')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

// One write at a time, so two reviews sent together don't overwrite each other
let writeQueue = Promise.resolve();
function updateReviews(change) {
  const next = writeQueue.then(async () => {
    const reviews = await readReviews();
    const result = change(reviews);
    const temp = `${REVIEWS_FILE}.tmp`;
    await fs.writeFile(temp, JSON.stringify(reviews, null, 2));
    await fs.rename(temp, REVIEWS_FILE);
    return result;
  });
  writeQueue = next.catch(() => {});
  return next;
}

module.exports = { REVIEWS_FILE, STATUSES, readReviews, approvedReviewsFor, updateReviews };
