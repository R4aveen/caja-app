// Cruza una cartola con lo que ya está en la planilla.
// - Lo que ya estaba confirmado con la misma fecha y monto es duplicado.
// - Lo provisorio (de un correo o anotado a mano) se confirma si calza el monto dentro de unos días:
//   lo que compras el sábado el banco a veces lo asienta el lunes.
// - El resto es nuevo.

export interface StatementRow {
  serial: number;
  description: string;
  ingreso: number | null;
  egreso: number | null;
}

export interface SheetRow {
  row: number;
  serial: number;
  /** ingreso - egreso + entre mis cuentas: lo que movió la cuenta, con signo */
  signed: number;
  provisional: boolean;
}

export interface Reconciliation<T extends StatementRow> {
  duplicates: T[];
  /** filas de la planilla que calzaron como duplicado */
  matched: number[];
  confirmed: { row: number; incoming: T; daysOff: number }[];
  fresh: T[];
}

const signedOf = (r: StatementRow) => (r.ingreso ?? 0) - (r.egreso ?? 0);

export function reconcile<T extends StatementRow>(incoming: T[], existing: SheetRow[], maxDays = 3): Reconciliation<T> {
  const used = new Set<number>();
  const duplicates: T[] = [];
  const pending: T[] = [];

  // 1) duplicados exactos contra lo confirmado
  for (const r of incoming) {
    const s = signedOf(r);
    const hit = existing.find((e) => !e.provisional && !used.has(e.row) && e.serial === r.serial && e.signed === s);
    if (hit) {
      used.add(hit.row);
      duplicates.push(r);
    } else pending.push(r);
  }

  // 2) confirmar provisorios, primero los que calzan el mismo día y después los más cercanos
  const candidates: { r: T; e: SheetRow; off: number }[] = [];
  for (const r of pending) {
    const s = signedOf(r);
    for (const e of existing) {
      if (!e.provisional || e.signed !== s) continue;
      const off = Math.abs(e.serial - r.serial);
      if (off <= maxDays) candidates.push({ r, e, off });
    }
  }
  candidates.sort((a, b) => a.off - b.off);
  const matched = new Set<T>();
  const confirmed: Reconciliation<T>['confirmed'] = [];
  for (const c of candidates) {
    if (matched.has(c.r) || used.has(c.e.row)) continue;
    matched.add(c.r);
    used.add(c.e.row);
    confirmed.push({ row: c.e.row, incoming: c.r, daysOff: c.off });
  }

  return {
    duplicates,
    matched: [...used].filter((row) => !confirmed.some((c) => c.row === row)),
    confirmed,
    fresh: pending.filter((r) => !matched.has(r)),
  };
}
