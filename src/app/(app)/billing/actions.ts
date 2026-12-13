'use server';
import { requireOrg } from '@/server/session';
import { BillingError } from '@/server/stripe';
import { log } from '@/server/log';
import { changePlan, createCardUpdateIntent, createSubscriptionIntent, finalizeCardUpdate, setCancelAtPeriodEnd, syncAfterPayment, type BillingCtx, type BillingState, type CheckoutIntent, type Interval } from '@/server/billing';

type R<T> = { ok: true; data: T } | { ok: false; error: string };
async function guard<T>(fn: (c: BillingCtx) => Promise<T>): Promise<R<T>> {
  const ctx = await requireOrg(); // redirecționează dacă nu ești autentificat
  try { return { ok: true, data: await fn({ orgId: ctx.orgId, user: { id: ctx.user.id, email: ctx.user.email }, role: ctx.role }) }; }
  catch (e) {
    if (e instanceof BillingError) return { ok: false, error: e.message };
    log('error', 'billing action failed', { error: e });
    return { ok: false, error: 'Nu am putut comunica cu Stripe. Încearcă din nou în câteva momente.' };
  }
}
const isInterval = (v: string): v is Interval => v === 'month' || v === 'year';
export const startCheckoutAction = async (plan: string, interval: string): Promise<R<CheckoutIntent>> => isInterval(interval) ? guard((c) => createSubscriptionIntent(c, plan, interval)) : { ok: false, error: 'Interval invalid.' };
export const syncPaymentAction = async (): Promise<R<BillingState>> => guard((c) => syncAfterPayment(c));
export const cancelSubscriptionAction = async (cancel: boolean): Promise<R<BillingState>> => guard((c) => setCancelAtPeriodEnd(c, cancel));
export const changePlanAction = async (plan: string, interval: string): Promise<R<BillingState>> => isInterval(interval) ? guard((c) => changePlan(c, plan, interval)) : { ok: false, error: 'Interval invalid.' };
export const startCardUpdateAction = async (): Promise<R<{ clientSecret: string }>> => guard((c) => createCardUpdateIntent(c));
export const finishCardUpdateAction = async (setupIntentId: string): Promise<R<BillingState>> => guard((c) => finalizeCardUpdate(c, setupIntentId));
