import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import Stripe from 'stripe';
import { applyStripeSubscription, createSubscriptionIntent, changePlan, finalizeCardUpdate, handleWebhook, mapStatus, setCancelAtPeriodEnd, syncAfterPayment } from '@/server/billing';
import { BillingError, setStripeForTests } from '@/server/stripe';
import { pool as appPool } from '@/server/db';
import { asUser, makeOrg, pool } from '../helpers/db';

const SECRET = 'whsec_test_secret';
afterAll(async () => { await appPool.end(); await pool.end(); });
const uid = () => Math.random().toString(36).slice(2, 8);
const state = async (org: string) => (await pool.query('select s.*, org_access_mode(s.organization_id) as mode from subscriptions s where organization_id=$1', [org])).rows[0];

beforeAll(async () => {
  process.env.STRIPE_WEBHOOK_SECRET = SECRET;
  await pool.query(`update plans set stripe_price_monthly='price_'||code||'_m', stripe_price_yearly='price_'||code||'_y' where code <> 'enterprise'`);
});
beforeEach(() => setStripeForTests(null));

function sub(o: { id?: string; org: string; customer: string; status: string; price?: string; cancel?: boolean; periodEnd?: number; secret?: string }) {
  return { id: o.id ?? `sub_${uid()}`, object: 'subscription', status: o.status, customer: o.customer, cancel_at_period_end: o.cancel ?? false, metadata: { organization_id: o.org },
    items: { data: [{ id: 'si_1', price: { id: o.price ?? 'price_pro_m' }, current_period_end: o.periodEnd ?? Math.floor(Date.now() / 1000) + 30 * 864e5 }] },
    latest_invoice: o.secret ? { amount_due: 74900, currency: 'ron', confirmation_secret: { client_secret: o.secret, type: 'payment_intent' } } : null } as unknown as Stripe.Subscription;
}
async function deliver(type: string, obj: unknown, opts: { id?: string; created?: number; secret?: string; signature?: string } = {}) {
  const payload = JSON.stringify({ id: opts.id ?? `evt_${uid()}`, object: 'event', type, created: opts.created ?? Math.floor(Date.now() / 1000), api_version: '2026-10-28.endive', data: { object: obj } });
  const header = opts.signature ?? Stripe.webhooks.generateTestHeaderString({ payload, secret: opts.secret ?? SECRET });
  return handleWebhook(payload, header);
}

describe('webhook Stripe', () => {
  it('respinge semnături invalide sau lipsă și nu modifică nimic', async () => {
    const o = await makeOrg('wh1' + uid());
    expect((await deliver('customer.subscription.updated', sub({ org: o.orgId, customer: 'cus_' + uid(), status: 'active' }), { secret: 'whsec_gresit' })).status).toBe(400);
    expect((await deliver('customer.subscription.updated', sub({ org: o.orgId, customer: 'cus_x', status: 'active' }), { signature: 't=1,v1=abc' })).status).toBe(400);
    expect((await state(o.orgId)).status).toBe('trialing');
    delete process.env.STRIPE_WEBHOOK_SECRET; expect((await handleWebhook('{}', 'x')).status).toBe(503); process.env.STRIPE_WEBHOOK_SECRET = SECRET;
  });
  it('abonament activ: planul vine din preț, perioada din item, iar livrarea dublă nu dublează', async () => {
    const o = await makeOrg('wh2' + uid()); const cust = 'cus_' + uid(); const s = sub({ org: o.orgId, customer: cust, status: 'active', price: 'price_pro_y', cancel: true });
    const r1 = await deliver('customer.subscription.updated', s, { id: 'evt_dup_' + o.orgId });
    expect(r1).toEqual({ status: 200, body: 'applied' });
    expect(await state(o.orgId)).toMatchObject({ plan_code: 'pro', status: 'active', billing_interval: 'year', cancel_at_period_end: true, stripe_customer_id: cust, mode: 'full' });
    const r2 = await deliver('customer.subscription.updated', sub({ org: o.orgId, customer: cust, status: 'canceled' }), { id: 'evt_dup_' + o.orgId });
    expect(r2.body).toBe('duplicate'); expect((await state(o.orgId)).status).toBe('active');
    expect((await pool.query('select count(*)::int n from billing_events where stripe_event_id=$1', ['evt_dup_' + o.orgId])).rows[0].n).toBe(1);
  });
  it('abonament neplătit (incomplete) nu strică perioada de probă; este doar înregistrat', async () => {
    const o = await makeOrg('wh3' + uid());
    expect((await deliver('customer.subscription.created', sub({ org: o.orgId, customer: 'cus_' + uid(), status: 'incomplete' }))).body).toBe('ignored');
    expect(await state(o.orgId)).toMatchObject({ status: 'trialing', mode: 'full' });
    expect((await pool.query("select count(*)::int n from billing_events where organization_id=$1 and payload->>'reason' like 'status incomplete%'", [o.orgId])).rows[0].n).toBe(1);
  });
  it('plată eșuată → grație; neplătit → doar-citire; anulat → doar-citire; datele rămân', async () => {
    const o = await makeOrg('wh4' + uid()); const cust = 'cus_' + uid(); const t = Math.floor(Date.now() / 1000);
    await deliver('customer.subscription.updated', sub({ org: o.orgId, customer: cust, status: 'past_due' }), { created: t });
    expect(await state(o.orgId)).toMatchObject({ status: 'past_due', mode: 'grace' });
    await deliver('customer.subscription.updated', sub({ org: o.orgId, customer: cust, status: 'active' }), { created: t + 1 });
    expect(await state(o.orgId)).toMatchObject({ status: 'active', mode: 'full', grace_until: null });
    await deliver('customer.subscription.updated', sub({ org: o.orgId, customer: cust, status: 'unpaid', periodEnd: t - 20 * 86400 }), { created: t + 2 });
    expect((await state(o.orgId)).mode).toBe('read_only');
    await deliver('customer.subscription.deleted', sub({ org: o.orgId, customer: cust, status: 'canceled', periodEnd: t - 20 * 86400 }), { created: t + 3 });
    expect(await state(o.orgId)).toMatchObject({ status: 'canceled', mode: 'read_only' });
    await asUser(o.owner, async (q) => { expect((await q('select count(*)::int n from pipelines')).rows[0].n).toBe(1); });
  });
  it('eveniment vechi sosit târziu nu suprascrie unul mai nou', async () => {
    const o = await makeOrg('wh5' + uid()); const cust = 'cus_' + uid(); const t = Math.floor(Date.now() / 1000);
    await deliver('customer.subscription.updated', sub({ org: o.orgId, customer: cust, status: 'active', price: 'price_business_m' }), { created: t + 10 });
    await deliver('customer.subscription.updated', sub({ org: o.orgId, customer: cust, status: 'past_due', price: 'price_start_m' }), { created: t });
    expect(await state(o.orgId)).toMatchObject({ status: 'active', plan_code: 'business' });
  });
  it('ignoră clientul Stripe nepotrivit și prețurile necunoscute', async () => {
    const o = await makeOrg('wh6' + uid()); const cust = 'cus_' + uid();
    await deliver('customer.subscription.updated', sub({ org: o.orgId, customer: cust, status: 'active' }));
    expect((await deliver('customer.subscription.updated', sub({ org: o.orgId, customer: 'cus_alt_' + uid(), status: 'canceled' }))).body).toBe('ignored');
    expect((await deliver('customer.subscription.updated', sub({ org: o.orgId, customer: cust, status: 'active', price: 'price_necunoscut' }))).body).toBe('ignored');
    expect((await state(o.orgId)).status).toBe('active');
  });
  it('evenimentele invoice.* se înregistrează fără a schimba starea; mapStatus acoperă toate stările', async () => {
    const o = await makeOrg('wh7' + uid());
    expect((await deliver('invoice.payment_failed', { id: 'in_1' })).body).toBe('recorded'); expect((await state(o.orgId)).status).toBe('trialing');
    expect(['active', 'trialing', 'past_due', 'unpaid', 'paused', 'canceled', 'incomplete', 'incomplete_expired'].map(mapStatus)).toEqual(['active', 'active', 'past_due', 'expired', 'expired', 'canceled', null, null]);
  });
});

function fakeStripe() {
  const calls: Record<string, unknown[][]> = {}; const rec = (n: string, ...a: unknown[]) => { (calls[n] ??= []).push(a); };
  let current: Stripe.Subscription | null = null;
  const api = {
    calls, setCurrent: (s: Stripe.Subscription) => { current = s; },
    customers: { create: async (p: unknown) => { rec('customers.create', p); return { id: 'cus_fake_' + uid() }; }, update: async (id: string, p: unknown) => { rec('customers.update', id, p); return {}; } },
    subscriptions: {
      create: async (p: { customer: string; metadata: { organization_id: string } }, opts: unknown) => { rec('subscriptions.create', p, opts); current = sub({ id: 'sub_fake_' + uid(), org: p.metadata.organization_id, customer: p.customer, status: 'incomplete', price: 'price_pro_m', secret: 'pi_secret_1' }); return current; },
      retrieve: async (id: string) => { rec('subscriptions.retrieve', id); return current!; },
      update: async (id: string, p: Record<string, unknown>) => { rec('subscriptions.update', id, p); current = { ...current!, ...(p.cancel_at_period_end !== undefined ? { cancel_at_period_end: p.cancel_at_period_end } : {}), ...(p.items ? { items: { data: [{ ...current!.items.data[0]!, price: { id: (p.items as { price: string }[])[0]!.price } }] } } : {}) } as unknown as Stripe.Subscription; return current; },
      cancel: async (id: string) => { rec('subscriptions.cancel', id); return {}; } },
    setupIntents: { retrieve: async (id: string) => { rec('si.retrieve', id); return siStore[id]; } },
    invoices: { list: async () => ({ data: [] }), pay: async () => ({}) },
  };
  return api;
}
const siStore: Record<string, unknown> = {};
const ctxOf = (o: Awaited<ReturnType<typeof makeOrg>>, role = 'owner') => ({ orgId: o.orgId, user: { id: o.owner.id, email: o.owner.email }, role });

describe('checkout (client Stripe simulat)', () => {
  it('creează abonament incomplet cu parametrii corecți și returnează secretul pentru Payment Element', async () => {
    const f = fakeStripe(); setStripeForTests(f); const o = await makeOrg('co1' + uid());
    const r = await createSubscriptionIntent(ctxOf(o), 'pro', 'month');
    expect(r).toMatchObject({ clientSecret: 'pi_secret_1', amountMinor: 74900, currency: 'ron' }); expect(r.subscriptionId).toMatch(/^sub_fake_/);
    const [params] = f.calls['subscriptions.create']![0] as [Record<string, unknown>];
    expect(params).toMatchObject({ payment_behavior: 'default_incomplete', payment_settings: { save_default_payment_method: 'on_subscription' }, expand: ['latest_invoice.confirmation_secret'], items: [{ price: 'price_pro_m' }], metadata: { organization_id: o.orgId } });
    expect((await state(o.orgId)).pending_stripe_subscription_id).toBe(r.subscriptionId);
    expect((await state(o.orgId)).status).toBe('trialing'); // nimic activat până la confirmarea de la Stripe
  });
  it('reluarea nu creează abonamente duplicate', async () => {
    const f = fakeStripe(); setStripeForTests(f); const o = await makeOrg('co2' + uid());
    await createSubscriptionIntent(ctxOf(o), 'pro', 'month'); const again = await createSubscriptionIntent(ctxOf(o), 'pro', 'month');
    expect(again.clientSecret).toBe('pi_secret_1'); expect(f.calls['subscriptions.create']!.length).toBe(1);
    await createSubscriptionIntent(ctxOf(o), 'business', 'month'); // alt preț: abonamentul incomplet vechi se anulează
    expect(f.calls['subscriptions.cancel']!.length).toBe(1); expect(f.calls['subscriptions.create']!.length).toBe(2);
  });
  it('doar owner-ul poate; plan fără preț în Stripe sau enterprise sunt refuzate; abonat activ → schimbare de plan', async () => {
    setStripeForTests(fakeStripe()); const o = await makeOrg('co3' + uid());
    await expect(createSubscriptionIntent(ctxOf(o, 'admin'), 'pro', 'month')).rejects.toMatchObject({ code: 'forbidden' });
    await expect(createSubscriptionIntent(ctxOf(o), 'enterprise', 'month')).rejects.toMatchObject({ code: 'invalid' });
    await pool.query("update plans set stripe_price_yearly=null where code='start'");
    await expect(createSubscriptionIntent(ctxOf(o), 'start', 'year')).rejects.toMatchObject({ code: 'price_not_configured' });
    await pool.query("update plans set stripe_price_yearly='price_start_y' where code='start'");
    await deliver('customer.subscription.updated', sub({ org: o.orgId, customer: 'cus_' + uid(), status: 'active' }));
    await expect(createSubscriptionIntent(ctxOf(o), 'business', 'month')).rejects.toMatchObject({ code: 'already_subscribed' });
  });
  it('fără chei Stripe: eroare clară, fără efecte', async () => {
    const saved = process.env.STRIPE_SECRET_KEY; delete process.env.STRIPE_SECRET_KEY; const o = await makeOrg('co4' + uid());
    await expect(createSubscriptionIntent(ctxOf(o), 'pro', 'month')).rejects.toBeInstanceOf(BillingError);
    if (saved) process.env.STRIPE_SECRET_KEY = saved;
  });
  it('după plată, starea se citește de la Stripe (server-la-server) — nu din redirecționare', async () => {
    const f = fakeStripe(); setStripeForTests(f); const o = await makeOrg('co5' + uid());
    await createSubscriptionIntent(ctxOf(o), 'pro', 'month');
    expect((await syncAfterPayment(ctxOf(o))).status).toBe('trialing'); // încă incomplete la Stripe → nimic activat
    const cust = (await state(o.orgId)).stripe_customer_id;
    f.setCurrent(sub({ id: (await state(o.orgId)).pending_stripe_subscription_id, org: o.orgId, customer: cust, status: 'active', price: 'price_pro_m' }));
    expect(await syncAfterPayment(ctxOf(o))).toMatchObject({ status: 'active', plan: 'pro', mode: 'full', pending: false, hasStripeSubscription: true });
  });
  it('anulare la sfârșit de perioadă, reluare și schimbare de plan', async () => {
    const f = fakeStripe(); setStripeForTests(f); const o = await makeOrg('co6' + uid()); const cust = 'cus_' + uid();
    const s = sub({ id: 'sub_x_' + uid(), org: o.orgId, customer: cust, status: 'active', price: 'price_pro_m' }); f.setCurrent(s);
    await applyStripeSubscription(s, 'evt_seed_' + uid(), 'customer.subscription.updated', Math.floor(Date.now() / 1000) - 100);
    expect((await setCancelAtPeriodEnd(ctxOf(o), true)).cancelAtPeriodEnd).toBe(true);
    expect((await setCancelAtPeriodEnd(ctxOf(o), false)).cancelAtPeriodEnd).toBe(false);
    await expect(changePlan(ctxOf(o), 'pro', 'month')).rejects.toMatchObject({ code: 'invalid' });
    expect(await changePlan(ctxOf(o), 'business', 'year')).toMatchObject({ plan: 'business', interval: 'year' });
    expect((f.calls['subscriptions.update']!.at(-1)![1] as Record<string, unknown>).proration_behavior).toBe('create_prorations');
    await expect(setCancelAtPeriodEnd(ctxOf(o, 'sales'), true)).rejects.toMatchObject({ code: 'forbidden' });
  });
  it('actualizarea cardului respinge SetupIntent-uri ale altei organizații', async () => {
    const f = fakeStripe(); setStripeForTests(f); const a = await makeOrg('co7a' + uid()); const b = await makeOrg('co7b' + uid());
    const sa = sub({ id: 'sub_a_' + uid(), org: a.orgId, customer: 'cus_a_' + uid(), status: 'active' }); await applyStripeSubscription(sa, 'evt_a_' + uid(), 'customer.subscription.updated', 1);
    siStore['seti_b'] = { status: 'succeeded', metadata: { organization_id: b.orgId }, customer: 'cus_b', payment_method: 'pm_b' };
    await expect(finalizeCardUpdate(ctxOf(a), 'seti_b')).rejects.toMatchObject({ code: 'invalid' });
    expect(f.calls['customers.update']).toBeUndefined();
  });
});
