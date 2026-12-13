/** Logger JSON cu mascarea datelor sensibile (parole, tokenuri, chei, cookie-uri, emailuri). */
const SENSITIVE = /pass|token|secret|authorization|cookie|api[-_]?key|signature|card|cvc|client_secret/i;
const EMAIL = /([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g;
const LONG_HEX = /\b[0-9a-f]{40,}\b/gi;
const STRIPE_KEY = /\b(sk|pk|rk|whsec)_(live|test)?_?[A-Za-z0-9]{8,}\b/g;
export function redactString(s: string): string { return s.replace(EMAIL, '$1***@$2').replace(LONG_HEX, '[token]').replace(STRIPE_KEY, '[key]'); }
export function redact(v: unknown, depth = 0): unknown {
  if (v == null || depth > 5) return v;
  if (typeof v === 'string') return redactString(v);
  if (v instanceof Error) return { name: v.name, message: redactString(v.message) };
  if (Array.isArray(v)) return v.slice(0, 20).map((x) => redact(x, depth + 1));
  if (typeof v === 'object') return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, SENSITIVE.test(k) ? '[redacted]' : redact(x, depth + 1)]));
  return v;
}
type Level = 'info' | 'warn' | 'error';
export function log(level: Level, msg: string, ctx: Record<string, unknown> = {}) {
  const line = JSON.stringify({ t: new Date().toISOString(), level, msg: redactString(msg), ...(redact(ctx) as object) });
  (level === 'error' ? console.error : level === 'warn' ? console.warn : console.log)(line);
}
