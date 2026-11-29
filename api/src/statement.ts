import * as XLSX from 'xlsx';
import { parseCartola, type ParsedRow } from './cartola.js';
import { isoToSerial, normalizeDescription } from './format.js';
import { isPdf, parsePdfStatement } from './pdf.js';

export interface ParsedStatement {
  emittedAt: string | null;
  format: 'banco-de-chile' | 'generico' | 'banco-de-chile-pdf' | 'bancoestado-pdf';
  rows: ParsedRow[];
  /** Cuenta que se reconoció en el archivo, si se pudo. */
  account?: string | null;
  /** Período y saldos que trae la cartola (solo en las que los traen, como los PDF). */
  from?: string;
  to?: string;
  opening?: number;
  closing?: number;
}

const norm = (v: unknown) =>
  String(v ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase();

function toNumber(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  let t = String(v).trim();
  if (!t) return null;
  const negative = /^-|\(.*\)|-\s*$/.test(t.replace(/\$/g, '').trim());
  t = t.replace(/[^\d,.-]/g, '');
  // formato chileno: 1.234.567,89  -> 1234567.89
  if (/,\d{1,2}$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
  else t = t.replace(/[.,](?=\d{3}(\D|$))/g, '');
  const n = Math.abs(Number(t.replace(/-/g, '')));
  if (!Number.isFinite(n) || n === 0) return null;
  return negative ? -n : n;
}

function toIso(v: unknown): string | null {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString().slice(0, 10);
  if (typeof v === 'number' && v > 30000 && v < 80000) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86_400_000);
    return d.toISOString().slice(0, 10);
  }
  const s = String(v ?? '').trim();
  let m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
  if (m) {
    const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  }
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  return null;
}

const DESC = /^(descripcion|detalle|glosa|concepto|movimiento|comercio|operacion|descripcion del movimiento)/;
const OUT = /^(cargo|cargos|debito|debitos|egreso|egresos|giro|giros|retiro|monto cargo|cargo \(\$\))/;
const IN = /^(abono|abonos|credito|creditos|ingreso|ingresos|deposito|depositos|monto abono|abono \(\$\))/;
const AMOUNT = /^(monto|importe|valor|monto \(\$\)|monto clp)$/;

/**
 * Lector genérico para cartolas de otros bancos (BancoEstado, Tenpo, etc.) en .xls, .xlsx o .csv.
 * Busca la fila de títulos con una columna de fecha, una de descripción y,
 * o bien columnas separadas de cargos y abonos, o bien una sola columna de monto con signo.
 */
/**
 * Un CSV se decodifica aquí: en UTF-8 si es válido (lo normal al descargar de una web) y si no en Latin-1
 * (Excel en Windows). Así "Descripción" no termina como "DescripciÃ³n". Devuelve null para Excel (xls/xlsx).
 */
function asText(data: Buffer | Uint8Array): string | null {
  const b = Buffer.from(data);
  const zip = b[0] === 0x50 && b[1] === 0x4b; // xlsx
  const ole = b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0; // xls
  if (zip || ole) return null;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(b).replace(/^\uFEFF/, '');
  } catch {
    return new TextDecoder('latin1').decode(b);
  }
}

export function parseGeneric(data: Buffer | Uint8Array): ParsedStatement {
  // raw: los CSV se leen como texto para no confundir "6.500" (seis mil quinientos) con 6,5
  const text = asText(data);
  const wb = text !== null ? XLSX.read(text, { type: 'string', cellDates: true, raw: true }) : XLSX.read(data, { type: 'buffer', cellDates: true, raw: true });
  for (const name of wb.SheetNames) {
    const grid = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, raw: true, defval: null });
    for (let r = 0; r < Math.min(grid.length, 60); r++) {
      const head = grid[r].map(norm);
      const fecha = head.findIndex((h) => h.startsWith('fecha'));
      const desc = head.findIndex((h) => DESC.test(h));
      if (fecha < 0 || desc < 0) continue;
      const out = head.findIndex((h) => OUT.test(h));
      const inc = head.findIndex((h) => IN.test(h));
      const amount = head.findIndex((h) => AMOUNT.test(h));
      if ((out < 0 || inc < 0) && amount < 0) continue;

      const rows: ParsedRow[] = [];
      for (const row of grid.slice(r + 1)) {
        const iso = toIso(row[fecha]);
        const text = String(row[desc] ?? '').trim();
        if (!iso || !text || norm(text).startsWith('saldo')) continue;
        let ingreso: number | null = null;
        let egreso: number | null = null;
        if (out >= 0 && inc >= 0) {
          const o = toNumber(row[out]);
          const i = toNumber(row[inc]);
          egreso = o ? Math.abs(o) : null;
          ingreso = i ? Math.abs(i) : null;
        } else {
          const v = toNumber(row[amount]);
          if (v === null) continue;
          if (v < 0) egreso = -v;
          else ingreso = v;
        }
        if (ingreso === null && egreso === null) continue;
        rows.push({ serial: isoToSerial(iso), description: normalizeDescription(text), ingreso, egreso });
      }
      if (rows.length) return { emittedAt: null, format: 'generico', rows, account: accountIn(grid) };
    }
  }
  throw new Error(
    'No reconocí el formato del archivo. Necesito una tabla con columnas de Fecha, Descripción (o Detalle) y Cargos/Abonos o Monto.',
  );
}

/** Busca el nombre del banco en las primeras filas del archivo. */
function accountIn(grid: unknown[][]): string | null {
  const head = grid.slice(0, 40).flat().map(norm).join(' ');
  if (head.includes('tenpo')) return 'Tenpo';
  if (head.includes('bancoestado') || head.includes('banco estado') || head.includes('cuentarut')) return 'BancoEstado';
  if (head.includes('banco de chile') || head.includes('banco edwards')) return 'Banco de Chile';
  return null;
}

/** PDF del Banco de Chile o BancoEstado, Excel del Banco de Chile o, si no, el lector genérico. */
export async function parseStatement(data: Buffer | Uint8Array): Promise<ParsedStatement> {
  if (isPdf(data)) return parsePdfStatement(new Uint8Array(data));
  try {
    const c = parseCartola(data);
    return { emittedAt: c.emittedAt, format: 'banco-de-chile', rows: c.rows, account: 'Banco de Chile' };
  } catch {
    return parseGeneric(data);
  }
}
