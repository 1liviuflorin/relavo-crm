import { NextRequest, NextResponse } from 'next/server';

/**
 * CSP cu nonce per cerere (ghidul Next 16: Content Security Policy). Paginile sunt dinamice, deci nonce-ul se aplică peste tot.
 * Stripe: script/iframe/connect doar către domeniile documentate de Stripe pentru Payment Element.
 */
export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const dev = process.env.NODE_ENV === 'development';
  const https = (process.env.NEXT_PUBLIC_APP_URL ?? '').startsWith('https://');
  const csp = [
    `default-src 'self'`,
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' https://js.stripe.com${dev ? " 'unsafe-eval'" : ''}`,
    `style-src 'self' 'nonce-${nonce}'`,
    `style-src-attr 'unsafe-inline'`, // atributele style="" din React (nu pot purta nonce)
    `img-src 'self' blob: data: https://*.stripe.com`,
    `font-src 'self'`,
    `connect-src 'self' https://api.stripe.com https://*.stripe.com`,
    `frame-src https://js.stripe.com https://hooks.stripe.com`,
    `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'none'`,
    ...(https ? ['upgrade-insecure-requests'] : []),
  ].join('; ');
  const headers = new Headers(request.headers);
  headers.set('x-nonce', nonce); headers.set('Content-Security-Policy', csp);
  const res = NextResponse.next({ request: { headers } });
  res.headers.set('Content-Security-Policy', csp);
  return res;
}
export const config = {
  matcher: [{ source: '/((?!_next/static|_next/image|favicon.ico|icon.svg|brand/).*)', missing: [{ type: 'header', key: 'next-router-prefetch' }, { type: 'header', key: 'purpose', value: 'prefetch' }] }],
};
