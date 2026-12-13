import type { NextConfig } from 'next';
const isProd = process.env.NODE_ENV === 'production';
const config: NextConfig = {
  poweredByHeader: false,
  output: process.env.BUILD_STANDALONE === '1' ? 'standalone' : undefined, // pentru imaginea Docker
  async headers() {
    return [{ source: '/:path*', headers: [
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), interest-cohort=()' },
      { key: 'X-Frame-Options', value: 'DENY' },
      ...(isProd ? [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' }] : []),
    ] }];
  },
};
export default config;
