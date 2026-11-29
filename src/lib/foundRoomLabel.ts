// Only accept an explicitly labelled room, never a bare number or item serial.
export function parseFoundRoomLabel(raw: unknown): { roomNumber: string; locationFound: string } {
  const empty = { roomNumber: '', locationFound: '' };
  if (typeof raw !== 'string' || raw.length > 80) return empty;
  const match = /^(?:guest\s+room|room|rm\.?)\s*(?:no\.?\s*|#\s*)?([A-Z]?\d{1,8}[A-Z]?(?:-\d{1,4}[A-Z]?)?)$/i.exec(raw.trim());
  if (!match) return empty;
  const roomNumber = match[1].toUpperCase();
  return { roomNumber, locationFound: `Guest Room ${roomNumber}` };
}

// A finder name is an editable tag suggestion, never an authenticated identity.
export function parseFoundBySuggestion(raw: unknown, evidence: unknown, roomLabel: unknown): string {
  if (evidence !== 'explicit_finder' && !(evidence === 'housekeeping_tag' && parseFoundRoomLabel(roomLabel).roomNumber)) return '';
  if (typeof raw !== 'string' || raw.length > 120) return '';
  const name = raw.trim().replace(/,$/, '').trim().replace(/ +/g, ' ');
  if (!/^[\p{L}\p{M}][\p{L}\p{M} .’'-]*$/u.test(name) || /^(unknown|not sure|none|n\/a|guest|employee|housekeeping)$/i.test(name)) return '';
  return name;
}

// A missing finder must never silently inherit the logging employee's identity.
export const UNKNOWN_FINDER = 'Unknown';
export function normalizeFinderName(raw: unknown): string {
  if (typeof raw !== 'string') return UNKNOWN_FINDER;
  const name = raw.trim();
  return !name || /^unknown$/i.test(name) ? UNKNOWN_FINDER : name.slice(0, 120);
}

export const UNKNOWN_LOCATION = 'Unknown';
export function normalizeFoundLocation(raw: unknown): string {
  if (typeof raw !== 'string') return UNKNOWN_LOCATION;
  const value = raw.trim();
  return !value || /^unknown$/i.test(value) ? UNKNOWN_LOCATION : value.slice(0, 160);
}

// Accept a real ISO calendar date, not a guessed or impossible date.
export function parseFoundDate(raw: unknown): string {
  if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return '';
  const date = new Date(raw + 'T12:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === raw ? raw : '';
}
export function resolveFoundDate(raw: unknown, today: string): string {
  const date = parseFoundDate(raw);
  return date && date <= today ? date : today;
}

export function parseFoundLocationSuggestion(raw: unknown): string {
  if (typeof raw !== 'string' || raw.length > 160) return '';
  const value = raw.trim();
  if (!value || /^(unknown|none|n\/a|not sure)$/i.test(value) || /[<>\r\n]/.test(value)) return '';
  return value;
}
