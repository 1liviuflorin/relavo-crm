/** CSV: parsare tolerantă (BOM, ; , tab, ghilimele) și export sigur împotriva injectării de formule. */
export function detectDelimiter(text: string): string {
  const first = text.split(/\r?\n/, 1)[0] ?? '';
  const counts = [',', ';', '\t'].map((d) => [d, (first.match(new RegExp(d === '\t' ? '\t' : `\\${d}`, 'g')) ?? []).length] as const);
  return counts.sort((a, b) => b[1] - a[1])[0]![0];
}

export function parseCsv(input: string, delimiter?: string): string[][] {
  const text = input.replace(/^\uFEFF/, '');
  const d = delimiter ?? detectDelimiter(text);
  const rows: string[][] = []; let row: string[] = []; let cell = ''; let inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (inQ) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else inQ = false; } else cell += c;
    } else if (c === '"' && cell === '') inQ = true;
    else if (c === d) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (inQ) throw new Error('CSV invalid: ghilimele neînchise');
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  // doar rândurile goale de la final se elimină: numerele de rând rămân fidele fișierului
  while (rows.length && rows[rows.length - 1]!.every((x) => x.trim() === '')) rows.pop();
  return rows;
}

/** Prefixează valorile text care ar fi interpretate ca formule de Excel/Sheets. Numerele reale nu se modifică. */
export function neutralizeCell(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number' || typeof v === 'bigint') return String(v);
  const s = String(v);
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}
export function toCsv(rows: unknown[][], delimiter = ','): string {
  const esc = (v: unknown) => { const s = neutralizeCell(v); return /["\n\r]/.test(s) || s.includes(delimiter) ? `"${s.replace(/"/g, '""')}"` : s; };
  return '\uFEFF' + rows.map((r) => r.map(esc).join(delimiter)).join('\r\n') + '\r\n';
}
