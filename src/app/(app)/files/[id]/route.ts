import { NextResponse } from 'next/server';
import { currentUser } from '@/server/session';
import { withUser } from '@/server/db';
import { loadFile } from '@/server/storage';
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser(); const { id } = await params; if (!user) return new NextResponse('Neautentificat', { status: 401 }); if (!/^[0-9a-f-]{36}$/.test(id)) return new NextResponse('Not found', { status: 404 });
  // RLS decide: fișierul apare doar dacă utilizatorul are acces la organizația și modulul respectiv
  const f = await withUser(user, async (tx) => (await tx.query('select bucket_path, mime, file_name from files where id=$1 and deleted_at is null', [id])).rows[0]);
  if (!f) return new NextResponse('Not found', { status: 404 });
  try { const buf = await loadFile(f.bucket_path); return new NextResponse(new Uint8Array(buf), { headers: { 'content-type': f.mime, 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.file_name ?? 'fisier')}`, 'x-content-type-options': 'nosniff', 'cache-control': 'private, no-store' } }); }
  catch { return new NextResponse('Not found', { status: 404 }); }
}
