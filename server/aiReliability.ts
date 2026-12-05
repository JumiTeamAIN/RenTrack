import { classifyFoundItemError } from './foundItemAi.ts';

export type AiAttempt = { model: string; includeTags: boolean; signal: AbortSignal; recordUsage: (usage:unknown)=>void };
export type AiAttemptEvent = { model: string; attempt: number; outcome: string; elapsedMs: number; usage?:unknown };

export function chooseFallback(primary: string, configured: string | undefined, allowed: ReadonlySet<string>): string | null {
  const requested = configured?.trim();
  if (requested === 'off') return null;
  const candidate = requested || (primary === 'gemini-3.1-flash-lite' ? 'gemini-4-hydrogen' : 'gemini-3.1-flash-lite');
  return candidate !== primary && allowed.has(candidate) ? candidate : null;
}

export async function executeReliableAi<T>(options: {
  primary: string; fallback: string | null; catalogCompatibility?: boolean;
  operation: (attempt: AiAttempt) => Promise<T>;
  primaryTimeoutMs?: number; totalTimeoutMs?: number;
  onAttempt?: (event: AiAttemptEvent) => void;
}): Promise<T & { modelUsed: string; fallbackUsed: boolean; aiAttempts: number }> {
  const started = Date.now();
  const total = options.totalTimeoutMs ?? 60000;
  let model = options.primary;
  let includeTags = true;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const remaining = total - (Date.now() - started);
    if (remaining <= 0) throw new Error('AI_TIMEOUT');
    const timeout = Math.min(remaining, options.primaryTimeoutMs ?? 45000);
    const controller = new AbortController();
    const attemptStart = Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let usage:unknown;
    let reported=false;
    const report = (outcome: string) => {
      reported=true;
      try { options.onAttempt?.({model, attempt, outcome, elapsedMs: Date.now() - attemptStart,usage}); } catch { /* telemetry must not fail intake */ }
    };
    try {
      const result = await Promise.race([
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => { reject(new Error('AI_TIMEOUT')); controller.abort(); }, timeout);
        }),
        Promise.resolve().then(() => options.operation({model, includeTags, signal: controller.signal,recordUsage: value=>{if(!reported)usage=value;}})),
      ]);
      report('success');
      return { ...result, modelUsed: model, fallbackUsed: attempt > 1, aiAttempts: attempt };
    } catch (error) {
      const code = classifyFoundItemError(error);
      report(code);
      if (attempt === 2) throw error;
      if (options.catalogCompatibility && (code === 'AI_REQUEST_REJECTED' || code === 'AI_INVALID_RESPONSE')) {
        includeTags = false;
      } else if (options.fallback && options.fallback !== model && ['AI_MODEL_UNAVAILABLE','AI_TRANSIENT','AI_REQUEST_REJECTED','AI_INVALID_RESPONSE'].includes(code)) {
        model = options.fallback;
      } else {
        // No automatic retry after timeout, quota, access rejection or unknown errors.
        throw error;
      }
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }
  throw new Error('AI_FAILED');
}
