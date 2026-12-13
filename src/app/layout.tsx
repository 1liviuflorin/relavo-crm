import './globals.css';
import type { Metadata, Viewport } from 'next';
import { cookies } from 'next/headers';
import { ConfirmListener } from '@/ui/confirm';
import { ToastHost } from '@/ui/toast';
export const metadata: Metadata = { title: { default: 'Relavo CRM', template: '%s · Relavo' }, description: 'Știi cui trebuie să-i răspunzi, ce ai promis și ce trebuie să încasezi.' };
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover' };
export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const theme = (await cookies()).get('relavo_theme')?.value === 'dark' ? 'dark' : 'light';
  return (
    <html lang="ro" data-theme={theme}>
      <body className="min-h-dvh antialiased"><a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:m-2 focus:rounded focus:bg-white focus:p-2 focus:text-black">Treci la conținut</a>{children}<ConfirmListener /><ToastHost /></body>
    </html>
  );
}
