// "Cuadrar con el banco": anotas el saldo que ves en el banco y la planilla agrega un ajuste por lo que falta.
//
// El ajuste es una fila de esa cuenta en "Entre mis cuentas" (suma al saldo, no cuenta como gasto ni ingreso),
// con id "ajuste:<cuenta>:<fecha>:<saldo del banco>". Así se puede recalcular solo:
// - si después llegan avisos o se anotan movimientos de antes de esa fecha, el ajuste se achica;
// - cuando llega una cartola que cubre esa fecha, el ajuste se borra: la cartola trae lo que faltaba.

import { isoToSerial } from './format.js';
import type { Movement } from './service.js';

export const ADJUST_PREFIX = 'ajuste:';

export interface Adjustment {
  row: number;
  account: string;
  date: string;
  bank: number;
  amount: number;
}

export const adjustmentId = (account: string, date: string, bank: number) => `${ADJUST_PREFIX}${account}:${date}:${bank}`;

export function parseAdjustment(m: Movement): Adjustment | null {
  const id = m.externalId;
  if (!id?.startsWith(ADJUST_PREFIX)) return null;
  const parts = id.slice(ADJUST_PREFIX.length).split(':');
  const bank = Number(parts.pop());
  const date = parts.pop()!;
  return { row: m.row, account: parts.join(':'), date, bank, amount: m.internal ?? 0 };
}

const signed = (m: Movement) => (m.ingreso ?? 0) - (m.egreso ?? 0) + (m.internal ?? 0);

/** Saldo de la cuenta hasta esa fecha (inclusive), sin contar ajustes. */
export function balanceUntil(movements: Movement[], account: string, date: string) {
  return movements
    .filter((m) => m.account === account && m.date <= date && !m.externalId?.startsWith(ADJUST_PREFIX))
    .reduce((s, m) => s + signed(m), 0);
}

export type AdjustmentChange = { kind: 'update'; row: number; amount: number } | { kind: 'remove'; row: number };

/**
 * Qué hacer con los ajustes después de un cambio en la planilla.
 * covered: cuentas y hasta qué fecha llega la última cartola importada.
 */
export function refreshAdjustments(movements: Movement[], covered: Record<string, string> = {}): AdjustmentChange[] {
  const out: AdjustmentChange[] = [];
  for (const m of movements) {
    const a = parseAdjustment(m);
    if (!a) continue;
    const until = covered[a.account];
    if (until && until >= a.date) {
      out.push({ kind: 'remove', row: a.row });
      continue;
    }
    const amount = a.bank - balanceUntil(movements, a.account, a.date);
    if (amount !== a.amount) out.push(amount ? { kind: 'update', row: a.row, amount } : { kind: 'remove', row: a.row });
  }
  return out;
}

/** Ajuste nuevo (o el que reemplaza al anterior de la cuenta) para que la planilla diga `bank` el día `date`. */
export function planAdjustment(movements: Movement[], account: string, bank: number, date: string) {
  const previous = movements.map(parseAdjustment).filter((a): a is Adjustment => !!a && a.account === account);
  const amount = bank - balanceUntil(movements, account, date);
  return {
    amount,
    remove: previous.map((p) => p.row),
    add: amount ? { serial: isoToSerial(date), account, amount, id: adjustmentId(account, date, bank) } : null,
  };
}
