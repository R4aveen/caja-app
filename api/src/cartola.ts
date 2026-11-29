import * as XLSX from 'xlsx';
import { isoToSerial, normalizeDescription } from './format.js';

export interface ParsedRow {
  /** Número de documento del banco, si la cartola lo trae (BancoEstado). Identifica la línea sin ambigüedad. */
  ref?: string;
  serial: number;
  description: string;
  ingreso: number | null;
  egreso: number | null;
}

export interface ParsedCartola {
  emittedAt: string; // YYYY-MM-DD
  account: string | null;
  rows: ParsedRow[];
}

const norm = (v: unknown) =>
  String(v ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase();

const toAmount = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return v || null;
  const n = Number(String(v).replace(/[^\d,-]/g, '').replace(',', '.'));
  return Number.isFinite(n) && n !== 0 ? n : null;
};

/**
 * Lee la cartola histórica del Banco de Chile (.xls o .xlsx).
 * Las filas traen la fecha como "dd/mm" sin año: el año se saca de la "Fecha de Emisión".
 * Si el mes del movimiento es mayor al de emisión, el movimiento es del año anterior.
 */
export function parseCartola(data: Buffer | Uint8Array): ParsedCartola {
  const wb = XLSX.read(data, { type: 'buffer' });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const grid = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: null });

  let emitted: { d: number; m: number; y: number } | null = null;
  let account: string | null = null;
  let header: { row: number; fecha: number; desc: number; cargo: number; abono: number } | null = null;

  grid.forEach((row, r) => {
    row.forEach((cell, c) => {
      const t = norm(cell);
      if (t.startsWith('fecha de emision') && !emitted) {
        const value = row.slice(c + 1).find((x) => x !== null && x !== '');
        const m = String(value ?? '').match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
        if (m) emitted = { d: +m[1], m: +m[2], y: +m[3] };
      }
      if (t === 'cuenta:' && !account) {
        const value = row.slice(c + 1).find((x) => x !== null && x !== '');
        account = value ? String(value) : null;
      }
      if (t === 'fecha' && !header) {
        const idx = (pred: (s: string) => boolean) => row.findIndex((x) => pred(norm(x)));
        const desc = idx((s) => s.startsWith('descripcion'));
        const cargo = idx((s) => s.startsWith('cargos'));
        const abono = idx((s) => s.startsWith('abonos'));
        if (desc > -1 && cargo > -1 && abono > -1) header = { row: r, fecha: c, desc, cargo, abono };
      }
    });
  });

  if (!emitted) throw new Error('No encontré la "Fecha de Emisión" en el archivo. ¿Es la cartola histórica del Banco de Chile?');
  if (!header) throw new Error('No encontré la tabla de movimientos (columnas Fecha, Descripción, Cargos y Abonos).');
  const e = emitted as { d: number; m: number; y: number };
  const h = header as { row: number; fecha: number; desc: number; cargo: number; abono: number };

  const rows: ParsedRow[] = [];
  for (const row of grid.slice(h.row + 1)) {
    const fecha = String(row[h.fecha] ?? '').trim();
    const desc = String(row[h.desc] ?? '').trim();
    const m = fecha.match(/^(\d{1,2})\/(\d{1,2})$/);
    if (!m || !desc || norm(desc).startsWith('saldo')) continue;
    const day = +m[1];
    const month = +m[2];
    const year = month > e.m ? e.y - 1 : e.y;
    const ingreso = toAmount(row[h.abono]);
    const egreso = toAmount(row[h.cargo]);
    if (ingreso === null && egreso === null) continue;
    const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    rows.push({ serial: isoToSerial(iso), description: normalizeDescription(desc), ingreso, egreso });
  }

  const emittedAt = `${e.y}-${String(e.m).padStart(2, '0')}-${String(e.d).padStart(2, '0')}`;
  return { emittedAt, account, rows };
}

export interface ExistingRow {
  serial: number;
  ingreso: number | null;
  egreso: number | null;
}

const key = (r: ExistingRow) => `${r.serial}|${r.ingreso ?? ''}|${r.egreso ?? ''}`;

/**
 * Separa los movimientos nuevos de los que ya están en la planilla.
 * Compara por fecha + monto contando repeticiones: si el mismo día hubo dos pagos de $6.990
 * y en la planilla hay uno, se agrega solo el que falta.
 */
export function splitNew<T extends ExistingRow>(incoming: T[], existing: ExistingRow[]) {
  const pool = new Map<string, number>();
  for (const r of existing) pool.set(key(r), (pool.get(key(r)) ?? 0) + 1);
  const fresh: T[] = [];
  const duplicates: T[] = [];
  for (const r of incoming) {
    const k = key(r);
    const left = pool.get(k) ?? 0;
    if (left > 0) {
      pool.set(k, left - 1);
      duplicates.push(r);
    } else fresh.push(r);
  }
  return { fresh, duplicates };
}
