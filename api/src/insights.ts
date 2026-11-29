// Lo que se descubre mirando los movimientos: suscripciones, cobros dobles y comisiones.
// Funciones puras: reciben los movimientos y la fecha de hoy.

import type { Movement } from './service.js';

const DAY = 86_400_000;
const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * DAY).toISOString().slice(0, 10);

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

/** "Pago:dl*google Youtube Santiago Cl" y "Pago:google Play Youtu" -> misma llave. */
export function merchantKey(description: string) {
  return fold(description)
    .replace(/^(pago|compra( nacional| internacional)?)[: ]/, '')
    .replace(/\b(dl|mp|merpago|payu|sumup|paypal)\s*\*/g, '')
    .replace(/[^a-z ]+/g, ' ')
    .replace(/\b(santiago|cl|us|chile|spa|ltda)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .slice(0, 2)
    .join(' ');
}

// cosas que se repiten pero no son suscripciones
const NOT_SUBSCRIPTION = /^traspaso|^giro|pasaje|metro|uber|comision|bicicleta|^saldo inicial/i;

/** Mismo día del mes siguiente (o el último día si ese mes es más corto). */
function nextMonthSameDay(iso: string) {
  const [y, m, d] = iso.split('-').map(Number);
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(d, last))).toISOString().slice(0, 10);
}

export interface Subscription {
  key: string;
  name: string;
  amount: number;
  previous: number | null;
  /** subió (o bajó) respecto del cobro anterior */
  change: number;
  months: number;
  lastDate: string;
  nextDate: string;
  account: string;
}

/**
 * Cobros que llegan una vez al mes con un monto parecido (±25%) durante al menos 2 meses seguidos.
 * Se miran los últimos 6 meses y se descartan los que ya no se cobran hace más de 45 días.
 */
export function findSubscriptions(movements: Movement[], today: string): Subscription[] {
  const since = addDays(today, -190);
  const groups = new Map<string, Movement[]>();
  for (const m of movements) {
    if (!m.egreso || m.internal || m.date < since || m.date > today || NOT_SUBSCRIPTION.test(m.description.replace(/^Pago:/, ''))) continue;
    const key = merchantKey(m.description);
    if (key.length < 3) continue;
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(m);
  }
  const out: Subscription[] = [];
  for (const [key, list] of groups) {
    list.sort((a, b) => a.date.localeCompare(b.date));
    // una suscripción no se cobra varias veces al mes
    const perMonth = new Map<string, number>();
    for (const m of list) perMonth.set(m.date.slice(0, 7), (perMonth.get(m.date.slice(0, 7)) ?? 0) + 1);
    if ([...perMonth.values()].some((n) => n > 2) || perMonth.size < 2) continue;
    // intervalos de ~un mes entre cobros
    const gaps = list.slice(1).map((m, i) => days(list[i].date, m.date)).filter((g) => g > 3);
    if (!gaps.length || gaps.some((g) => g < 20 || g > 40)) continue;
    const last = list.at(-1)!;
    const prev = list.length > 1 ? list.at(-2)! : null;
    const amounts = list.map((m) => m.egreso!);
    const median = amounts.slice().sort((a, b) => a - b)[Math.floor(amounts.length / 2)];
    if (amounts.some((a) => Math.abs(a - median) > median * 0.25)) continue;
    if (days(last.date, today) > 45) continue;
    out.push({
      key,
      name: last.description.replace(/^Pago:/, ''),
      amount: last.egreso!,
      previous: prev?.egreso ?? null,
      change: prev ? last.egreso! - prev.egreso! : 0,
      months: perMonth.size,
      lastDate: last.date,
      nextDate: nextMonthSameDay(last.date),
      account: last.account,
    });
  }
  return out.sort((a, b) => b.amount - a.amount);
}

export interface DoubleCharge {
  description: string;
  amount: number;
  account: string;
  dates: string[];
}

/** Mismo comercio y monto dos veces en menos de 2 días (fuera de pasajes y cosas que se repiten de verdad). */
export function findDoubleCharges(movements: Movement[], today: string, lookback = 30): DoubleCharge[] {
  const since = addDays(today, -lookback);
  const recent = movements.filter(
    (m) => m.egreso && !m.internal && m.date >= since && !/pasaje|metro|bicicleta|^Traspaso|^Giro|uber/i.test(m.description),
  );
  const out: DoubleCharge[] = [];
  const seen = new Set<number>();
  for (const a of recent) {
    if (seen.has(a.row)) continue;
    const twins = recent.filter(
      (b) => b !== a && !seen.has(b.row) && b.account === a.account && b.egreso === a.egreso && merchantKey(b.description) === merchantKey(a.description) && Math.abs(days(a.date, b.date)) <= 1,
    );
    if (!twins.length) continue;
    [a, ...twins].forEach((m) => seen.add(m.row));
    out.push({ description: a.description.replace(/^Pago:/, ''), amount: a.egreso!, account: a.account, dates: [a, ...twins].map((m) => m.date) });
  }
  return out;
}

const COMMISSION = /comisi[oó]n|mantenci[oó]n|admin\.? mensual|cobro (de )?servicio|impuesto|\biva\b|cargo por/i;

/** Comisiones y cobros del banco por año y por cuenta, y la más común. */
export function commissions(movements: Movement[], today: string) {
  const list = movements.filter((m) => m.egreso && m.date <= today && !/^Traspaso/.test(m.description) && COMMISSION.test(m.description));
  const year = today.slice(0, 4);
  const last12 = addDays(today, -365);
  const sum = (l: Movement[]) => l.reduce((s, m) => s + (m.egreso ?? 0), 0);
  const kinds = new Map<string, { total: number; count: number }>();
  for (const m of list.filter((m) => m.date >= last12)) {
    const k = m.description.replace(/\s+/g, ' ').trim();
    const v = kinds.get(k) ?? { total: 0, count: 0 };
    v.total += m.egreso!;
    v.count++;
    kinds.set(k, v);
  }
  const accounts = [...new Set(list.map((m) => m.account))];
  return {
    thisYear: sum(list.filter((m) => m.date.startsWith(year))),
    last12Months: sum(list.filter((m) => m.date >= last12)),
    count12: list.filter((m) => m.date >= last12).length,
    byAccount: accounts.map((a) => ({ account: a, last12Months: sum(list.filter((m) => m.account === a && m.date >= last12)) })),
    kinds: [...kinds].map(([name, v]) => ({ name, ...v })).sort((a, b) => b.total - a.total),
  };
}
