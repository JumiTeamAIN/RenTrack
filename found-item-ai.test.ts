import assert from 'node:assert/strict';
import { analyzeWithCatalogFallback, classifyFoundItemError } from './server/foundItemAi';

async function main() {
  const attempts: boolean[] = [];
  const result = await analyzeWithCatalogFallback(async (tags) => {
    attempts.push(tags);
    return { itemType: 'Sunglasses', tags };
  });
  assert.deepEqual(attempts, [true]);
  assert.equal(result.tags, true);
  for (const failure of [{ status: 400 }, new SyntaxError('bad JSON'), new Error('AI_INVALID_RESPONSE')]) {
    attempts.length = 0;
    const recovered = await analyzeWithCatalogFallback(async (tags) => {
      attempts.push(tags);
      if (tags) throw failure;
      return { itemType: 'Sunglasses', tags };
    });
    assert.deepEqual(attempts, [true, false]);
    assert.equal(recovered.itemType, 'Sunglasses');
    assert.equal(recovered.tags, false);
  }
  for (const [failure, code] of [
    [{ status: 429 }, 'AI_QUOTA'],
    [new Error('RESOURCE_EXHAUSTED'), 'AI_QUOTA'],
    [{ status: 403 }, 'AI_ACCESS'],
    [{ status: 404 }, 'AI_MODEL_UNAVAILABLE'],
    [new Error('AI_TIMEOUT'), 'AI_TIMEOUT'],
    [{ status: 500 }, 'AI_TRANSIENT'],
  ] as const) {
    attempts.length = 0;
    assert.equal(classifyFoundItemError(failure), code);
    await assert.rejects(analyzeWithCatalogFallback(async (tags) => {
      attempts.push(tags);
      throw failure;
    }));
    assert.deepEqual(attempts, [true]);
  }
  attempts.length = 0;
  await assert.rejects(analyzeWithCatalogFallback(async (tags) => {
    attempts.push(tags);
    throw { status: 400 };
  }));
  assert.deepEqual(attempts, [true, false]);
  console.log('PASS: found item AI fallback and error classification (11 scenarios)');
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
