import { withService } from './db';
export class RateLimitError extends Error { constructor(msg = 'Prea multe încercări. Încearcă din nou peste câteva minute.') { super(msg); this.name = 'RateLimitError'; } }
/** true = permis. Fereastră fixă, contor atomic în Postgres (funcționează corect cu mai multe instanțe). */
const mult = () => Math.max(1, Number(process.env.RATE_LIMIT_MULTIPLIER ?? 1) || 1); // doar pentru teste în browser (multe înregistrări de pe același IP)
export async function limit(key: string, max: number, windowSeconds: number): Promise<boolean> {
  return withService(async (tx) => (await tx.query('select rate_limit_hit($1,$2,$3) as ok', [key, max * mult(), windowSeconds])).rows[0].ok as boolean);
}
export async function assertRate(key: string, max: number, windowSeconds: number): Promise<void> { if (!(await limit(key, max, windowSeconds))) throw new RateLimitError(); }
