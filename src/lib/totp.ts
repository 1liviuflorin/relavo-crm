import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32Encode(buf: Buffer): string {
  let bits = 0, v = 0, out = '';
  for (const b of buf) { v = (v << 8) | b; bits += 8; while (bits >= 5) { out += A[(v >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits > 0) out += A[(v << (5 - bits)) & 31];
  return out;
}
export function base32Decode(s: string): Buffer {
  let bits = 0, v = 0; const out: number[] = [];
  for (const ch of s.replace(/=+$/, '').toUpperCase()) { const i = A.indexOf(ch); if (i < 0) throw new Error('base32 invalid'); v = (v << 5) | i; bits += 5; if (bits >= 8) { out.push((v >>> (bits - 8)) & 255); bits -= 8; } }
  return Buffer.from(out);
}
export const newTotpSecret = () => base32Encode(randomBytes(20));
export function hotp(secret: Buffer, counter: bigint, digits = 6): string {
  const c = Buffer.alloc(8); c.writeBigUInt64BE(counter);
  const h = createHmac('sha1', secret).update(c).digest();
  const o = h[h.length - 1]! & 15;
  const code = ((h[o]! & 0x7f) << 24) | (h[o + 1]! << 16) | (h[o + 2]! << 8) | h[o + 3]!;
  return String(code % 10 ** digits).padStart(digits, '0');
}
export function totp(secretB32: string, atMs = Date.now(), digits = 6): string { return hotp(base32Decode(secretB32), BigInt(Math.floor(atMs / 30000)), digits); }
export function verifyTotp(secretB32: string, code: string, atMs = Date.now(), window = 1): boolean {
  if (!/^\d{6}$/.test(code)) return false;
  for (let w = -window; w <= window; w++) {
    const exp = Buffer.from(totp(secretB32, atMs + w * 30000)); if (timingSafeEqual(exp, Buffer.from(code))) return true;
  }
  return false;
}
export const otpauthUri = (secret: string, email: string, issuer = 'Relavo') =>
  `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(email)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}`;
