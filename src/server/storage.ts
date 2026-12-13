/** Adaptor de stocare LOCAL (dezvoltare). Pe Supabase se înlocuiește cu Storage, cu politici pe prefixul organizației. */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
const UUID = /^[0-9a-f-]{36}$/;
const root = () => resolve(process.env.STORAGE_DIR ?? './storage');
export const ALLOWED = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'text/plain', 'text/csv', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']);
export const MAX_BYTES = 10 * 1024 * 1024;
export async function saveFile(orgId: string, data: Buffer): Promise<string> {
  if (!UUID.test(orgId)) throw new Error('invalid org'); const path = `${orgId}/${randomUUID()}`; const full = join(root(), path);
  await mkdir(dirname(full), { recursive: true }); await writeFile(full, data); return path;
}
export async function loadFile(path: string): Promise<Buffer> {
  const [org, id, ...rest] = path.split('/'); if (rest.length || !org || !id || !UUID.test(org) || !UUID.test(id)) throw new Error('invalid path'); // fără traversare de directoare
  return readFile(join(root(), org, id));
}
