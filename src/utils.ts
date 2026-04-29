export function isValidHexColor(v: unknown): boolean {
  return typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v);
}

export function isValidDateString(v: unknown): boolean {
  if (v === null || v === undefined || v === '') return true; // treated as null
  if (typeof v !== 'string') return false;
  return /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
}

export function normalizeNullableString(v: unknown): string | null {
  if (v === undefined) return undefined as unknown as null; // caller checks undefined separately
  if (v === null || v === '') return null;
  return String(v);
}

export function jsonError(c: { json: (o: unknown, s?: number) => Response }, message: string, status = 400) {
  return c.json({ error: message }, status);
}
