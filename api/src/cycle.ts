// Presupuesto del ciclo de sueldo: desde el último día de pago hasta hoy.
//
// No depende de la historia completa (siempre va a faltar alguna cartola o algún aviso):
// lo que entró desde el sueldo, menos lo que salió, menos los gastos fijos que faltan y el colchón,
// repartido en los días que quedan hasta el próximo sueldo.

import type { PeopleAnalysis } from './people.js';
import { effectiveOf } from './people.js';
import { OWN_UNTRACKED, namedYou } from './pairing.js';
import type { Movement } from './service.js';

export interface CycleBudget {
  base: 'ciclo';
  from: string;
  income: number;
  spent: number;
  /** compras del día a día (sin traspasos a otras personas ni giros grandes) */
  purchases: number;
  left: number;
  /** días desde el sueldo, contando hoy */
  days: number;
  available: number;
  perDay: number;
  perWeek: number;
  /** ritmo real de compras en este ciclo */
  pace: number;
  margin: number;
}

const DAY = 86_400_000;

export function cycleBudget(opts: {
  movements: Movement[];
  people: PeopleAnalysis | null;
  from: string;
  today: string;
  daysLeft: number;
  cushion: number;
  fixedPending: number;
  /** ritmo que calcula la planilla con los ciclos anteriores; se usa los primeros días */
  fallbackPace: number;
  isAdjustment: (m: Movement) => boolean;
}): CycleBudget {
  const { movements, people, from, today, daysLeft, cushion, fixedPending, fallbackPace, isAdjustment } = opts;
  // plata que se mueve entre tus cuentas no es gasto ni ingreso, aunque todavía no esté emparejada
  const ownMove = (m: Movement) => namedYou(m.description) || OWN_UNTRACKED.test(m.description);
  const inCycle = movements.filter(
    (m) => m.date >= from && m.date <= today && !m.internal && !isAdjustment(m) && !m.externalId?.startsWith('apertura:') && !ownMove(m),
  );
  let income = 0;
  let spent = 0;
  let purchases = 0;
  for (const m of inCycle) {
    const e = effectiveOf(m, people);
    income += e.in;
    spent += e.out;
    if (e.out && !m.description.startsWith('Traspaso')) purchases += e.out;
  }
  const left = income - spent;
  const days = Math.max(1, Math.round((Date.parse(today) - Date.parse(from)) / DAY) + 1);
  const available = Math.max(0, left - fixedPending - cushion);
  const remaining = Math.max(1, daysLeft);
  const perDay = Math.round(available / remaining);
  // con menos de 3 días el ritmo propio todavía no dice mucho
  const pace = days >= 3 ? Math.round(purchases / days) : fallbackPace;
  return {
    base: 'ciclo',
    from,
    income,
    spent,
    purchases,
    left,
    days,
    available,
    perDay,
    perWeek: perDay * 7,
    pace,
    margin: perDay - pace,
  };
}
