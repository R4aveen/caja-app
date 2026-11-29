// Empareja traspasos entre tus propias cuentas: lo que sale de una cuenta y entra a otra
// el mismo día (o al día siguiente) por el mismo monto es un solo movimiento de plata tuya,
// no un gasto ni un ingreso.

export interface PairCandidate {
  row: number;
  serial: number;
  description: string;
  ingreso: number | null;
  egreso: number | null;
  account: string;
  internal: number | null;
}

export interface Pair {
  out: PairCandidate;
  in: PairCandidate;
  amount: number;
}

import { isOwnName } from './email.js';
import { ACCOUNTS } from './layout.js';

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/**
 * Movimientos con una cuenta tuya que no está en la planilla (la cuenta de ahorro de BancoEstado):
 * "Transferencia Desde Mis Cuentas", "Traspaso A:Mi Cuenta Ahorro ...", "Traspaso Fondos A Cta De Ahorro".
 * No son gasto ni ingreso: plata que va y viene entre tus cuentas.
 */
export const OWN_UNTRACKED = /desde mis cuentas|entre mis cuentas|mi cuenta (de )?ahorro|cta\.? de ahorro|cuenta de ahorro/i;

const TRANSFER = /traspaso|transferencia|transf\.?\b|\btef\b|envio de dinero|abono de|cargo a/i;

export function ownNames(): string[] {
  return (process.env.OWN_NAMES ?? 'bastian rojas')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

/** "Traspaso A:Luna Barrientos" es plata a otra persona: nunca se empareja si el nombre no es tuyo. */
function namedSomeoneElse(description: string, names: string[]) {
  const named = description.toLowerCase().match(/^traspaso (a|de):(.*)$/);
  if (!named) return false;
  const who = named[2].trim();
  // "Traspaso A:BancoEstado" lo escribe el lector de correos cuando el destino es tuyo
  if (ACCOUNTS.some((a) => a.toLowerCase() === who)) return false;
  // "Bastian Pool Rojas" también eres tú: basta con que estén todas las palabras de tu nombre
  return !names.some((n) => who.includes(n)) && !isOwnName(who, names.map(fold));
}

const isTransfer = (description: string) => TRANSFER.test(description);

/** "Traspaso A:Bastian Rojas", "Traspaso De:Bastian Pool Rojas Lillo", "Traspaso A:BancoEstado" */
export function namedYou(description: string, names: string[] = ownNames()) {
  const named = description.toLowerCase().match(/^traspaso (a|de):(.*)$/);
  if (!named) return false;
  const who = named[2].trim();
  return ACCOUNTS.some((a) => a.toLowerCase() === who) || isOwnName(who, names.map(fold));
}

export function findPairs(rows: PairCandidate[], names = ownNames(), maxDays = 1): Pair[] {
  const outs = rows.filter((r) => r.egreso && !r.internal).sort((a, b) => a.serial - b.serial);
  const ins = rows.filter((r) => r.ingreso && !r.internal);
  const used = new Set<number>();
  const pairs: Pair[] = [];
  for (const o of outs) {
    let best: PairCandidate | null = null;
    for (const i of ins) {
      if (used.has(i.row) || i.account === o.account || i.ingreso !== o.egreso) continue;
      const gap = i.serial - o.serial;
      // si las dos patas dicen tu nombre, se aceptan hasta 3 días (fin de semana o feriado)
      const limit = namedYou(o.description, names) && namedYou(i.description, names) ? Math.max(maxDays, 3) : maxDays;
      if (gap < 0 || gap > limit) continue;
      if (namedSomeoneElse(o.description, names) || namedSomeoneElse(i.description, names)) continue;
      if (!isTransfer(o.description) && !isTransfer(i.description)) continue;
      if (!best || gap < best.serial - o.serial) best = i;
    }
    if (best) {
      used.add(best.row);
      pairs.push({ out: o, in: best, amount: o.egreso! });
    }
  }
  return pairs;
}
