import assert from 'node:assert/strict';
import { chooseFallback, executeReliableAi, type AiAttemptEvent } from './server/aiReliability';

const flash = 'gemini-3.1-flash-lite', hydrogen = 'gemini-4-hydrogen';
const allowed = new Set([flash, hydrogen, 'gemini-4-neon']);
assert.equal(chooseFallback(hydrogen, undefined, allowed), flash);
assert.equal(chooseFallback(flash, undefined, allowed), hydrogen);
assert.equal(chooseFallback(flash, 'off', allowed), null);
assert.equal(chooseFallback(flash, flash, allowed), null);
assert.equal(chooseFallback(flash, 'invalid', allowed), null);
assert.equal(chooseFallback(flash, 'gemini-4-neon', allowed), 'gemini-4-neon');

async function main() {
  const events: AiAttemptEvent[] = [];
  const options = {primary: flash, fallback: hydrogen, onAttempt: (event: AiAttemptEvent) => events.push(event)};
  const first = await executeReliableAi({...options, operation: async () => ({itemType: 'Sunglasses'})});
  assert.equal(first.modelUsed, flash); assert.equal(first.aiAttempts, 1); assert.equal(first.fallbackUsed, false);
  for (const failure of [{status: 404}, {status: 503}, {status: 500}]) {
    events.length = 0;
    const result = await executeReliableAi({...options, operation: async ({model}) => {
      if (model === flash) throw failure;
      return {itemType: 'Sunglasses'};
    }});
    assert.equal(result.modelUsed, hydrogen); assert.equal(result.aiAttempts, 2); assert.equal(result.fallbackUsed, true);
    assert.deepEqual(events.map(e => e.model), [flash, hydrogen]);
    assert.equal(events[1].outcome, 'success');
  }
  for (const failure of [{status: 400}, new SyntaxError('invalid'), new Error('AI_INVALID_RESPONSE')]) {
    events.length = 0;
    const result = await executeReliableAi({...options, catalogCompatibility: true, operation: async ({model, includeTags}) => {
      assert.equal(model, flash);
      if (includeTags) throw failure;
      return {tagExtractionAvailable: false};
    }});
    assert.equal(result.tagExtractionAvailable, false); assert.equal(result.modelUsed, flash); assert.equal(result.aiAttempts, 2);
  }
  for (const failure of [{status: 429}, {status: 403}, {status: 401}, new Error('AI_TIMEOUT'), new Error('unknown')]) {
    events.length = 0;
    await assert.rejects(executeReliableAi({...options, operation: async () => { throw failure; }}));
    assert.equal(events.length, 1);
  }
  events.length = 0;
  await assert.rejects(executeReliableAi({...options, operation: async () => {throw {status: 503};}}));
  assert.equal(events.length, 2);
  events.length = 0;
  await assert.rejects(executeReliableAi({...options, fallback: null, operation: async () => {throw {status: 503};}}));
  assert.equal(events.length, 1);
  let signal: AbortSignal | undefined;
  events.length = 0;
  await assert.rejects(executeReliableAi({...options, primaryTimeoutMs: 10, totalTimeoutMs: 20, operation: ({signal: s}) => {
    signal = s; return new Promise<never>(() => {});
  }}), /AI_TIMEOUT/);
  assert.equal(signal?.aborted, true); assert.equal(events.length, 1);
  assert.equal(events[0].outcome, 'AI_TIMEOUT');
  events.length = 0;
  await assert.rejects(executeReliableAi({...options, totalTimeoutMs: 0, operation: async () => ({})}), /AI_TIMEOUT/);
  assert.equal(events.length, 0);
  console.log('PASS AI reliability policy, bounded attempts, fallback selection, timeout cancellation and telemetry');
}
main().catch(error => {console.error(error); process.exitCode = 1;});
