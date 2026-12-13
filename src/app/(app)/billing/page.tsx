import { requireOrg } from '@/server/session';
import { getBillingState, listInvoices, loadPlans } from '@/server/billing';
import { stripeConfigured } from '@/server/stripe';
import { PageHead } from '@/ui/kit';
import { BillingClient } from './billing-client';
export const metadata = { title: 'Abonament' };
export default async function BillingPage({ searchParams }: { searchParams: Promise<{ return?: string }> }) {
  const ctx = await requireOrg(); const sp = await searchParams; const owner = ctx.role === 'owner';
  const bctx = { orgId: ctx.orgId, user: { id: ctx.user.id, email: ctx.user.email }, role: ctx.role };
  const [plans, state] = await Promise.all([loadPlans(), getBillingState(ctx.orgId)]);
  let invoices: Awaited<ReturnType<typeof listInvoices>> = [];
  if (owner && stripeConfigured() && state.hasStripeSubscription) { try { invoices = await listInvoices(bctx); } catch { invoices = []; } }
  return (<><PageHead title="Abonament Relavo" />
    <BillingClient plans={plans.map((p) => ({ code: p.code, name: p.name, monthly: p.price_minor == null ? null : String(p.price_minor), yearly: p.price_yearly_minor == null ? null : String(p.price_yearly_minor), currency: p.currency, users: p.included_users, ready: Boolean(p.monthly_ready && p.yearly_ready) }))}
      state={state} publishableKey={stripeConfigured() ? process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY! : null} isOwner={owner} returned={sp.return === '1'} invoices={invoices} orgName={ctx.orgName} /></>);
}
