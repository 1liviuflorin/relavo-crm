import { NextResponse } from 'next/server';
import { requireOrg } from '@/server/session';
import { withUser } from '@/server/db';
import { toCsv } from '@/lib/csv';

const QUERIES: Record<string, { module: string; sql: string; head: string[] }> = {
  companies: { module: 'companies', head: ['Denumire', 'CUI', 'Website', 'Sursă', 'Status'], sql: 'select name, cui, website, source, status from companies where organization_id=$1 and deleted_at is null order by name' },
  opportunities: { module: 'opportunities', head: ['Titlu', 'Etapă', 'Status', 'Valoare (minor)', 'Monedă', 'Pas următor'], sql: 'select o.title, s.name, o.status, o.value_minor, o.currency, o.next_step from opportunities o join stages s on s.id=o.stage_id where o.organization_id=$1 order by o.created_at' },
  invoices: { module: 'invoices', head: ['Număr', 'Monedă', 'Total (minor)', 'Încasat (minor)', 'Rest (minor)', 'Scadență'], sql: 'select number, currency, total_minor, paid_minor, outstanding_minor, due_date from invoice_balances where organization_id=$1 order by due_date' },
};
export async function GET(req: Request) {
  const ctx = await requireOrg(); const type = new URL(req.url).searchParams.get('type') ?? ''; const def = QUERIES[type];
  if (!def) return new NextResponse('Tip de export necunoscut', { status: 400 });
  try {
    const rows = await withUser(ctx.user, async (tx) => {
      const ok = (await tx.query("select permission_scope($1,$2,'export') as s", [ctx.orgId, def.module])).rows[0].s;
      if (!ok) throw new Error('forbidden');
      const r = (await tx.query({ text: def.sql, values: [ctx.orgId], rowMode: 'array' })).rows as unknown[][];
      await tx.query("insert into audit_logs (organization_id, actor_id, action, entity, diff) values ($1, auth.uid(), 'export.csv', $2, $3)", [ctx.orgId, type, JSON.stringify({ rows: r.length })]);
      return r;
    });
    return new NextResponse(toCsv([def.head, ...rows.map((r) => r.map((v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v)))]), { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="relavo-${type}.csv"`, 'cache-control': 'no-store' } });
  } catch { return new NextResponse('Nu ai permisiunea de export', { status: 403 }); }
}
