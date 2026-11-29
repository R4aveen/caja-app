// La cadena de cartolas de cada cuenta.
//
// Cada cartola PDF trae su saldo inicial y final. Ordenadas por fecha, el saldo final de una debería ser
// el inicial de la siguiente. Si no lo es, falta una cartola (el banco no la mandó o no se importó) y
// la diferencia es exactamente lo que se movió en ese tramo. Ese monto entra como un ajuste
// ("tramo:<cuenta>:<desde>") en "Entre mis cuentas": no es gasto ni ingreso, pero deja el saldo igual al banco.
// Si después se importa la cartola que faltaba, la cadena se cierra y el ajuste desaparece.

import type { Cell } from './sheets.js';
import type { Movement } from './service.js';

export const GAP_PREFIX = 'tramo:';

export interface StatementRecord {
  row: number;
  account: string;
  from: string;
  to: string;
  opening: number;
  closing: number;
}

const iso = (v: Cell) => String(v ?? '').slice(0, 10);

export function recordsFrom(rows: Cell[][]): StatementRecord[] {
  return rows
    .map((r, i) => ({
      row: i + 2,
      account: String(r[0] ?? '').trim(),
      from: iso(r[1]),
      to: iso(r[2]),
      opening: Number(r[3]),
      closing: Number(r[4]),
    }))
    .filter((r) => r.account && /^\d{4}-\d{2}-\d{2}$/.test(r.from) && /^\d{4}-\d{2}-\d{2}$/.test(r.to) && Number.isFinite(r.opening) && Number.isFinite(r.closing));
}

export interface Gap {
  account: string;
  /** fin de la cartola anterior y comienzo de la siguiente */
  after: string;
  before: string;
  amount: number;
  id: string;
}

/** Tramos que faltan en cada cuenta: entre una cartola y la siguiente, el saldo no calza. */
export function gapsOf(records: StatementRecord[]): Gap[] {
  const out: Gap[] = [];
  const accounts = [...new Set(records.map((r) => r.account))];
  for (const account of accounts) {
    const list = records.filter((r) => r.account === account).sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
    for (let i = 1; i < list.length; i++) {
      const prev = list[i - 1];
      const next = list[i];
      // una cartola repetida o que se traslapa con la anterior no abre un tramo
      if (next.from < prev.to) continue;
      const amount = next.opening - prev.closing;
      if (amount) out.push({ account, after: prev.to, before: next.from, amount, id: `${GAP_PREFIX}${account}:${next.from}` });
    }
  }
  return out;
}

export type GapChange =
  | { kind: 'add'; gap: Gap }
  | { kind: 'update'; row: number; gap: Gap }
  | { kind: 'remove'; row: number };

/** Qué ajustes de tramo agregar, cambiar o borrar para que calcen con la cadena. */
export function planGaps(movements: Movement[], records: StatementRecord[], account?: string): GapChange[] {
  const wanted = gapsOf(records).filter((g) => !account || g.account === account);
  const existing = movements.filter((m) => m.externalId?.startsWith(GAP_PREFIX) && (!account || m.account === account));
  const out: GapChange[] = [];
  for (const g of wanted) {
    const m = existing.find((x) => x.externalId === g.id);
    if (!m) out.push({ kind: 'add', gap: g });
    else if (m.internal !== g.amount || m.date !== g.before) out.push({ kind: 'update', row: m.row, gap: g });
  }
  for (const m of existing) if (!wanted.some((g) => g.id === m.externalId)) out.push({ kind: 'remove', row: m.row });
  return out;
}
