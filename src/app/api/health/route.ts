import { NextResponse } from 'next/server';
import { pool } from '@/server/db';
export const dynamic = 'force-dynamic';
/** Verificare de stare pentru monitorizare: nu expune detalii interne. */
export async function GET() {
  try { await pool.query('select 1'); return NextResponse.json({ status: 'ok' }, { headers: { 'cache-control': 'no-store' } }); }
  catch { return NextResponse.json({ status: 'degraded' }, { status: 503, headers: { 'cache-control': 'no-store' } }); }
}
