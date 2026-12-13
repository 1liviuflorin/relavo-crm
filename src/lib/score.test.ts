import { describe, expect, it } from 'vitest';
import { scoreLead } from './score';
const now = new Date('2026-11-18T12:00:00Z');
describe('scor cereri (reguli explicabile)', () => {
  it('cerere completă și recentă este caldă, iar fiecare punct are motiv', () => {
    const s = scoreLead({ email: 'a@b.ro', phone: '0721', company_name: 'X', source: 'recomandare', notes: 'Vrea bucătărie la comandă, buget 20.000', owner_id: 'u', created_at: '2026-11-18T08:00:00Z' }, now);
    expect(s.level).toBe('cald'); expect(s.score).toBe(95); expect(s.reasons.reduce((a, r) => a + r.points, 0)).toBe(s.score);
  });
  it('cerere veche și goală este rece; scorul nu iese din 0–100', () => {
    const s = scoreLead({ created_at: '2026-09-01T00:00:00Z' }, now); expect(s.score).toBe(0); expect(s.level).toBe('rece'); expect(s.reasons[0]!.points).toBeLessThan(0);
  });
  it('sursa necunoscută nu primește bonus de intenție', () => {
    expect(scoreLead({ source: 'web', created_at: '2026-11-18T10:00:00Z' }, now).reasons.map((r) => r.points)).toEqual([5, 15]);
  });
});
