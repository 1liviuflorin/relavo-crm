import { flushEmail } from '@/server/mailer';
export const dynamic = 'force-dynamic'; export const runtime = 'nodejs';
/** Apelat periodic de un cron (ex. Vercel Cron, la 5 minute) pentru retry. Protejat cu CRON_SECRET (Authorization: Bearer ...). */
async function handle(req: Request) {
  const secret = process.env.CRON_SECRET; const auth = req.headers.get('authorization') ?? '';
  if (!secret || secret.length < 24) return new Response('disabled', { status: 503 });
  const a = Buffer.from(auth), b = Buffer.from(`Bearer ${secret}`); const { timingSafeEqual } = await import('node:crypto');
  if (a.length !== b.length || !timingSafeEqual(a, b)) return new Response('unauthorized', { status: 401 });
  return Response.json(await flushEmail(50));
}
export const GET = handle; export const POST = handle;
