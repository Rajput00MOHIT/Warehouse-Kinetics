/**
 * Returns the calendar date (YYYY-MM-DD) for `now` in the given IANA timezone.
 * Falls back to UTC if the timezone is missing or invalid.
 */
export function getTodayDateStr(timeZone?: string | null, now: Date = new Date()): string {
  const tz = timeZone?.trim() || 'UTC';
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

/**
 * Normalizes a PostgreSQL DATE (returned as YYYY-MM-DD string) or Date into YYYY-MM-DD.
 */
export function toDateOnlyStr(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const str = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
    return str.slice(0, 10);
  }
  const parsed = new Date(str);
  return Number.isNaN(parsed.getTime()) ? str.slice(0, 10) : parsed.toISOString().slice(0, 10);
}

/**
 * Signed whole-day difference (targetDate - baseDate) between two YYYY-MM-DD strings.
 */
export function daysBetweenDateStrings(baseDateStr: string, targetDateStr: string): number {
  const baseMs = Date.parse(`${baseDateStr}T00:00:00.000Z`);
  const targetMs = Date.parse(`${targetDateStr}T00:00:00.000Z`);
  return Math.floor((targetMs - baseMs) / 86_400_000);
}
