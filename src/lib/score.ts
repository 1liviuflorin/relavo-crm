/** Scor explicabil pentru cereri: reguli simple și vizibile, nu probabilități statistice. */
export interface LeadLike { email?: string | null; phone?: string | null; company_name?: string | null; source?: string | null; notes?: string | null; owner_id?: string | null; created_at: string | Date }
export interface Score { score: number; level: 'cald' | 'mediu' | 'rece'; reasons: { label: string; points: number }[] }
const STRONG = ['recomandare', 'referral', 'client existent', 'târg'];
export function scoreLead(l: LeadLike, now = new Date()): Score {
  const reasons: { label: string; points: number }[] = [];
  const add = (cond: unknown, label: string, points: number) => { if (cond) reasons.push({ label, points }); };
  add(l.email, 'Are email', 15); add(l.phone, 'Are telefon', 15); add(l.company_name, 'Are companie', 15);
  add(l.source && STRONG.includes(l.source.toLowerCase()), 'Sursă cu intenție ridicată (recomandare/târg)', 20);
  add(l.source && !STRONG.includes(l.source.toLowerCase()), 'Sursă cunoscută', 5);
  add((l.notes ?? '').trim().length >= 20, 'Notițe detaliate', 10); add(l.owner_id, 'Are responsabil', 5);
  const age = (now.getTime() - new Date(l.created_at).getTime()) / 864e5;
  if (age <= 2) reasons.push({ label: 'Recentă (≤ 2 zile)', points: 15 }); else if (age > 14) reasons.push({ label: 'Veche, fără răspuns (> 14 zile)', points: -15 });
  const score = Math.max(0, Math.min(100, reasons.reduce((a, r) => a + r.points, 0)));
  return { score, level: score >= 60 ? 'cald' : score >= 35 ? 'mediu' : 'rece', reasons };
}
