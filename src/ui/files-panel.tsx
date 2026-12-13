import { withUser } from '@/server/db';
import type { Actor } from '@/server/db';
import { deleteFileAction, uploadFileAction } from '@/app/(app)/actions';
import { Empty, fmtDate } from '@/ui/kit';
const size = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
export async function FilesPanel({ user, orgId, entityType, entityId, back }: { user: Actor; orgId: string; entityType: string; entityId: string; back: string }) {
  const files = await withUser(user, async (tx) => (await tx.query('select id, file_name, size_bytes, mime, created_at from files where organization_id=$1 and entity_type=$2 and entity_id=$3 and deleted_at is null order by created_at desc', [orgId, entityType, entityId])).rows);
  return (<section className="card"><h2 className="mb-2 text-sm font-semibold">Fișiere</h2>
    {files.length ? <ul className="stagger mb-3 divide-y divide-[var(--border)] text-sm">{files.map((x) => <li key={x.id} className="flex items-center justify-between gap-2 py-2"><a className="min-w-0 truncate underline" href={`/files/${x.id}`}>📎 {x.file_name}</a><span className="flex shrink-0 items-center gap-2 text-xs text-[var(--muted)]">{size(Number(x.size_bytes))} · {fmtDate(x.created_at)}<form action={deleteFileAction}><input type="hidden" name="id" value={x.id} /><input type="hidden" name="back" value={back} /><button className="btn btn-danger !min-h-7 !px-2" data-confirm="Ștergi fișierul?" aria-label={`Șterge ${x.file_name}`}>✕</button></form></span></li>)}</ul> : <Empty>Niciun fișier încă.</Empty>}
    <form action={uploadFileAction} encType="multipart/form-data" className="flex flex-wrap items-center gap-2"><input type="hidden" name="entity_type" value={entityType} /><input type="hidden" name="entity_id" value={entityId} /><input type="hidden" name="back" value={back} />
      <label className="sr-only" htmlFor={`f-${entityId}`}>Fișier</label><input id={`f-${entityId}`} type="file" name="file" required className="input !min-h-9 min-w-0 flex-1 text-xs" /><button className="btn">⇪ Încarcă</button></form>
    <p className="mt-1 text-[11px] text-[var(--muted)]">PDF, imagini, CSV, TXT, Word, Excel · max 10 MB · descărcare doar pentru membrii cu acces.</p></section>);
}
