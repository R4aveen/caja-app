// Préstamos y gastos compartidos.
//
// Un traspaso se puede marcar (pestaña Etiquetas, por id del movimiento) como:
// - Préstamo: se lo pasaste a alguien y te lo va a devolver. No cuenta como gasto.
// - Compartido: pagaste algo entre varios. Solo "mi parte" cuenta como gasto; el resto te lo deben.
// - Devolución: plata que te devolvieron. No cuenta como ingreso.
// Lo que te transfiere una persona que te debe se toma solo como devolución, hasta lo que te debe.

import type { Cell } from './sheets.js';
import type { Movement } from './service.js';

export type TagKind = 'Préstamo' | 'Compartido' | 'Devolución';
export const TAG_KINDS: TagKind[] = ['Préstamo', 'Compartido', 'Devolución'];

export interface Tag {
  id: string;
  kind: TagKind;
  person: string;
  mine: number | null;
  note: string;
}

export function tagsFrom(rows: Cell[][]): Map<string, Tag & { row: number }> {
  const out = new Map<string, Tag & { row: number }>();
  rows.forEach((r, i) => {
    const id = String(r[0] ?? '').trim();
    const kind = String(r[1] ?? '').trim() as TagKind;
    if (!id || !TAG_KINDS.includes(kind)) return;
    const mine = typeof r[3] === 'number' ? r[3] : null;
    out.set(id, { id, kind, person: String(r[2] ?? '').trim(), mine, note: String(r[4] ?? ''), row: i + 2 });
  });
  return out;
}

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z ]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

/** Nombre de la persona en un traspaso: "Traspaso De:Francisca Luna Barrientos Ri" -> "Francisca Luna Barrientos Ri". */
export const counterpart = (description: string) => description.match(/^Traspaso (?:A|De):(.+)$/i)?.[1]?.trim() ?? null;

/** "Luna" calza con "Francisca Luna Barrientos Ri": todas las palabras de la persona están en el nombre. */
export function samePerson(person: string, name: string) {
  const p = fold(person);
  const n = fold(name);
  return p.length > 0 && p.every((w) => n.some((x) => x === w || (w.length >= 4 && x.startsWith(w))));
}

export interface PersonBalance {
  person: string;
  /** lo que te debe hoy */
  owed: number;
  lent: number;
  repaid: number;
  items: { date: string; description: string; amount: number; kind: 'prestado' | 'compartido' | 'devuelto' }[];
}

export interface PeopleAnalysis {
  /** cuánto de cada movimiento cuenta como gasto o ingreso de verdad (fila -> montos) */
  effective: Map<number, { out: number; in: number }>;
  people: PersonBalance[];
}

export function analyzePeople(movements: Movement[], tags: Map<string, Tag>): PeopleAnalysis {
  const effective = new Map<number, { out: number; in: number }>();
  const people = new Map<string, PersonBalance>();
  const personOf = (name: string) => {
    const key = [...people.keys()].find((k) => samePerson(k, name) || samePerson(name, k));
    if (key) return people.get(key)!;
    const p: PersonBalance = { person: name, owed: 0, lent: 0, repaid: 0, items: [] };
    people.set(name, p);
    return p;
  };

  // dentro del día, primero las salidas: la planilla deja arriba los ingresos y una devolución
  // del mismo día se leería antes que el préstamo
  const sorted = movements.slice().sort((a, b) => a.date.localeCompare(b.date) || Number(!!a.ingreso) - Number(!!b.ingreso) || a.row - b.row);
  for (const m of sorted) {
    if (m.internal) continue;
    const tag = m.externalId ? tags.get(m.externalId) : undefined;
    const who = tag?.person || counterpart(m.description) || '';
    if (m.egreso && tag?.kind === 'Préstamo') {
      const p = personOf(who || 'Sin nombre');
      p.lent += m.egreso;
      p.owed += m.egreso;
      p.items.push({ date: m.date, description: m.description, amount: m.egreso, kind: 'prestado' });
      effective.set(m.row, { out: 0, in: 0 });
    } else if (m.egreso && tag?.kind === 'Compartido') {
      const mine = Math.min(m.egreso, Math.max(0, tag.mine ?? Math.round(m.egreso / 2)));
      const rest = m.egreso - mine;
      if (rest > 0) {
        const p = personOf(who || 'Compartido');
        p.lent += rest;
        p.owed += rest;
        p.items.push({ date: m.date, description: m.description, amount: rest, kind: 'compartido' });
      }
      effective.set(m.row, { out: mine, in: 0 });
    } else if (m.ingreso) {
      // devolución marcada, o plata de alguien que te debe (hasta lo que te debe)
      const name = who;
      const debtor = name ? [...people.values()].find((p) => p.owed > 0 && (samePerson(p.person, name) || samePerson(name, p.person))) : undefined;
      if (tag?.kind === 'Devolución' || debtor) {
        const p = debtor ?? personOf(name || 'Sin nombre');
        const back = tag?.kind === 'Devolución' ? m.ingreso : Math.min(m.ingreso, p.owed);
        p.repaid += back;
        p.owed = Math.max(0, p.owed - back);
        p.items.push({ date: m.date, description: m.description, amount: back, kind: 'devuelto' });
        effective.set(m.row, { out: 0, in: m.ingreso - back });
      }
    }
  }
  return { effective, people: [...people.values()].filter((p) => p.lent || p.repaid).sort((a, b) => b.owed - a.owed) };
}

/** Gasto e ingreso de un movimiento después de préstamos y compartidos. */
export function effectiveOf(m: Movement, a: PeopleAnalysis | null) {
  const e = a?.effective.get(m.row);
  return e ?? { out: m.egreso ?? 0, in: m.ingreso ?? 0 };
}
