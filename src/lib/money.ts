/** Bani în unități minore (bani/cenți) ca bigint. Oglindește exact calculele din DB (quote_item_amounts). */
export type Minor = bigint;

/** Împărțire cu rotunjire "half away from zero" pentru valori nenegative. */
function divRound(n: bigint, d: bigint): bigint { return (2n * n + d) / (2n * d); }

/** "1.5" -> 1500n (mii). Acceptă max 3 zecimale; respinge restul în loc să rotunjească tăcut. */
export function parseQtyMilli(qty: string | number): bigint {
  const s = String(qty).trim().replace(',', '.');
  if (!/^\d+(\.\d{1,3})?$/.test(s)) throw new Error(`cantitate invalidă: ${qty}`);
  const [i = '0', f = ''] = s.split('.');
  return BigInt(i) * 1000n + BigInt(f.padEnd(3, '0'));
}

export interface LineInput { qty: string | number; unitPriceMinor: Minor; discountBp?: number; taxBp?: number }
export interface LineTotals { grossMinor: Minor; discountMinor: Minor; taxMinor: Minor; totalMinor: Minor }

export function lineTotals(l: LineInput): LineTotals {
  const discountBp = BigInt(l.discountBp ?? 0), taxBp = BigInt(l.taxBp ?? 0);
  if (discountBp < 0n || discountBp > 10000n || taxBp < 0n || taxBp > 10000n) throw new Error('procent invalid');
  if (l.unitPriceMinor < 0n) throw new Error('preț negativ');
  const gross = divRound(parseQtyMilli(l.qty) * l.unitPriceMinor, 1000n);
  const discount = divRound(gross * discountBp, 10000n);
  const net = gross - discount;
  const tax = divRound(net * taxBp, 10000n);
  return { grossMinor: gross, discountMinor: discount, taxMinor: tax, totalMinor: net + tax };
}

export function sumLines(lines: LineInput[]): LineTotals {
  return lines.map(lineTotals).reduce((a, b) => ({
    grossMinor: a.grossMinor + b.grossMinor, discountMinor: a.discountMinor + b.discountMinor,
    taxMinor: a.taxMinor + b.taxMinor, totalMinor: a.totalMinor + b.totalMinor,
  }), { grossMinor: 0n, discountMinor: 0n, taxMinor: 0n, totalMinor: 0n });
}

const CURRENCY_DECIMALS: Record<string, number> = { RON: 2, EUR: 2, USD: 2, GBP: 2, HUF: 2 };
/** Afișare; nu adună monede diferite. */
export function formatMoney(minor: Minor | number | string, currency: string, locale = 'ro-RO'): string {
  const dec = CURRENCY_DECIMALS[currency] ?? 2;
  const v = Number(BigInt(minor)) / 10 ** dec;
  return new Intl.NumberFormat(locale, { style: 'currency', currency, minimumFractionDigits: dec }).format(v);
}

/** Text introdus de utilizator ("1.234,56", "1,234.56", "1234.5") -> unități minore. Ambiguitățile se resping. */
export function parseMoneyToMinor(input: string): bigint {
  let s = input.trim().replace(/\s|\u00a0/g, '').replace(/(lei|ron|eur|€|\$)$/i, '');
  if (!/^-?[\d.,]+$/.test(s) || s === '') throw new Error(`sumă invalidă: ${input}`);
  const lastDot = s.lastIndexOf('.'), lastComma = s.lastIndexOf(',');
  const sep = Math.max(lastDot, lastComma);
  let intPart = s, frac = '';
  if (sep >= 0) {
    const after = s.length - sep - 1;
    const sepChar = s[sep]!;
    const other = sepChar === '.' ? ',' : '.';
    if (s.includes(other) || after !== 3 || s.indexOf(sepChar) !== sep) { // separator zecimal clar
      if (after > 2 || s.split(sepChar).length > 2) throw new Error(`sumă ambiguă: ${input}`);
      intPart = s.slice(0, sep); frac = s.slice(sep + 1);
    } else {
      throw new Error(`sumă ambiguă (zecimală sau mii?): ${input}`);
    }
  }
  intPart = intPart.replace(/[.,]/g, '');
  const neg = intPart.startsWith('-'); intPart = intPart.replace('-', '');
  const minor = BigInt(intPart || '0') * 100n + BigInt(frac.padEnd(2, '0') || '0');
  return neg ? -minor : minor;
}
