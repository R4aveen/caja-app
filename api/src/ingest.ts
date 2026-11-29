// Convierte los correos del banco en filas de Caja, sin duplicar nunca.
//
// Cada movimiento se anota como "Provisorio" con un id (número de operación o id del correo).
// Antes de agregar una fila se busca si ya existe:
//   1. una fila con el mismo id              -> ya estaba, no se hace nada
//   2. una fila sin id, misma cuenta y monto, a 3 días o menos (vino de la cartola o la anotaste a mano;
//      el banco a veces asienta el lunes lo del sábado)
//                                             -> se le pone el id y queda como está
//   3. si no, se agrega.
// Un traspaso a tu propia cuenta se anota con sus dos patas de una vez (sale del Chile, entra a BancoEstado).

import { htmlToText, parseBankEmail, type BankEmail, type EmailMovement, type ParseResult } from './email.js';
import { isoToSerial } from './format.js';
import { RECONCILE_DAYS, STATEMENT_REF, STATUS } from './layout.js';
import { HttpError, type Cell } from './sheets.js';
import type { Movement, RowValues } from './service.js';

export interface Leg {
  account: string;
  serial: number;
  description: string;
  ingreso: number | '';
  egreso: number | '';
  internal: number | '';
  id: string;
  /** Plata tuya que llegó sin saber de dónde: si ya hay un traspaso interno que calza, es el mismo. */
  fromSelf: boolean;
}

export function legsOf(m: EmailMovement): Leg[] {
  const serial = isoToSerial(m.date);
  const base = m.opId ?? `gm:${m.messageId}`;
  if (m.transfer) {
    const { from, to } = m.transfer;
    return [
      { account: from, serial, description: `Traspaso A:${to}`, ingreso: '', egreso: '', internal: -m.amount, id: `${base}:out`, fromSelf: false },
      { account: to, serial, description: `Traspaso De:${from}`, ingreso: '', egreso: '', internal: m.amount, id: `${base}:in`, fromSelf: false },
    ];
  }
  const income = m.direction === 'ingreso';
  return [
    {
      account: m.account,
      serial,
      description: m.description,
      ingreso: income ? m.amount : '',
      egreso: income ? '' : m.amount,
      internal: '',
      id: m.fromSelf ? `${base}:self` : base,
      fromSelf: !!m.fromSelf,
    },
  ];
}

const signedLeg = (l: Leg) => (Number(l.ingreso) || 0) - (Number(l.egreso) || 0) + (Number(l.internal) || 0);
const signedRow = (m: Movement) => (m.ingreso ?? 0) - (m.egreso ?? 0) + (m.internal ?? 0);

export type LegOutcome =
  | { kind: 'exists'; leg: Leg; row: number | null }
  | { kind: 'claim'; leg: Leg; row: number; asInternal: boolean; keepId?: boolean }
  | { kind: 'add'; leg: Leg };

/** Decide qué hacer con cada pata, sin tocar la planilla. */
export function planLegs(legs: Leg[], existing: Movement[], maxDays = RECONCILE_DAYS): LegOutcome[] {
  const ids = new Map<string, number>();
  for (const m of existing) if (m.externalId) ids.set(m.externalId, m.row);
  const claimed = new Set<number>();
  const out: LegOutcome[] = [];
  const seen = new Set<string>();

  for (const leg of legs) {
    if (seen.has(leg.id) || ids.has(leg.id)) {
      out.push({ kind: 'exists', leg, row: ids.get(leg.id) ?? null });
      continue;
    }
    seen.add(leg.id);
    const s = signedLeg(leg);
    const near = existing
      .filter((m) => !claimed.has(m.row) && m.account === leg.account && signedRow(m) === s)
      .map((m) => ({ m, off: Math.abs(isoToSerial(m.date) - leg.serial) }))
      .filter((x) => x.off <= maxDays)
      .sort((a, b) => a.off - b.off);

    if (leg.fromSelf) {
      const internal = near.find((x) => x.m.internal);
      if (internal) {
        claimed.add(internal.m.row);
        out.push({ kind: 'exists', leg, row: internal.m.row });
        continue;
      }
    }
    // una pata interna puede reemplazar a un "plata tuya sin origen" que llegó antes
    const hit = near.find((x) => !x.m.externalId || (leg.internal !== '' && x.m.externalId.endsWith(':self')));
    if (hit) {
      claimed.add(hit.m.row);
      out.push({ kind: 'claim', leg, row: hit.m.row, asInternal: leg.internal !== '' && !hit.m.internal });
      continue;
    }
    // la cartola llegó antes que el aviso: es la misma línea; se reconoce sin cambiarle el número de cartola
    const line = near.find((x) => STATEMENT_REF.test(x.m.externalId ?? ''));
    if (line) {
      claimed.add(line.m.row);
      out.push({ kind: 'claim', leg, row: line.m.row, asInternal: leg.internal !== '' && !line.m.internal, keepId: true });
      continue;
    }
    out.push({ kind: 'add', leg });
  }

  // dos patas nuevas en el mismo lote también se pueden pisar (correo de BancoEstado + aviso del Chile)
  const internalsAdded = out.filter((o) => o.kind === 'add' && o.leg.internal !== '');
  return out.map((o) => {
    if (o.kind !== 'add' || !o.leg.fromSelf) return o;
    const twin = internalsAdded.find(
      (t) => t.leg.account === o.leg.account && signedLeg(t.leg) === signedLeg(o.leg) && Math.abs(t.leg.serial - o.leg.serial) <= maxDays,
    );
    return twin ? { kind: 'exists', leg: o.leg, row: null } : o;
  });
}

export interface EmailReport {
  messageId: string;
  subject: string;
  result: ParseResult['kind'];
  reason?: string;
  movement?: EmailMovement;
  /** qué pasó en la planilla con cada pata */
  outcome?: ('agregado' | 'ya estaba' | 'enlazado')[];
}

export function parseEmails(emails: unknown) {
  if (!Array.isArray(emails)) throw new HttpError(400, 'Manda los correos en "emails".');
  if (emails.length > 100) throw new HttpError(400, 'Máximo 100 correos por envío.');
  return emails.map((raw, i) => {
    const e = raw as Partial<BankEmail> & { html?: string };
    if (!e || typeof e.id !== 'string' || (typeof e.body !== 'string' && typeof e.html !== 'string'))
      throw new HttpError(400, `Correo ${i + 1}: faltan id y body o html.`);
    // el HTML conserva las tablas de los avisos; el texto plano de Gmail las desarma
    const body = typeof e.html === 'string' && e.html.includes('<') ? htmlToText(e.html) : String(e.body);
    const email: BankEmail = { id: e.id, from: String(e.from ?? ''), subject: String(e.subject ?? ''), date: String(e.date ?? new Date().toISOString()), body };
    return { email, parsed: parseBankEmail(email) };
  });
}

/** Filas y cambios a escribir para un plan. */
export function writesFor(plan: LegOutcome[]) {
  const append: RowValues[] = [];
  const updates: { range: string; values: Cell[][] }[] = [];
  for (const o of plan) {
    const l = o.leg;
    if (o.kind === 'add') append.push([l.serial, l.description, l.ingreso, l.egreso, l.account, l.internal, STATUS.provisional, l.id]);
    if (o.kind === 'claim') {
      if (o.asInternal) updates.push({ range: `'Caja'!C${o.row}:F${o.row}`, values: [['', '', l.account, l.internal]] });
      if (!o.keepId) updates.push({ range: `'Caja'!H${o.row}`, values: [[l.id]] });
    }
  }
  return { append, updates };
}
