import Stripe from 'stripe';

export class BillingError extends Error {
  constructor(public code: 'not_configured' | 'forbidden' | 'price_not_configured' | 'already_subscribed' | 'no_customer' | 'invalid' | 'stripe', msg: string) { super(msg); }
}
let client: Stripe | null = null;
/** Pentru teste: injectează un client fals. Nu se folosește în cod de producție. */
export function setStripeForTests(c: unknown) { client = c as Stripe | null; }
export const stripeConfigured = () => Boolean(process.env.STRIPE_SECRET_KEY && process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY);
export function getStripe(): Stripe {
  if (client) return client;
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new BillingError('not_configured', 'Plata online nu este configurată (lipsește STRIPE_SECRET_KEY).');
  client = new Stripe(key, { maxNetworkRetries: 2, appInfo: { name: 'Relavo CRM', url: 'https://relavo.ro' } });
  return client;
}
export const verifyWebhook = (raw: string, sig: string, secret: string): Stripe.Event => Stripe.webhooks.constructEvent(raw, sig, secret);
