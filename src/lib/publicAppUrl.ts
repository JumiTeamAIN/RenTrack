// Public links must use a real HTTPS deployment, never a guessed preview address.
export function normalizePublicAppUrl(raw?: string | null): string {
  if (!raw) return '';
  try {
    const url = new URL(raw.trim());
    const host = url.hostname.toLowerCase();
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
        url.search || url.hash || url.pathname !== '/' ||
        host.startsWith('ais-dev-') || host === 'aistudio.google.com' ||
        host === 'localhost' || !host.includes('.') || host.endsWith('.localhost') ||
        host.endsWith('.local')) return '';
    return url.origin;
  } catch {
    return '';
  }
}

export function selectPublicAppUrl(...candidates: (string | null | undefined)[]): string {
  for (const candidate of candidates) {
    const normalized = normalizePublicAppUrl(candidate);
    if (normalized) return normalized;
  }
  return '';
}
