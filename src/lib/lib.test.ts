import { describe, expect, it } from 'vitest';
import { lineTotals, parseMoneyToMinor, sumLines, formatMoney } from './money';
import { neutralizeCell, parseCsv, toCsv } from './csv';
import { hashPassword, verifyPassword } from './password';
import { base32Decode, base32Encode, hotp, totp, verifyTotp } from './totp';

describe('bani', () => {
  it('calculează linia exact ca în DB (exemplele din testele de integrare)', () => {
    expect(lineTotals({ qty: 3, unitPriceMinor: 100000n, discountBp: 1000, taxBp: 1900 })).toEqual({ grossMinor: 300000n, discountMinor: 30000n, taxMinor: 51300n, totalMinor: 321300n });
    expect(lineTotals({ qty: '1.5', unitPriceMinor: 3333n, taxBp: 1900 })).toMatchObject({ grossMinor: 5000n, taxMinor: 950n, totalMinor: 5950n });
    expect(sumLines([{ qty: 3, unitPriceMinor: 100000n, discountBp: 1000, taxBp: 1900 }, { qty: '1,5', unitPriceMinor: 3333n, taxBp: 1900 }]).totalMinor).toBe(327250n);
  });
  it('respinge cantități cu prea multe zecimale și procente invalide', () => {
    expect(() => lineTotals({ qty: '1.2345', unitPriceMinor: 1n })).toThrow();
    expect(() => lineTotals({ qty: 1, unitPriceMinor: 1n, discountBp: 10001 })).toThrow();
  });
  it('parsează sume introduse de utilizator și respinge ambiguitățile', () => {
    expect(parseMoneyToMinor('1.234,56')).toBe(123456n);
    expect(parseMoneyToMinor('1,234.56 lei')).toBe(123456n);
    expect(parseMoneyToMinor('850')).toBe(85000n);
    expect(parseMoneyToMinor('12,5')).toBe(1250n);
    expect(() => parseMoneyToMinor('1.234')).toThrow(/ambiguă/);
    expect(() => parseMoneyToMinor('abc')).toThrow();
  });
  it('formatează fără a presupune float pentru sume mari', () => { expect(formatMoney(12900n, 'RON')).toMatch(/129,00/); });
});

describe('CSV', () => {
  it('păstrează diacriticele și telefoanele ca text (zero inițial), detectează ; și BOM', () => {
    const rows = parseCsv('\uFEFFNume;Telefon;Oraș\n"Ștefan Țuțuianu";0721000111;Craiova\n');
    expect(rows).toEqual([['Nume', 'Telefon', 'Oraș'], ['Ștefan Țuțuianu', '0721000111', 'Craiova']]);
  });
  it('tratează ghilimele, virgule și linii noi în câmpuri', () => {
    expect(parseCsv('a,b\n"x, ""y""","l1\nl2"')).toEqual([['a', 'b'], ['x, "y"', 'l1\nl2']]);
    expect(() => parseCsv('a\n"neînchis')).toThrow(/ghilimele/);
  });
  it('exportul neutralizează formulele, dar nu și numerele', () => {
    expect(neutralizeCell('=HYPERLINK("http://x")')).toBe(`'=HYPERLINK("http://x")`);
    expect(neutralizeCell('+40721')).toBe("'+40721"); expect(neutralizeCell('@SUM(A1)')).toBe("'@SUM(A1)"); expect(neutralizeCell(-5)).toBe('-5');
    expect(toCsv([['n', 'v'], ['=1+1', 3]])).toContain("'=1+1");
  });
});

describe('parole și 2FA', () => {
  it('hash scrypt verificabil, cu sare diferită la fiecare apel', async () => {
    const a = await hashPassword('parola-lunga-123'), b = await hashPassword('parola-lunga-123');
    expect(a).not.toBe(b); expect(await verifyPassword('parola-lunga-123', a)).toBe(true); expect(await verifyPassword('gresita', a)).toBe(false);
  });
  it('TOTP respectă vectorul de test RFC 6238 (SHA-1, t=59) și acceptă fereastra ±1', () => {
    const secret = Buffer.from('12345678901234567890');
    expect(hotp(secret, 1n, 8)).toBe('94287082');
    const b32 = base32Encode(secret); expect(base32Decode(b32).equals(secret)).toBe(true);
    const now = 1_700_000_000_000; const code = totp(b32, now);
    expect(verifyTotp(b32, code, now)).toBe(true); expect(verifyTotp(b32, code, now + 30000)).toBe(true); expect(verifyTotp(b32, code, now + 120000)).toBe(false);
  });
});
