// Keep provider error details (which can contain sensitive content) out of responses and logs.
export function classifyFoundItemError(error: unknown): string {
  const e = error as {status?: unknown; code?: unknown; message?: unknown} | null;
  const status = Number(e?.status ?? e?.code ?? 0);
  const message = typeof e?.message === 'string' ? e.message : '';
  if (message === 'AI_TIMEOUT') return 'AI_TIMEOUT';
  if (status === 429 || /RESOURCE_EXHAUSTED|quota exceeded|rate limit/i.test(message)) return 'AI_QUOTA';
  if (status === 401 || status === 403 || /API_KEY_INVALID|PERMISSION_DENIED|UNAUTHENTICATED/i.test(message)) return 'AI_ACCESS';
  if (status === 404 || /NOT_FOUND/i.test(message)) return 'AI_MODEL_UNAVAILABLE';
  if ([500, 502, 503, 504].includes(status) || /\bUNAVAILABLE\b|\bINTERNAL\b|\bBAD_GATEWAY\b/i.test(message)) return 'AI_TRANSIENT';
  if (error instanceof SyntaxError || message === 'AI_INVALID_RESPONSE') return 'AI_INVALID_RESPONSE';
  if (status === 400 || /INVALID_ARGUMENT/i.test(message)) return 'AI_REQUEST_REJECTED';
  return 'AI_FAILED';
}

export async function analyzeWithCatalogFallback<T>(analyze: (includeTags: boolean) => Promise<T>): Promise<T> {
  try {
    return await analyze(true);
  } catch (error) {
    const code = classifyFoundItemError(error);
    if (code !== 'AI_REQUEST_REJECTED' && code !== 'AI_INVALID_RESPONSE') throw error;
    // At most one compatibility attempt. Do not retry quota, credentials, model or timeout errors.
    return analyze(false);
  }
}
