// Runs iteratorFn over items with a bounded number of concurrent workers.
export async function asyncPool(poolLimit, items, iteratorFn) {
  const results = new Array(items.length);
  let cursor = 0;

  async function worker() {
    while (cursor < items.length) {
      const index = cursor++;
      results[index] = await iteratorFn(items[index], index);
    }
  }

  const workers = Array.from({ length: Math.min(poolLimit, items.length) }, worker);
  await Promise.all(workers);
  return results;
}
