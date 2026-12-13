import { handleWebhook } from '@/server/billing';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function POST(req: Request) {
  const raw = await req.text(); // corpul brut este necesar pentru verificarea semnăturii
  const r = await handleWebhook(raw, req.headers.get('stripe-signature'));
  return new Response(r.body, { status: r.status });
}
