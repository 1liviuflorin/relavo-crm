// Creează (idempotent) produsele și prețurile Relavo în Stripe și le leagă de tabelul `plans`.
// Uz (TEST MODE): STRIPE_SECRET_KEY=sk_test_... DATABASE_URL=... node scripts/stripe-setup.mjs
// Pentru chei live este nevoie de --live explicit.
import Stripe from 'stripe';
import pg from 'pg';

const key = process.env.STRIPE_SECRET_KEY ?? '';
if (!key.startsWith('sk_') && !key.startsWith('rk_')) { console.error('Setează STRIPE_SECRET_KEY (sk_test_...).'); process.exit(1); }
if (key.startsWith('sk_live') && !process.argv.includes('--live')) { console.error('Cheie LIVE detectată. Rulează cu --live dacă ești sigur.'); process.exit(1); }
const stripe = new Stripe(key);
const db = new pg.Client({ connectionString: process.env.DATABASE_URL ?? 'postgres://relavo:relavo_dev@localhost:5432/relavo' });
await db.connect();
const plans = (await db.query('select code, name, price_minor, price_yearly_minor, currency from plans where price_minor is not null and active order by sort')).rows;

for (const p of plans) {
  const cur = p.currency.toLowerCase(); let productId = null; const ids = {};
  for (const [interval, amount, col] of [['month', p.price_minor, 'stripe_price_monthly'], ['year', p.price_yearly_minor, 'stripe_price_yearly']]) {
    if (amount == null) continue;
    const lookup = `relavo_${p.code}_${interval}`;
    const found = (await stripe.prices.list({ lookup_keys: [lookup], active: true, limit: 1 })).data[0];
    if (found && found.unit_amount === Number(amount) && found.currency === cur) { ids[col] = found.id; productId ??= typeof found.product === 'string' ? found.product : found.product.id; console.log(`= ${lookup}: ${found.id} (există)`); continue; }
    productId ??= (await stripe.products.create({ name: `Relavo ${p.name}`, metadata: { plan_code: p.code } }, { idempotencyKey: `relavo-product-${p.code}-${Number(amount)}` })).id;
    // Prețurile Stripe sunt imuabile: la schimbarea sumei se creează unul nou și cheia de căutare se mută pe el
    const created = await stripe.prices.create({ product: productId, currency: cur, unit_amount: Number(amount), recurring: { interval }, lookup_key: lookup, transfer_lookup_key: true, nickname: `${p.name} · ${interval === 'month' ? 'lunar' : 'anual'}`, metadata: { plan_code: p.code } }, { idempotencyKey: `relavo-price-${lookup}-${Number(amount)}` });
    ids[col] = created.id; console.log(`+ ${lookup}: ${created.id} (${(Number(amount) / 100).toFixed(2)} ${p.currency})`);
  }
  for (const [col, id] of Object.entries(ids)) await db.query(`update plans set ${col}=$2 where code=$1`, [p.code, id]);
}
console.log('Gata. Prețurile sunt legate în tabelul plans.');
await db.end();
