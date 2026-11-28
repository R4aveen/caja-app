import { parseCartola, splitNew } from './cartola.js';
import {
  KIND_DIRECTION,
  buildDescription,
  categorize,
  isIsoDate,
  isoToSerial,
  serialToIso,
  type Kind,
  type Rule,
} from './format.js';
import { CAJA, SETTINGS, STATS } from './layout.js';
import { HttpError, batchGet, batchUpdate, sheetIdOf, updateValues, type Cell } from './sheets.js';

export interface Movement {
  row: number;
  date: string;
  description: string;
  ingreso: number | null;
  egreso: number | null;
  category: string;
}

export interface Settings {
  cushion: number;
  cut: number;
  antThreshold: number;
  postPaydayDays: number;
}

const num = (v: Cell): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: Cell): string => (v === null || v === undefined ? '' : String(v));

function toMovements(raw: Cell[][], rules: Rule[]): Movement[] {
  const out: Movement[] = [];
  raw.forEach((r, i) => {
    const serial = num(r[0]);
    if (serial === null) return;
    const ingreso = num(r[2] ?? null) || null;
    const egreso = num(r[3] ?? null) || null;
    const description = str(r[1] ?? null);
    out.push({
      row: CAJA.firstRow + i,
      date: serialToIso(serial),
      description,
      ingreso,
      egreso,
      category: categorize(description, ingreso !== null && egreso === null, rules),
    });
  });
  return out;
}

const rulesFrom = (names: Cell[][], patterns: Cell[][]): Rule[] =>
  names.map((n, i) => ({ name: str(n[0]), pattern: str(patterns[i]?.[0] ?? null) })).filter((r) => r.name && r.pattern);

const settingsFrom = (v: Cell[][]): Settings => ({
  cushion: num(v[0]?.[0] ?? null) ?? 0,
  cut: num(v[1]?.[0] ?? null) ?? 0,
  antThreshold: num(v[2]?.[0] ?? null) ?? 5000,
  postPaydayDays: num(v[3]?.[0] ?? null) ?? 3,
});

async function loadCore() {
  const [rows, names, patterns, settings] = await batchGet([CAJA.rows, STATS.categoryNames, STATS.categoryRules, SETTINGS.range]);
  const rules = rulesFrom(names, patterns);
  return { movements: toMovements(rows, rules), rules, settings: settingsFrom(settings) };
}

export async function listMovements(month?: string) {
  const { movements, rules } = await loadCore();
  const filtered = month ? movements.filter((m) => m.date.startsWith(month)) : movements;
  return { movements: filtered.slice().reverse(), categories: [...rules.map((r) => r.name), 'Otros pagos'] };
}

function monthStats(movements: Movement[], month: string, settings: Settings, categoryOrder: string[]) {
  const inMonth = movements.filter((m) => m.date.startsWith(month));
  const egresos = inMonth.filter((m) => m.egreso);
  const totalOut = egresos.reduce((s, m) => s + (m.egreso ?? 0), 0);
  const totalIn = inMonth.reduce((s, m) => s + (m.ingreso ?? 0), 0);
  const byCat = new Map<string, { total: number; count: number }>();
  for (const m of egresos) {
    const c = byCat.get(m.category) ?? { total: 0, count: 0 };
    c.total += m.egreso ?? 0;
    c.count += 1;
    byCat.set(m.category, c);
  }
  const [y, mo] = month.split('-').map(Number);
  const days = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const daily = Array.from({ length: days }, (_, i) => {
    const d = `${month}-${String(i + 1).padStart(2, '0')}`;
    // solo compras: los traspasos son montos grandes y puntuales que tapan el gasto del día a día
    return egresos.filter((m) => m.date === d && !m.description.startsWith('Traspaso')).reduce((s, m) => s + (m.egreso ?? 0), 0);
  });
  const ants = egresos.filter((m) => (m.egreso ?? 0) < settings.antThreshold);
  const largest = egresos.reduce<Movement | null>((a, m) => (!a || (m.egreso ?? 0) > (a.egreso ?? 0) ? m : a), null);
  return {
    month,
    ingresos: totalIn,
    egresos: totalOut,
    saldo: totalIn - totalOut,
    count: inMonth.length,
    ants: { count: ants.length, total: ants.reduce((s, m) => s + (m.egreso ?? 0), 0) },
    largest,
    daily,
    categories: categoryOrder
      .map((name) => ({ name, ...(byCat.get(name) ?? { total: 0, count: 0 }) }))
      .map((c) => ({ ...c, share: totalOut ? c.total / totalOut : 0 })),
  };
}

/** Fecha de hoy en Chile (el servidor de Vercel corre en UTC). */
export function todayInChile(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(now);
}

function lastDays(movements: Movement[], today: string, n: number) {
  const out: { date: string; spent: number; purchases: number }[] = [];
  const base = Date.parse(`${today}T12:00:00Z`);
  for (let i = n - 1; i >= 0; i--) {
    const date = new Date(base - i * 86_400_000).toISOString().slice(0, 10);
    const day = movements.filter((m) => m.date === date && m.egreso);
    out.push({
      date,
      spent: day.reduce((s, m) => s + (m.egreso ?? 0), 0),
      purchases: day.filter((m) => !m.description.startsWith('Traspaso')).reduce((s, m) => s + (m.egreso ?? 0), 0),
    });
  }
  return out;
}

export async function getDashboard(month?: string) {
  const [rows, names, patterns, settingsRaw, budget, cycles, projInputs, projection] = await batchGet([
    CAJA.rows,
    STATS.categoryNames,
    STATS.categoryRules,
    SETTINGS.range,
    STATS.budget,
    STATS.cycles,
    STATS.projectionInputs,
    STATS.projection,
  ]);
  const rules = rulesFrom(names, patterns);
  const settings = settingsFrom(settingsRaw);
  const movements = toMovements(rows, rules);
  const b = budget.map((r) => r[0] ?? null);
  const months = [...new Set(movements.map((m) => m.date.slice(0, 7)))].sort();
  const selected = month && months.includes(month) ? month : months[months.length - 1];
  const categoryOrder = [...rules.map((r) => r.name), 'Otros pagos'];

  const saldo = movements.reduce((s, m) => s + (m.ingreso ?? 0) - (m.egreso ?? 0), 0);
  return {
    updatedAt: new Date().toISOString(),
    lastMovement: movements.at(-1)?.date ?? null,
    saldo,
    settings,
    budget: {
      nextPayday: num(b[0]) !== null ? serialToIso(num(b[0])!) : null,
      from: num(b[1]) !== null ? serialToIso(num(b[1])!) : null,
      daysLeft: num(b[2]) ?? 0,
      saldo: num(b[3]) ?? saldo,
      cushion: num(b[4]) ?? 0,
      available: num(b[5]) ?? 0,
      perDay: num(b[6]) ?? 0,
      perWeek: num(b[7]) ?? 0,
      normalPerDay: num(b[8]) ?? 0,
      margin: num(b[9]) ?? 0,
    },
    cycles: cycles
      .filter((c) => num(c[1] ?? null) !== null)
      .map((c) => ({
        start: serialToIso(num(c[1])!),
        end: num(c[2]) !== null ? serialToIso(num(c[2])!) : null,
        days: num(c[3]) ?? 0,
        complete: str(c[4]) === 'Sí',
        ingresos: num(c[5]) ?? 0,
        egresos: num(c[6]) ?? 0,
        ahorro: num(c[7]) ?? 0,
        spentShare: num(c[8]) ?? 0,
        perDay: num(c[9]) ?? 0,
        firstDays: num(c[10]) ?? 0,
      })),
    projection: {
      salary: num(projInputs[0]?.[0] ?? null) ?? 0,
      spendPerCycle: num(projInputs[1]?.[0] ?? null) ?? 0,
      spendWithCut: num(projInputs[2]?.[0] ?? null) ?? 0,
      points: projection.map((p) => ({
        label: typeof p[0] === 'number' ? `Ciclo ${p[0]}` : 'Ahora',
        date: num(p[1]) !== null ? serialToIso(num(p[1])!) : null,
        base: num(p[4]) ?? 0,
        withCut: num(p[6]) ?? 0,
      })),
    },
    months: months.map((m) => {
      const inM = movements.filter((x) => x.date.startsWith(m));
      return {
        month: m,
        ingresos: inM.reduce((s, x) => s + (x.ingreso ?? 0), 0),
        egresos: inM.reduce((s, x) => s + (x.egreso ?? 0), 0),
      };
    }),
    month: selected ? monthStats(movements, selected, settings, categoryOrder) : null,
    recent: movements.slice(-8).reverse(),
    today: todayInChile(),
    week: lastDays(movements, todayInChile(), 7),
    rules,
    categories: categoryOrder,
  };
}

export interface NewMovement {
  date: string;
  kind: Kind;
  name: string;
  amount: number;
}

function validate(items: unknown): NewMovement[] {
  if (!Array.isArray(items) || items.length === 0) throw new HttpError(400, 'Manda al menos un movimiento en "items".');
  if (items.length > 200) throw new HttpError(400, 'Máximo 200 movimientos por envío.');
  return items.map((it, i) => {
    const m = it as Partial<NewMovement>;
    const where = `Movimiento ${i + 1}`;
    if (!isIsoDate(m.date)) throw new HttpError(400, `${where}: la fecha debe venir como AAAA-MM-DD.`);
    if (!m.kind || !(m.kind in KIND_DIRECTION)) throw new HttpError(400, `${where}: tipo de movimiento desconocido.`);
    const amount = Math.round(Number(m.amount));
    if (!Number.isFinite(amount) || amount <= 0) throw new HttpError(400, `${where}: el monto debe ser mayor a cero.`);
    const name = String(m.name ?? '').trim();
    if (!name && m.kind !== 'sueldo') throw new HttpError(400, `${where}: falta el comercio o la persona.`);
    if (name.length > 80) throw new HttpError(400, `${where}: la descripción es muy larga (máximo 80 caracteres).`);
    return { date: m.date, kind: m.kind, name, amount };
  });
}

type RowValues = [number, string, number | '', number | ''];

/** Escribe filas al final de la tabla y luego ordena por fecha (ingresos primero dentro del día). */
async function appendRows(values: RowValues[]) {
  const [existing] = await batchGet(["'Caja'!A8:A"]);
  let last = CAJA.firstRow - 1;
  existing.forEach((r, i) => {
    if (r[0] !== null && r[0] !== undefined && r[0] !== '') last = CAJA.firstRow + i;
  });
  const start = last + 1;
  const end = start + values.length - 1;
  await updateValues(`'Caja'!A${start}:D${end}`, values);
  const sheetId = await sheetIdOf(CAJA.title);
  const sortEnd = Math.max(end, CAJA.lastFormattedRow);
  const requests: unknown[] = [
    {
      sortRange: {
        range: { sheetId, startRowIndex: CAJA.firstRow - 1, endRowIndex: sortEnd, startColumnIndex: 0, endColumnIndex: 4 },
        sortSpecs: [
          { dimensionIndex: 0, sortOrder: 'ASCENDING' },
          { dimensionIndex: 2, sortOrder: 'DESCENDING' },
        ],
      },
    },
  ];
  if (end > CAJA.lastFormattedRow) {
    // copia el formato de la última fila con formato a las filas nuevas
    requests.push({
      copyPaste: {
        source: { sheetId, startRowIndex: CAJA.lastFormattedRow - 1, endRowIndex: CAJA.lastFormattedRow, startColumnIndex: 0, endColumnIndex: 5 },
        destination: { sheetId, startRowIndex: CAJA.lastFormattedRow, endRowIndex: end, startColumnIndex: 0, endColumnIndex: 5 },
        pasteType: 'PASTE_FORMAT',
      },
    });
  }
  await batchUpdate(requests);
  return { added: values.length };
}

export async function addMovements(body: unknown) {
  const items = validate((body as { items?: unknown })?.items);
  const rows: RowValues[] = items.map((m) => {
    const income = KIND_DIRECTION[m.kind] === 'ingreso';
    return [isoToSerial(m.date), buildDescription(m.kind, m.name), income ? m.amount : '', income ? '' : m.amount];
  });
  const result = await appendRows(rows);
  return { ...result, items: rows.map((r) => ({ date: serialToIso(r[0]), description: r[1], ingreso: r[2] || null, egreso: r[3] || null })) };
}

export async function importCartola(body: unknown) {
  const { fileBase64, commit } = (body ?? {}) as { fileBase64?: string; commit?: boolean };
  if (!fileBase64) throw new HttpError(400, 'Falta el archivo (fileBase64).');
  const buffer = Buffer.from(fileBase64, 'base64');
  if (buffer.length > 4_000_000) throw new HttpError(413, 'El archivo pesa más de 4 MB.');
  let parsed;
  try {
    parsed = parseCartola(buffer);
  } catch (e) {
    throw new HttpError(422, (e as Error).message);
  }
  const { movements, rules } = await loadCore();
  const existing = movements.map((m) => ({ serial: isoToSerial(m.date), ingreso: m.ingreso, egreso: m.egreso }));
  const { fresh, duplicates } = splitNew(parsed.rows, existing);
  const preview = fresh.map((r) => ({
    date: serialToIso(r.serial),
    description: r.description,
    ingreso: r.ingreso,
    egreso: r.egreso,
    category: categorize(r.description, r.ingreso !== null && r.egreso === null, rules),
  }));
  let added = 0;
  if (commit && fresh.length) {
    const res = await appendRows(fresh.map((r) => [r.serial, r.description, r.ingreso ?? '', r.egreso ?? '']));
    added = res.added;
  }
  return { emittedAt: parsed.emittedAt, total: parsed.rows.length, duplicates: duplicates.length, fresh: preview, added };
}

export async function updateSettings(body: unknown) {
  const b = (body ?? {}) as Partial<Settings>;
  const current = settingsFrom((await batchGet([SETTINGS.range]))[0]);
  const next: Settings = { ...current };
  if (b.cushion !== undefined) {
    if (!(Number(b.cushion) >= 0)) throw new HttpError(400, 'El colchón no puede ser negativo.');
    next.cushion = Math.round(Number(b.cushion));
  }
  if (b.cut !== undefined) {
    const v = Number(b.cut);
    if (!(v >= 0 && v <= 0.9)) throw new HttpError(400, 'El recorte debe estar entre 0% y 90%.');
    next.cut = v;
  }
  if (b.antThreshold !== undefined) {
    if (!(Number(b.antThreshold) > 0)) throw new HttpError(400, 'El umbral de gasto hormiga debe ser mayor a cero.');
    next.antThreshold = Math.round(Number(b.antThreshold));
  }
  if (b.postPaydayDays !== undefined) {
    const v = Math.round(Number(b.postPaydayDays));
    if (!(v >= 1 && v <= 15)) throw new HttpError(400, 'Los días post sueldo deben estar entre 1 y 15.');
    next.postPaydayDays = v;
  }
  await updateValues(SETTINGS.range, [[next.cushion], [next.cut], [next.antThreshold], [next.postPaydayDays]]);
  return { settings: next };
}
