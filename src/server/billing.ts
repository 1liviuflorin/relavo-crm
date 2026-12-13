/**
 * Facturarea abonamentului Relavo (către firme) prin Stripe.
 * Adevărul despre stare vine DOAR de la Stripe (webhook sau citire server-la-server), niciodată din redirecționarea browserului.
 */
import type Stripe from 'stripe';
import { withService, withUser, type Actor } from './db';
import { log } from './log';
import { BillingError, getStripe, verifyWebhook } from './stripe';

export type Interval = 'month' | 'year';
export interface BillingCtx { orgId: string; user: Actor; role: string }
const requireOwner = (c: BillingCtx) => { if (c.role !== 'owner') throw new BillingError('forbidden', 'Doar owner-ul organizației poate gestiona abonamentul.'); };

/** Stări Stripe -> stări interne. `null` = nu se aplică (ex. abonament încă neplătit: păstrăm perioada de probă). */
export function mapStatus(s: string): 'active' | 'past_due' | 'expired' | 'canceled' | null {
  switch (s) {
    case 'active': case 'trialing': return 'active';
    case 'past_due': return 'past_due';
    case 'unpaid': case 'paused': return 'expired';
    case 'canceled': return 'canceled';
    default: return null; // incomplete, incomplete_expired
  }
}

async function planForPrice(price: string): Promise<{ plan: string; interval: Interval } | null> {
  const r = await withService((tx) => tx.query('select code, (stripe_price_monthly = $1) as monthly from plans where stripe_price_monthly=$1 or stripe_price_yearly=$1', [price]));
  return r.rows[0] ? { plan: r.rows[0].code, interval: r.rows[0].monthly ? 'month' : 'year' } : null;
}

/** Aplică starea unui abonament Stripe în baza de date (idempotent pe eventId). */
export async function applyStripeSubscription(sub: Stripe.Subscription, eventId: string, eventType: string, eventCreated: number): Promise<'applied' | 'duplicate' | 'ignored'> {
  const status = mapStatus(sub.status);
  const orgId = sub.metadata?.organization_id;
  const item = sub.items.data[0];
  if (!orgId || !item) return withService(async (tx) => { await tx.query('select record_billing_event($1,$2,null,$3)', [eventId, eventType, JSON.stringify({ reason: 'no organization metadata', sub: sub.id })]); return 'ignored' as const; });
  const customer = typeof sub.customer === 'string' ? sub.customer : sub.customer.id;
  return withService(async (tx) => {
    const org = (await tx.query('select s.stripe_customer_id from organizations o left join subscriptions s on s.organization_id=o.id where o.id=$1', [orgId])).rows[0];
    // metadata este setat de noi, dar verificăm și potrivirea clientului Stripe cu organizația
    if (!org || (org.stripe_customer_id && org.stripe_customer_id !== customer)) {
      await tx.query('select record_billing_event($1,$2,null,$3)', [eventId, eventType, JSON.stringify({ reason: 'customer mismatch', sub: sub.id })]); return 'ignored' as const;
    }
    const known = await planForPrice(item.price.id);
    if (status === null || !known) {
      await tx.query('select record_billing_event($1,$2,$3,$4)', [eventId, eventType, orgId, JSON.stringify({ reason: status === null ? `status ${sub.status} not applied` : `unknown price ${item.price.id}`, sub: sub.id })]);
      return 'ignored' as const;
    }
    const applied = (await tx.query('select apply_subscription_event($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) as ok', [
      eventId, eventType, orgId, known.plan, status, new Date(item.current_period_end * 1000), customer, sub.id, new Date(eventCreated * 1000),
      JSON.stringify({ stripe_status: sub.status }), sub.cancel_at_period_end, known.interval, item.price.id])).rows[0].ok as boolean;
    return applied ? ('applied' as const) : ('duplicate' as const);
  });
}

const SUB_EVENTS = new Set(['customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted', 'customer.subscription.paused', 'customer.subscription.resumed']);
export async function processStripeEvent(event: Stripe.Event): Promise<string> {
  if (SUB_EVENTS.has(event.type)) return applyStripeSubscription(event.data.object as Stripe.Subscription, event.id, event.type, event.created);
  // invoice.* / altele: se păstrează în jurnal; starea se actualizează prin evenimentele de abonament
  await withService((tx) => tx.query('select record_billing_event($1,$2,null,$3)', [event.id, event.type, JSON.stringify({ object: (event.data.object as { id?: string }).id })]));
  return 'recorded';
}
export async function handleWebhook(raw: string, signature: string | null): Promise<{ status: number; body: string }> {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) return { status: 503, body: 'webhook not configured' };
  let event: Stripe.Event;
  try { event = verifyWebhook(raw, signature ?? '', secret); } catch { return { status: 400, body: 'invalid signature' }; }
  try { const r = await processStripeEvent(event); return { status: 200, body: r }; }
  catch (e) { log('error', 'stripe webhook processing failed', { eventId: event.id, type: event.type, error: e }); return { status: 500, body: 'processing error' }; } // Stripe reîncearcă
}

// ============ Operații inițiate de utilizator (owner) ============
export interface CheckoutIntent { clientSecret: string; subscriptionId: string; amountMinor: number; currency: string }

async function ensureCustomer(c: BillingCtx): Promise<string> {
  const stripe = getStripe();
  const row = (await withService((tx) => tx.query('select s.stripe_customer_id, o.name, o.legal_name from organizations o left join subscriptions s on s.organization_id=o.id where o.id=$1', [c.orgId]))).rows[0];
  if (row?.stripe_customer_id) return row.stripe_customer_id as string;
  const cust = await stripe.customers.create({ name: row?.legal_name || row?.name, email: c.user.email, metadata: { organization_id: c.orgId } }, { idempotencyKey: `relavo-cust-${c.orgId}` });
  await withService((tx) => tx.query('update subscriptions set stripe_customer_id = coalesce(stripe_customer_id, $2) where organization_id=$1', [c.orgId, cust.id]));
  return (await withService((tx) => tx.query('select stripe_customer_id from subscriptions where organization_id=$1', [c.orgId]))).rows[0].stripe_customer_id as string;
}
const secretOf = (sub: Stripe.Subscription): { secret: string; amount: number; currency: string } | null => {
  const inv = sub.latest_invoice; if (!inv || typeof inv === 'string') return null;
  const s = inv.confirmation_secret?.client_secret; return s ? { secret: s, amount: inv.amount_due, currency: inv.currency } : null;
};

export async function createSubscriptionIntent(c: BillingCtx, planCode: string, interval: Interval): Promise<CheckoutIntent> {
  requireOwner(c); const stripe = getStripe();
  if (interval !== 'month' && interval !== 'year') throw new BillingError('invalid', 'Interval invalid.');
  const plan = (await withService((tx) => tx.query('select code, stripe_price_monthly, stripe_price_yearly from plans where code=$1 and active', [planCode]))).rows[0];
  if (!plan || plan.code === 'enterprise') throw new BillingError('invalid', 'Planul nu poate fi achiziționat online.');
  const price = (interval === 'month' ? plan.stripe_price_monthly : plan.stripe_price_yearly) as string | null;
  if (!price) throw new BillingError('price_not_configured', 'Prețul acestui plan nu este configurat în Stripe (rulează npm run stripe:setup).');
  const cur = (await withService((tx) => tx.query('select status, stripe_subscription_id, pending_stripe_subscription_id from subscriptions where organization_id=$1', [c.orgId]))).rows[0];
  if (cur?.stripe_subscription_id && cur.status === 'active') throw new BillingError('already_subscribed', 'Ai deja un abonament activ. Folosește „Schimbă planul".');
  const customer = await ensureCustomer(c);
  if (cur?.pending_stripe_subscription_id) { // reluare: nu creăm abonamente duplicate
    const pend = await stripe.subscriptions.retrieve(cur.pending_stripe_subscription_id, { expand: ['latest_invoice.confirmation_secret'] });
    const s = secretOf(pend);
    if (pend.status === 'incomplete' && pend.items.data[0]?.price.id === price && s) return { clientSecret: s.secret, subscriptionId: pend.id, amountMinor: s.amount, currency: s.currency };
    if (pend.status === 'incomplete') await stripe.subscriptions.cancel(pend.id);
    await withService((tx) => tx.query('update subscriptions set pending_stripe_subscription_id=null where organization_id=$1', [c.orgId]));
  }
  const sub = await stripe.subscriptions.create({
    customer, items: [{ price }], payment_behavior: 'default_incomplete', payment_settings: { save_default_payment_method: 'on_subscription' },
    metadata: { organization_id: c.orgId, plan_code: planCode, interval }, expand: ['latest_invoice.confirmation_secret'],
  }, { idempotencyKey: `relavo-sub-${c.orgId}-${price}-${Math.floor(Date.now() / 600_000)}` });
  const s = secretOf(sub);
  if (!s) throw new BillingError('stripe', 'Stripe nu a returnat secretul de plată. Încearcă din nou.');
  await withService((tx) => tx.query('update subscriptions set pending_stripe_subscription_id=$2 where organization_id=$1', [c.orgId, sub.id]));
  return { clientSecret: s.secret, subscriptionId: sub.id, amountMinor: s.amount, currency: s.currency };
}

export interface BillingState { status: string; plan: string; interval: Interval | null; mode: string; periodEnd: string | null; cancelAtPeriodEnd: boolean; hasStripeSubscription: boolean; pending: boolean }
export async function getBillingState(orgId: string): Promise<BillingState> {
  const r = (await withService((tx) => tx.query('select s.status, s.plan_code, s.billing_interval, s.current_period_end, s.cancel_at_period_end, s.stripe_subscription_id, s.pending_stripe_subscription_id, org_access_mode(s.organization_id) as mode from subscriptions s where s.organization_id=$1', [orgId]))).rows[0];
  return { status: r?.status ?? 'none', plan: r?.plan_code ?? '', interval: r?.billing_interval ?? null, mode: r?.mode ?? 'read_only', periodEnd: r?.current_period_end?.toISOString?.() ?? null, cancelAtPeriodEnd: Boolean(r?.cancel_at_period_end), hasStripeSubscription: Boolean(r?.stripe_subscription_id), pending: Boolean(r?.pending_stripe_subscription_id) };
}
/** După plată: citește starea direct de la Stripe (server-la-server) și o aplică. Redirecționarea din browser NU activează nimic. */
export async function syncAfterPayment(c: BillingCtx): Promise<BillingState> {
  requireOwner(c);
  const row = (await withService((tx) => tx.query('select stripe_subscription_id, pending_stripe_subscription_id from subscriptions where organization_id=$1', [c.orgId]))).rows[0];
  const id = row?.pending_stripe_subscription_id ?? row?.stripe_subscription_id;
  if (id) { const sub = await getStripe().subscriptions.retrieve(id); if (sub.metadata?.organization_id === c.orgId) await applyStripeSubscription(sub, `sync_${sub.id}_${sub.status}_${Math.floor(Date.now() / 1000)}`, 'api.sync', Math.floor(Date.now() / 1000)); }
  return getBillingState(c.orgId);
}

async function currentStripeSub(c: BillingCtx): Promise<Stripe.Subscription> {
  const id = (await withService((tx) => tx.query('select stripe_subscription_id from subscriptions where organization_id=$1', [c.orgId]))).rows[0]?.stripe_subscription_id as string | undefined;
  if (!id) throw new BillingError('no_customer', 'Nu există un abonament Stripe activ.');
  const sub = await getStripe().subscriptions.retrieve(id);
  if (sub.metadata?.organization_id !== c.orgId) throw new BillingError('forbidden', 'Abonamentul nu aparține acestei organizații.');
  return sub;
}
const syncNow = (sub: Stripe.Subscription, tag: string) => applyStripeSubscription(sub, `api_${tag}_${sub.id}_${Date.now()}`, `api.${tag}`, Math.floor(Date.now() / 1000));

export async function setCancelAtPeriodEnd(c: BillingCtx, cancel: boolean): Promise<BillingState> {
  requireOwner(c); const sub = await currentStripeSub(c);
  const upd = await getStripe().subscriptions.update(sub.id, { cancel_at_period_end: cancel });
  await syncNow(upd, cancel ? 'cancel' : 'resume'); return getBillingState(c.orgId);
}
export async function changePlan(c: BillingCtx, planCode: string, interval: Interval): Promise<BillingState> {
  requireOwner(c); const sub = await currentStripeSub(c);
  const plan = (await withService((tx) => tx.query('select code, stripe_price_monthly, stripe_price_yearly from plans where code=$1 and active', [planCode]))).rows[0];
  const price = plan && (interval === 'month' ? plan.stripe_price_monthly : plan.stripe_price_yearly);
  if (!price || plan.code === 'enterprise') throw new BillingError('invalid', 'Plan indisponibil pentru schimbare online.');
  const item = sub.items.data[0]; if (!item) throw new BillingError('invalid', 'Abonament fără articole.');
  if (item.price.id === price) throw new BillingError('invalid', 'Acesta este deja planul curent.');
  // Diferențele se facturează proporțional; dacă plata necesită acțiune, schimbarea nu se aplică (error_if_incomplete)
  const upd = await getStripe().subscriptions.update(sub.id, { items: [{ id: item.id, price }], proration_behavior: 'create_prorations', payment_behavior: 'error_if_incomplete', cancel_at_period_end: false, metadata: { ...sub.metadata, plan_code: planCode, interval } });
  await syncNow(upd, 'change'); return getBillingState(c.orgId);
}

// Actualizare card (SetupIntent) — rămâne în aplicație, prin același Payment Element
export async function createCardUpdateIntent(c: BillingCtx): Promise<{ clientSecret: string }> {
  requireOwner(c);
  const cust = (await withService((tx) => tx.query('select stripe_customer_id from subscriptions where organization_id=$1', [c.orgId]))).rows[0]?.stripe_customer_id as string | undefined;
  if (!cust) throw new BillingError('no_customer', 'Nu există încă un client Stripe pentru această organizație.');
  const si = await getStripe().setupIntents.create({ customer: cust, usage: 'off_session', automatic_payment_methods: { enabled: true }, metadata: { organization_id: c.orgId } });
  if (!si.client_secret) throw new BillingError('stripe', 'Stripe nu a returnat secretul.');
  return { clientSecret: si.client_secret };
}
export async function finalizeCardUpdate(c: BillingCtx, setupIntentId: string): Promise<BillingState> {
  requireOwner(c); const stripe = getStripe();
  const si = await stripe.setupIntents.retrieve(setupIntentId);
  const row = (await withService((tx) => tx.query('select stripe_customer_id, stripe_subscription_id, status from subscriptions where organization_id=$1', [c.orgId]))).rows[0];
  if (si.status !== 'succeeded' || si.metadata?.organization_id !== c.orgId || si.customer !== row?.stripe_customer_id || typeof si.payment_method !== 'string') throw new BillingError('invalid', 'Cardul nu a putut fi confirmat.');
  await stripe.customers.update(row.stripe_customer_id, { invoice_settings: { default_payment_method: si.payment_method } });
  if (row.stripe_subscription_id) {
    await stripe.subscriptions.update(row.stripe_subscription_id, { default_payment_method: si.payment_method });
    if (row.status === 'past_due') { // reîncearcă factura restantă cu noul card
      const open = await stripe.invoices.list({ subscription: row.stripe_subscription_id, status: 'open', limit: 1 });
      if (open.data[0]) { try { await stripe.invoices.pay(open.data[0].id); } catch { /* rămâne past_due; webhook-ul va actualiza */ } }
    }
    const sub = await stripe.subscriptions.retrieve(row.stripe_subscription_id); await syncNow(sub, 'card');
  }
  return getBillingState(c.orgId);
}
export async function listInvoices(c: BillingCtx): Promise<{ id: string; number: string | null; amount: number; currency: string; status: string | null; created: number; url: string | null; pdf: string | null }[]> {
  const cust = (await withService((tx) => tx.query('select stripe_customer_id from subscriptions where organization_id=$1', [c.orgId]))).rows[0]?.stripe_customer_id as string | undefined;
  if (!cust) return [];
  const r = await getStripe().invoices.list({ customer: cust, limit: 12 });
  return r.data.map((i) => ({ id: i.id, number: i.number, amount: i.amount_paid || i.amount_due, currency: i.currency, status: i.status, created: i.created, url: i.hosted_invoice_url ?? null, pdf: i.invoice_pdf ?? null }));
}
export const loadPlans = () => withService(async (tx) => (await tx.query('select code, name, price_minor, price_yearly_minor, currency, included_users, stripe_price_monthly is not null as monthly_ready, stripe_price_yearly is not null as yearly_ready from plans where active order by sort')).rows);
export { withUser };
