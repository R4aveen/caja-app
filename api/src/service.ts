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
import { ACCOUNTS, CAJA, DEFAULT_ACCOUNT, FIXED, INTERNAL_CATEGORY, RECONCILE_DAYS, SETTINGS, STATEMENT_REF, STATEMENTS, STATS, STATUS, TAGS } from './layout.js';
import { GAP_PREFIX, gapsOf, planGaps, recordsFrom, type StatementRecord } from './chain.js';
import { TAG_KINDS, analyzePeople, effectiveOf, tagsFrom, type PeopleAnalysis, type Tag, type TagKind } from './people.js';
import { OWN_UNTRACKED, findPairs } from './pairing.js';
import { HttpError, batchGet, batchUpdate, batchUpdateValues, ensureRows, sheetInfo, updateValues, type Cell } from './sheets.js';
import { reconcile } from './reconcile.js';
import { cycleBudget } from './cycle.js';
import { commissions, findDoubleCharges, findSubscriptions, merchantKey } from './insights.js';
import { ADJUST_PREFIX, parseAdjustment, planAdjustment, refreshAdjustments } from './adjust.js';
import { parseStatement, type ParsedStatement } from './statement.js';
import { clp, notify } from './telegram.js';

export interface Movement {
  row: number;
  date: string;
  description: string;
  ingreso: number | null;
  egreso: number | null;
  account: string;
  /** Monto de un traspaso entre tus cuentas: positivo si entró a esta cuenta, negativo si salió. */
  internal: number | null;
  category: string;
  /** Provisorio: vino de un correo o se anotó a mano y todavía no aparece en la cartola. */
  status: 'provisional' | 'confirmed';
  /** Número de operación del banco o id del correo; evita anotar dos veces lo mismo. */
  externalId: string | null;
  /** Préstamo, compartido o devolución, si lo marcaste */
  tag?: { kind: TagKind; person: string; mine: number | null } | null;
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
    const internal = num(r[5] ?? null) || null;
    const description = str(r[1] ?? null);
    out.push({
      row: CAJA.firstRow + i,
      date: serialToIso(serial),
      description,
      ingreso,
      egreso,
      account: str(r[4] ?? null) || DEFAULT_ACCOUNT,
      internal,
      category: internal ? INTERNAL_CATEGORY : categorize(description, ingreso !== null && egreso === null, rules),
      status: str(r[6] ?? null) === STATUS.provisional ? 'provisional' : 'confirmed',
      externalId: str(r[7] ?? null) || null,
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

function withTags(movements: Movement[], tags: Map<string, Tag>) {
  for (const m of movements) {
    const t = m.externalId ? tags.get(m.externalId) : undefined;
    m.tag = t ? { kind: t.kind, person: t.person, mine: t.mine } : null;
  }
  return movements;
}

export async function loadCore() {
  const [rows, names, patterns, settings, tagRows, statementRows] = await batchGet([
    CAJA.rows,
    STATS.categoryNames,
    STATS.categoryRules,
    SETTINGS.range,
    TAGS.range,
    STATEMENTS.range,
  ]);
  const rules = rulesFrom(names, patterns);
  const tags = tagsFrom(tagRows);
  const statements = recordsFrom(statementRows);
  return { movements: withTags(toMovements(rows, rules), tags), rules, settings: settingsFrom(settings), tags, statements };
}

/** Ajustes que la API pone sola o que anotas tú: no son movimientos del banco ni gasto ni ingreso. */
export const isAdjustment = (m: Movement) => !!m.externalId && (m.externalId.startsWith(ADJUST_PREFIX) || m.externalId.startsWith(GAP_PREFIX));

const accountsOf = (movements: Movement[]) => [...new Set([...ACCOUNTS, ...movements.map((m) => m.account)])];

export async function listMovements(month?: string, account?: string) {
  const { movements, rules } = await loadCore();
  const filtered = movements.filter((m) => (!month || m.date.startsWith(month)) && (!account || m.account === account));
  return {
    movements: filtered.slice().reverse(),
    categories: [...rules.map((r) => r.name), 'Otros pagos'],
    accounts: accountsOf(movements),
  };
}

function monthStats(movements: Movement[], month: string, settings: Settings, categoryOrder: string[], people: PeopleAnalysis | null = null) {
  const inMonth = movements.filter((m) => m.date.startsWith(month));
  // préstamos y la parte ajena de lo compartido no son gasto; las devoluciones no son ingreso
  const out = (m: Movement) => effectiveOf(m, people).out;
  const inn = (m: Movement) => effectiveOf(m, people).in;
  const egresos = inMonth.filter((m) => out(m) > 0);
  const totalOut = egresos.reduce((s, m) => s + out(m), 0);
  const totalIn = inMonth.reduce((s, m) => s + inn(m), 0);
  const lent = inMonth.reduce((s, m) => s + (m.egreso ?? 0) - out(m), 0);
  const repaid = inMonth.reduce((s, m) => s + (m.ingreso ?? 0) - inn(m), 0);
  const byCat = new Map<string, { total: number; count: number }>();
  for (const m of egresos) {
    const c = byCat.get(m.category) ?? { total: 0, count: 0 };
    c.total += out(m);
    c.count += 1;
    byCat.set(m.category, c);
  }
  const [y, mo] = month.split('-').map(Number);
  const days = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const daily = Array.from({ length: days }, (_, i) => {
    const d = `${month}-${String(i + 1).padStart(2, '0')}`;
    // solo compras: los traspasos son montos grandes y puntuales que tapan el gasto del día a día
    return egresos.filter((m) => m.date === d && !m.description.startsWith('Traspaso')).reduce((s, m) => s + out(m), 0);
  });
  const ants = egresos.filter((m) => out(m) < settings.antThreshold);
  const largest = egresos.reduce<Movement | null>((a, m) => (!a || out(m) > out(a) ? m : a), null);
  const moved = inMonth
    .filter((m) => (m.internal ?? 0) > 0 && !isAdjustment(m))
    .reduce((s, m) => s + (m.internal ?? 0), 0);
  return {
    month,
    ingresos: totalIn,
    egresos: totalOut,
    saldo: totalIn - totalOut,
    count: inMonth.length,
    betweenAccounts: moved,
    /** préstamos y partes ajenas de lo compartido de este mes, y lo que te devolvieron */
    lent,
    repaid,
    ants: { count: ants.length, total: ants.reduce((s, m) => s + out(m), 0) },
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

function fixedFrom(rows: Cell[][]) {
  return rows
    .map((r, i) => ({
      row: 8 + i,
      name: str(r[0] ?? null),
      amount: num(r[1] ?? null) ?? 0,
      day: num(r[2] ?? null) ?? 1,
      match: str(r[3] ?? null),
      active: r[4] === true || str(r[4] ?? null).toUpperCase() === 'TRUE',
      nextDate: num(r[5] ?? null) !== null ? serialToIso(num(r[5] ?? null)!) : null,
      paid: r[6] === true || str(r[6] ?? null).toUpperCase() === 'TRUE',
      pending: num(r[7] ?? null) ?? 0,
    }))
    .filter((f) => f.name);
}

export type BudgetBase = 'ciclo' | 'saldo';

export async function getDashboard(month?: string, base: BudgetBase = 'ciclo') {
  return (await dashboardData(month, base)).dashboard;
}

/** El dashboard y los movimientos con los que se calculó (una sola lectura de la planilla). */
export async function dashboardData(month?: string, base: BudgetBase = 'ciclo') {
  const [rows, names, patterns, settingsRaw, budget, cycles, projInputs, projection, fixedTotals, fixedRows, tagRows] = await batchGet([
    CAJA.rows,
    STATS.categoryNames,
    STATS.categoryRules,
    SETTINGS.range,
    STATS.budget,
    STATS.cycles,
    STATS.projectionInputs,
    STATS.projection,
    FIXED.totals,
    FIXED.rows,
    TAGS.range,
  ]);
  const rules = rulesFrom(names, patterns);
  const settings = settingsFrom(settingsRaw);
  const tags = tagsFrom(tagRows);
  const movements = withTags(toMovements(rows, rules), tags);
  const people = analyzePeople(movements, tags);
  const b = budget.map((r) => r[0] ?? null);
  const months = [...new Set(movements.map((m) => m.date.slice(0, 7)))].sort();
  const selected = month && months.includes(month) ? month : months[months.length - 1];
  const categoryOrder = [...rules.map((r) => r.name), 'Otros pagos'];
  const balance = (list: Movement[]) => list.reduce((s, m) => s + (m.ingreso ?? 0) - (m.egreso ?? 0) + (m.internal ?? 0), 0);
  const saldo = balance(movements);
  const today = todayInChile();

  const dashboard = {
    updatedAt: new Date().toISOString(),
    lastMovement: movements.at(-1)?.date ?? null,
    saldo,
    accounts: accountsOf(movements).map((name) => {
      const list = movements.filter((m) => m.account === name);
      const adj = list.map(parseAdjustment).find(Boolean) ?? null;
      return {
        name,
        saldo: balance(list),
        count: list.length,
        // si cuadraste con el banco: cuánto falta por movimientos que todavía no llegan
        adjustment: adj ? { amount: adj.amount, date: adj.date, bank: adj.bank } : null,
      };
    }),
    settings,
    budget: budgetOf(b, base, {
      movements,
      people,
      today,
      saldo,
      // último día de pago: el inicio de ciclo más reciente que no sea futuro (Estadísticas!B30:B35)
      payday: lastPayday(cycles.map((c) => num(c[1] ?? null)).filter((n): n is number => n !== null).map(serialToIso), today),
    }),
    fixed: {
      monthly: num(fixedTotals[0]?.[0] ?? null) ?? 0,
      pending: num(fixedTotals[1]?.[0] ?? null) ?? 0,
      items: fixedFrom(fixedRows),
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
        ingresos: inM.reduce((s, x) => s + effectiveOf(x, people).in, 0),
        egresos: inM.reduce((s, x) => s + effectiveOf(x, people).out, 0),
      };
    }),
    month: selected ? monthStats(movements, selected, settings, categoryOrder, people) : null,
    /** quién te debe plata */
    people: people.people.filter((p) => p.owed > 0).map(({ person, owed }) => ({ person, owed })),
    recent: movements.slice(-8).reverse(),
    today,
    week: lastDays(movements, today, 7),
    rules,
    categories: categoryOrder,
  };
  return { dashboard, movements, people, rules };
}

// ---------- escribir ----------

export interface NewMovement {
  date: string;
  kind: Kind | 'interno';
  name: string;
  amount: number;
  account?: string;
  toAccount?: string;
}

/**
 * Presupuesto del día. "ciclo" (por defecto): desde el último sueldo hasta hoy, sin depender de la historia.
 * "saldo": el de la planilla (Estadísticas), que usa el saldo total de todas las cuentas.
 */
/** El inicio de ciclo más reciente que ya llegó. Estadísticas!G6 es "hoy", no el día de pago. */
export function lastPayday(starts: string[], today: string): string | null {
  const past = starts.filter((d) => d <= today).sort();
  return past.at(-1) ?? null;
}

function budgetOf(b: Cell[], base: BudgetBase, ctx: { movements: Movement[]; people: PeopleAnalysis; today: string; saldo: number; payday: string | null }) {
  const sheet = {
    nextPayday: num(b[0]) !== null ? serialToIso(num(b[0])!) : null,
    from: ctx.payday,
    daysLeft: num(b[2]) ?? 0,
    saldo: num(b[3]) ?? ctx.saldo,
    cushion: num(b[4]) ?? 0,
    available: num(b[5]) ?? 0,
    free: 0,
    perDay: num(b[6]) ?? 0,
    perWeek: num(b[7]) ?? 0,
    normalPerDay: num(b[8]) ?? 0,
    margin: num(b[9]) ?? 0,
    fixedPending: num(b[10]) ?? 0,
  };
  // `available` nunca baja de 0; `free` conserva cuánto falta cuando ya te pasaste
  sheet.free = sheet.available > 0 ? sheet.available : Math.min(0, sheet.saldo - sheet.fixedPending - sheet.cushion);
  if (base === 'saldo' || !sheet.from) return { ...sheet, base: 'saldo' as const, cycle: null };
  const c = cycleBudget({
    movements: ctx.movements,
    people: ctx.people,
    from: sheet.from,
    today: ctx.today,
    daysLeft: sheet.daysLeft,
    cushion: sheet.cushion,
    fixedPending: sheet.fixedPending,
    fallbackPace: sheet.normalPerDay,
    isAdjustment,
  });
  return {
    ...sheet,
    base: 'ciclo' as const,
    available: c.available,
    free: c.free,
    perDay: c.perDay,
    perWeek: c.perWeek,
    normalPerDay: c.pace,
    margin: c.margin,
    /** desde el sueldo hasta hoy: lo que entró, lo que salió y lo que queda */
    cycle: { from: c.from, income: c.income, spent: c.spent, purchases: c.purchases, left: c.left, days: c.days },
  };
}

const validAccount = (a: unknown, where: string) => {
  const v = String(a ?? DEFAULT_ACCOUNT).trim();
  if (!v || v.length > 40) throw new HttpError(400, `${where}: la cuenta no es válida.`);
  return v;
};

function validate(items: unknown): NewMovement[] {
  if (!Array.isArray(items) || items.length === 0) throw new HttpError(400, 'Manda al menos un movimiento en "items".');
  if (items.length > 200) throw new HttpError(400, 'Máximo 200 movimientos por envío.');
  return items.map((it, i) => {
    const m = it as Partial<NewMovement>;
    const where = `Movimiento ${i + 1}`;
    if (!isIsoDate(m.date)) throw new HttpError(400, `${where}: la fecha debe venir como AAAA-MM-DD.`);
    if (!m.kind || !(m.kind in KIND_DIRECTION || m.kind === 'interno')) throw new HttpError(400, `${where}: tipo de movimiento desconocido.`);
    const amount = Math.round(Number(m.amount));
    if (!Number.isFinite(amount) || amount <= 0) throw new HttpError(400, `${where}: el monto debe ser mayor a cero.`);
    const name = String(m.name ?? '').trim();
    if (!name && m.kind !== 'sueldo' && m.kind !== 'interno') throw new HttpError(400, `${where}: falta el comercio o la persona.`);
    if (name.length > 80) throw new HttpError(400, `${where}: la descripción es muy larga (máximo 80 caracteres).`);
    const account = validAccount(m.account, where);
    let toAccount: string | undefined;
    if (m.kind === 'interno') {
      toAccount = validAccount(m.toAccount, where);
      if (toAccount === account) throw new HttpError(400, `${where}: elige dos cuentas distintas.`);
    }
    return { date: m.date, kind: m.kind, name, amount, account, toAccount };
  });
}

/** fecha, descripción, ingreso, egreso, cuenta, entre mis cuentas, estado, id */
export type RowValues = [number, string, number | '', number | '', string, number | '', string, string];

/** Escribe filas al final de la tabla y luego ordena por fecha (ingresos primero dentro del día). */
/** knownLast: última fila con datos si ya se leyó la planilla (ahorra una lectura; Google permite 60 por minuto). */
export async function appendRows(values: RowValues[], knownLast?: number) {
  let last = knownLast ?? CAJA.firstRow - 1;
  if (knownLast === undefined) {
    const [existing] = await batchGet(["'Caja'!A8:A"]);
    existing.forEach((r, i) => {
      if (r[0] !== null && r[0] !== undefined && r[0] !== '') last = CAJA.firstRow + i;
    });
  }
  const start = last + 1;
  const end = start + values.length - 1;
  // Google no agrega filas solo: si la tabla llega al final de la pestaña, se agregan antes de escribir
  const { sheetId, rowCount } = await ensureRows(CAJA.title, end);
  await updateValues(`'Caja'!A${start}:H${end}`, values);
  const requests: unknown[] = [sortRequest(sheetId, rowCount)];
  if (end > CAJA.lastFormattedRow) {
    requests.push({
      copyPaste: {
        source: { sheetId, startRowIndex: CAJA.lastFormattedRow - 1, endRowIndex: CAJA.lastFormattedRow, startColumnIndex: 0, endColumnIndex: CAJA.formatColumns },
        destination: { sheetId, startRowIndex: CAJA.lastFormattedRow, endRowIndex: end, startColumnIndex: 0, endColumnIndex: CAJA.formatColumns },
        pasteType: 'PASTE_FORMAT',
      },
    });
  }
  await batchUpdate(requests);
  return { added: values.length };
}

/** Ordena toda la tabla, hasta la última fila de la pestaña. */
function sortRequest(sheetId: number, end: number) {
  return {
    sortRange: {
      range: { sheetId, startRowIndex: CAJA.firstRow - 1, endRowIndex: Math.max(end, CAJA.lastFormattedRow), startColumnIndex: 0, endColumnIndex: CAJA.dataColumns },
      sortSpecs: [
        { dimensionIndex: 0, sortOrder: 'ASCENDING' },
        { dimensionIndex: 2, sortOrder: 'DESCENDING' },
      ],
    },
  };
}

/** Ordena la tabla por fecha (cuando cambia la fecha de filas que ya estaban). */
export async function sortCaja() {
  const { sheetId, rowCount } = await sheetInfo(CAJA.title);
  await batchUpdate([sortRequest(sheetId, rowCount)]);
}

/** Busca traspasos entre tus cuentas que calcen por fecha y monto, y los pasa a la columna "Entre mis cuentas". */
export async function pairTransfers() {
  const { movements } = await loadCore();
  const pairs = findPairs(movements.map((m) => ({ ...m, serial: isoToSerial(m.date) })));
  // con tu cuenta de ahorro no hay otra pata en la planilla: el movimiento solo se pasa a "Entre mis cuentas"
  const savings = movements.filter((m) => !m.internal && (m.ingreso || m.egreso) && OWN_UNTRACKED.test(m.description));
  if (!pairs.length && !savings.length) return { paired: 0, savings: 0, pairs: [] };
  const data = [
    ...pairs.flatMap((p) => [
      { range: `'Caja'!C${p.out.row}:F${p.out.row}`, values: [['', '', p.out.account, -p.amount]] as Cell[][] },
      { range: `'Caja'!C${p.in.row}:F${p.in.row}`, values: [['', '', p.in.account, p.amount]] as Cell[][] },
    ]),
    ...savings.map((m) => ({ range: `'Caja'!C${m.row}:F${m.row}`, values: [['', '', m.account, (m.ingreso ?? 0) - (m.egreso ?? 0)]] as Cell[][] })),
  ];
  await batchUpdateValues(data);
  return {
    paired: pairs.length,
    savings: savings.length,
    pairs: pairs.map((p) => ({ date: serialToIso(p.out.serial), amount: p.amount, from: p.out.account, to: p.in.account })),
  };
}

/**
 * Borra de una cuenta las filas que vinieron de cartolas (para volver a importarlas limpias).
 * Mantiene lo provisorio y lo que vino por aviso de correo (tiene id de correo u operación).
 * Los traspasos de otras cuentas que estaban emparejados con esas filas vuelven a ser gasto o ingreso
 * hasta que la nueva importación los empareje otra vez.
 */
export async function rebuildAccount(body: unknown) {
  const { account: raw, confirm } = (body ?? {}) as { account?: string; confirm?: boolean };
  const account = validAccount(raw, 'Rehacer');
  if (confirm !== true) throw new HttpError(400, 'Esto borra filas de la planilla: manda confirm: true.');
  const { movements, statements } = await loadCore();
  // las cartolas de la cuenta se vuelven a registrar al reimportarlas
  const records = statements.filter((r) => r.account === account);
  if (records.length) await batchUpdateValues(records.map((r) => ({ range: `'Cartolas'!A${r.row}:G${r.row}`, values: [['', '', '', '', '', '', '']] as Cell[][] })));
  const fromStatement = (m: Movement) =>
    m.account === account &&
    m.status === 'confirmed' &&
    (!m.externalId || STATEMENT_REF.test(m.externalId) || m.externalId.startsWith('apertura:') || m.externalId.startsWith(GAP_PREFIX));
  const ownTransfer = /^traspaso (a|de):/i;
  let reverted = 0;
  const kept: RowValues[] = [];
  for (const m of movements) {
    if (fromStatement(m)) continue;
    let { ingreso, egreso, internal } = m;
    // pata de un traspaso emparejado sin id: vuelve a ser gasto o ingreso para que se empareje de nuevo
    if (m.account !== account && internal && !m.externalId && ownTransfer.test(m.description)) {
      if (internal < 0) egreso = -internal;
      else ingreso = internal;
      internal = null;
      reverted++;
    }
    kept.push([
      isoToSerial(m.date),
      m.description,
      ingreso ?? '',
      egreso ?? '',
      m.account,
      internal ?? '',
      m.status === 'provisional' ? STATUS.provisional : STATUS.confirmed,
      m.externalId ?? '',
    ]);
  }
  const removed = movements.length - kept.length;
  if (!removed) return { account, removed: 0, reverted: 0 };
  // se reescribe la tabla completa: las filas que quedan arriba y el resto en blanco
  const last = Math.max(...movements.map((m) => m.row));
  const blanks = Array.from({ length: last - CAJA.firstRow + 1 - kept.length }, () => ['', '', '', '', '', '', '', ''] as Cell[]);
  await updateValues(`'Caja'!A${CAJA.firstRow}:H${last}`, [...kept, ...blanks] as Cell[][]);
  return { account, removed, reverted };
}

/** Suscripciones, cobros dobles y comisiones que se ven en tus movimientos. */
export async function getInsights() {
  const { dashboard, movements } = await dashboardData();
  return insightsFrom(movements, dashboard.fixed.items, dashboard.today);
}

export function insightsFrom(movements: Movement[], fixed: { name: string; match: string; active: boolean }[], today: string) {
  const fold = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const subscriptions = findSubscriptions(movements, today).map((sub) => {
    // ¿ya está en gastos fijos? se compara el texto que busca el gasto fijo, o su nombre, con el comercio
    const inFixed = fixed.some((f) => {
      if (!f.active) return false;
      const t = fold(f.match || f.name).trim();
      return !!t && (fold(sub.name).includes(t) || sub.key.includes(merchantKey(t)) || t.includes(sub.key));
    });
    return { ...sub, inFixed };
  });
  return {
    today,
    subscriptions,
    monthlySubscriptions: subscriptions.reduce((s, x) => s + x.amount, 0),
    doubleCharges: findDoubleCharges(movements, today),
    commissions: commissions(movements, today),
  };
}

/** Quién te debe y el detalle de cada préstamo, compartido y devolución. */
export async function getPeople() {
  const { movements, tags } = await loadCore();
  return { people: analyzePeople(movements, tags).people };
}

/**
 * Marca un movimiento como préstamo, compartido o devolución (o lo desmarca con kind null).
 * Se identifica por fila, y se comprueba con fecha y monto por si la planilla se reordenó.
 */
export async function setTag(body: unknown) {
  const { row, date, amount, kind, person, mine, note } = (body ?? {}) as {
    row?: number;
    date?: string;
    amount?: number;
    kind?: TagKind | null;
    person?: string;
    mine?: number;
    note?: string;
  };
  if (kind !== null && kind !== undefined && !TAG_KINDS.includes(kind)) throw new HttpError(400, `El tipo debe ser ${TAG_KINDS.join(', ')}.`);
  const { movements, tags } = await loadCore();
  const m = movements.find((x) => x.row === row);
  const amountOf = (x: Movement) => Math.abs((x.ingreso ?? 0) - (x.egreso ?? 0));
  if (!m || m.date !== date || amountOf(m) !== Math.round(Number(amount)))
    throw new HttpError(409, 'Ese movimiento cambió de lugar en la planilla. Actualiza e intenta de nuevo.');
  if (m.internal) throw new HttpError(400, 'Los traspasos entre tus cuentas no se pueden marcar.');
  if (kind === 'Préstamo' && !m.egreso) throw new HttpError(400, 'Un préstamo tiene que ser una salida de plata.');
  if (kind === 'Compartido' && !m.egreso) throw new HttpError(400, 'Un gasto compartido tiene que ser una salida de plata.');
  if (kind === 'Devolución' && !m.ingreso) throw new HttpError(400, 'Una devolución tiene que ser plata que entra.');

  let id = m.externalId;
  const data: { range: string; values: Cell[][] }[] = [];
  if (!id && kind) {
    // el movimiento no tenía id: se le da uno para poder recordarlo aunque cambie de fila
    id = `tag:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    data.push({ range: `'Caja'!H${m.row}`, values: [[id]] });
  }
  const existing = id ? tags.get(id) : undefined;
  const cleanPerson = String(person ?? '').trim().slice(0, 60);
  const values: Cell[] = kind
    ? [id!, kind, cleanPerson, kind === 'Compartido' && Number.isFinite(Number(mine)) ? Math.round(Number(mine)) : '', String(note ?? '').slice(0, 200)]
    : ['', '', '', '', ''];
  if (existing) data.push({ range: `'Etiquetas'!A${existing.row}:E${existing.row}`, values: [values] });
  else if (kind) {
    const lastRow = Math.max(TAGS.firstRow - 1, ...[...tags.values()].map((t) => t.row));
    data.push({ range: `'Etiquetas'!A${lastRow + 1}:E${lastRow + 1}`, values: [values] });
  }
  if (data.length) await batchUpdateValues(data);
  return { row: m.row, id, kind: kind ?? null };
}

/** Guarda la cartola en la pestaña Cartolas y pone al día los ajustes por tramos que faltan. */
async function saveStatementRecord(record: StatementRecord, statements: StatementRecord[], format: string) {
  const same = statements.find((r) => r.account === record.account && r.from === record.from && r.to === record.to);
  const row = same?.row ?? Math.max(STATEMENTS.firstRow - 1, ...statements.map((r) => r.row)) + 1;
  await updateValues(`'Cartolas'!A${row}:G${row}`, [[record.account, record.from, record.to, record.opening, record.closing, format, todayInChile()]]);
  await applyGaps(record.account);
}

/** Agrega, cambia o borra los ajustes de tramo de una cuenta según la cadena de cartolas. */
export async function applyGaps(account?: string) {
  const { movements, statements } = await loadCore();
  // sin cartolas registradas no hay cadena que revisar
  if (!statements.length) return { changed: 0 };
  const changes = planGaps(movements, statements, account);
  if (!changes.length) return { changed: 0 };
  const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}`;
  const label = (g: { after: string; before: string }) => `Ajuste: falta la cartola del ${dm(g.after)} al ${dm(g.before)}`;
  const updates = changes.flatMap((c) =>
    c.kind === 'update'
      ? [{ range: `'Caja'!A${c.row}:B${c.row}`, values: [[isoToSerial(c.gap.before), label(c.gap)]] as Cell[][] }, { range: `'Caja'!F${c.row}`, values: [[c.gap.amount]] as Cell[][] }]
      : c.kind === 'remove'
        ? [{ range: `'Caja'!A${c.row}:H${c.row}`, values: [['', '', '', '', '', '', '', '']] as Cell[][] }]
        : [],
  );
  if (updates.length) await batchUpdateValues(updates);
  const adds: RowValues[] = changes.flatMap((c) =>
    c.kind === 'add' ? [[isoToSerial(c.gap.before), label(c.gap), '', '', c.gap.account, c.gap.amount, STATUS.confirmed, c.gap.id] as RowValues] : [],
  );
  const last = movements.length ? Math.max(...movements.map((m) => m.row)) : CAJA.firstRow - 1;
  if (adds.length) await appendRows(adds, last);
  else await sortCaja();
  return { changed: changes.length };
}

/** Recalcula los ajustes de "cuadrar con el banco" después de un cambio. */
export async function applyAdjustments(covered: Record<string, string> = {}) {
  const { movements } = await loadCore();
  const changes = refreshAdjustments(movements, covered);
  if (!changes.length) return { changed: 0 };
  await batchUpdateValues(
    changes.map((c) =>
      c.kind === 'update'
        ? { range: `'Caja'!F${c.row}`, values: [[c.amount]] as Cell[][] }
        : { range: `'Caja'!A${c.row}:H${c.row}`, values: [['', '', '', '', '', '', '', '']] as Cell[][] },
    ),
  );
  if (changes.some((c) => c.kind === 'remove')) await sortCaja();
  return { changed: changes.length };
}

/** Anotas el saldo que ves en el banco y la planilla agrega (o reemplaza) el ajuste por lo que falta. */
export async function setBankBalance(body: unknown) {
  const { account: raw, balance, date: rawDate } = (body ?? {}) as { account?: string; balance?: number; date?: string };
  const account = validAccount(raw, 'Saldo del banco');
  const bank = Math.round(Number(balance));
  if (!Number.isFinite(bank)) throw new HttpError(400, 'El saldo debe ser un número.');
  const date = rawDate ?? todayInChile();
  if (!isIsoDate(date)) throw new HttpError(400, 'La fecha debe venir como AAAA-MM-DD.');
  const { movements } = await loadCore();
  const plan = planAdjustment(movements, account, bank, date);
  const sheet = bank - plan.amount;
  if (plan.remove.length)
    await batchUpdateValues(plan.remove.map((row) => ({ range: `'Caja'!A${row}:H${row}`, values: [['', '', '', '', '', '', '', '']] as Cell[][] })));
  if (plan.add) {
    const last = movements.length ? Math.max(...movements.map((m) => m.row)) : CAJA.firstRow - 1;
    await appendRows(
      [[plan.add.serial, 'Ajuste: movimientos que faltan', '', '', account, plan.add.amount, STATUS.confirmed, plan.add.id]],
      last,
    );
  } else if (plan.remove.length) await sortCaja();
  return { account, date, bank, sheet, adjustment: plan.amount };
}

export async function addMovements(body: unknown) {
  const result = await addMovementsRaw(body);
  // primero los tramos: el ajuste del banco se calcula con ellos incluidos
  await applyGaps().catch((e) => console.error('tramos', e));
  await applyAdjustments().catch((e) => console.error('ajustes', e));
  return result;
}

async function addMovementsRaw(body: unknown) {
  const items = validate((body as { items?: unknown })?.items);
  const rows: RowValues[] = items.flatMap((m): RowValues[] => {
    const serial = isoToSerial(m.date);
    if (m.kind === 'interno') {
      // un traspaso entre tus cuentas se anota con sus dos patas ya emparejadas
      return [
        [serial, `Traspaso A:${m.toAccount}`, '', '', m.account!, -m.amount, STATUS.provisional, ''],
        [serial, `Traspaso De:${m.account}`, '', '', m.toAccount!, m.amount, STATUS.provisional, ''],
      ];
    }
    const income = KIND_DIRECTION[m.kind] === 'ingreso';
    // lo anotado a mano queda provisorio hasta que aparezca en la cartola
    return [[serial, buildDescription(m.kind, m.name), income ? m.amount : '', income ? '' : m.amount, m.account!, '', STATUS.provisional, '']];
  });
  const result = await appendRows(rows);
  const pairing = await pairTransfers();
  return {
    ...result,
    paired: pairing.paired,
    items: rows.map((r) => ({ date: serialToIso(r[0]), description: r[1], ingreso: r[2] || null, egreso: r[3] || null, account: r[4] })),
  };
}

export async function importStatement(body: unknown) {
  const { fileBase64, commit, account: rawAccount, source } = (body ?? {}) as {
    fileBase64?: string;
    commit?: boolean;
    account?: string;
    source?: string;
  };
  if (!fileBase64) throw new HttpError(400, 'Falta el archivo (fileBase64).');
  const buffer = Buffer.from(fileBase64, 'base64');
  if (buffer.length > 4_000_000) throw new HttpError(413, 'El archivo pesa más de 4 MB.');
  let parsed: ParsedStatement;
  try {
    parsed = await parseStatement(buffer);
  } catch (e) {
    throw new HttpError(422, (e as Error).message);
  }
  // la cuenta sale del archivo; la que mande la app solo se usa si el archivo no lo dice
  if (!parsed.account && !rawAccount)
    throw new HttpError(422, 'No pude saber de qué cuenta es esta cartola. Elige la cuenta y vuelve a intentar.');
  const account = parsed.account ?? validAccount(rawAccount, 'Importación');
  const accountDetected = !!parsed.account;

  const { movements, rules, statements } = await loadCore();
  const mine = movements.filter((m) => m.account === account);
  // Las líneas con número de documento (BancoEstado) se reconocen por ese número: dos movimientos
  // del mismo monto el mismo día, uno en cada cartola, ya no se confunden.
  // Una línea ya importada se reconoce por su número Y su fecha: BancoEstado recicla los números de documento
  // (el mismo número aparece en 2024 y en 2026). Dentro de una cartola un número puede repetirse
  // (una transferencia y su comisión): se cuentan las repeticiones.
  const lineKey = (ref: string, date: string) => `${ref}|${date}`;
  const ids = new Map<string, number>();
  for (const m of mine)
    if (m.externalId && STATEMENT_REF.test(m.externalId)) {
      const k = lineKey(m.externalId, m.date);
      ids.set(k, (ids.get(k) ?? 0) + 1);
    }
  const known: typeof parsed.rows = [];
  const pending: typeof parsed.rows = [];
  for (const r of parsed.rows) {
    const k = r.ref ? lineKey(r.ref, serialToIso(r.serial)) : '';
    const left = k ? (ids.get(k) ?? 0) : 0;
    if (left > 0) {
      ids.set(k, left - 1);
      known.push(r);
    } else pending.push(r);
  }
  // Se cruza dentro de la misma cuenta, con su monto con signo (un traspaso interno cuenta con su monto original).
  // Los ajustes y el saldo inicial nunca son movimientos del banco.
  const candidates = mine
    .filter((m) => !isAdjustment(m) && !m.externalId?.startsWith('apertura:'))
    .map((m) => ({
      row: m.row,
      serial: isoToSerial(m.date),
      signed: (m.ingreso ?? 0) - (m.egreso ?? 0) + (m.internal ?? 0),
      provisional: m.status === 'provisional',
      statementLine: STATEMENT_REF.test(m.externalId ?? ''),
    }));
  // 1) líneas con número (PDF): no se cruzan con líneas de otra cartola, que ya tienen el suyo;
  //    así dos movimientos iguales el día que comparten dos cartolas no se confunden
  const withRef = pending.filter((r) => r.ref);
  const recRef = reconcile(withRef, candidates.filter((c) => !c.statementLine), RECONCILE_DAYS);
  // 2) líneas sin número (Excel, CSV): se cruzan con todo lo que quede, también con lo que vino de un PDF
  const used = new Set([...recRef.confirmed.map((c) => c.row), ...recRef.matched]);
  const withoutRef = pending.filter((r) => !r.ref);
  const recPlain = reconcile(withoutRef, candidates.filter((c) => !used.has(c.row)), RECONCILE_DAYS);
  const fresh = [...recRef.fresh, ...recPlain.fresh];
  const confirmed = [...recRef.confirmed, ...recPlain.confirmed];
  const duplicates = [...known, ...recRef.duplicates, ...recPlain.duplicates];
  const byRow = new Map(movements.map((m) => [m.row, m]));

  // saldo inicial: si la cartola es la más antigua que tenemos de esta cuenta, su "saldo anterior" entra como punto de partida
  const openingId = `apertura:${account}`;
  const openingRow = mine.find((m) => m.externalId === openingId);
  const fromSerial = parsed.from ? isoToSerial(parsed.from) : null;
  let opening: { action: 'add' | 'update'; amount: number; date: string } | null = null;
  if (fromSerial !== null && parsed.opening !== undefined && parsed.opening !== 0) {
    const earlier = mine.some((m) => m.externalId !== openingId && isoToSerial(m.date) < fromSerial);
    if (!earlier && !openingRow) opening = { action: 'add', amount: parsed.opening, date: parsed.from! };
    else if (!earlier && openingRow && fromSerial < isoToSerial(openingRow.date))
      opening = { action: 'update', amount: parsed.opening, date: parsed.from! };
  }

  // ¿cuadra con el saldo del banco? se calcula como quedaría la cuenta al final del período
  // la cadena de cartolas con esta incluida: dice qué tramos faltan (y sus ajustes)
  const thisRecord =
    parsed.from && parsed.to && parsed.opening !== undefined && parsed.closing !== undefined
      ? { row: 0, account, from: parsed.from, to: parsed.to, opening: parsed.opening, closing: parsed.closing }
      : null;
  const chain = thisRecord
    ? [...statements.filter((r) => !(r.account === account && r.from === thisRecord.from && r.to === thisRecord.to)), thisRecord]
    : statements;
  // lo que se va a confirmar pasa a la fecha del banco y deja de estar provisorio
  const confirmedDates = new Map(confirmed.map((c) => [c.row, serialToIso(c.incoming.serial)]));
  const afterImport = movements.map((m) => (confirmedDates.has(m.row) ? { ...m, date: confirmedDates.get(m.row)!, status: 'confirmed' as const } : m));
  const gaps = gapsOf(chain, afterImport).filter((g) => g.account === account);

  let check: { bank: number; sheet: number; ok: boolean } | null = null;
  const notInStatement: Movement[] = [];
  if (parsed.to && parsed.closing !== undefined && fromSerial !== null) {
    const toSerial = isoToSerial(parsed.to);
    const confirmedSerial = new Map(confirmed.map((c) => [c.row, c.incoming.serial]));
    const signed = (m: Movement) => (m.ingreso ?? 0) - (m.egreso ?? 0) + (m.internal ?? 0);
    const refs = new Set(parsed.rows.map((r) => r.ref).filter(Boolean));
    let sheet = 0;
    for (const m of mine) {
      if (opening?.action === 'update' && m.row === openingRow?.row) continue;
      const serial = confirmedSerial.get(m.row) ?? isoToSerial(m.date);
      // el último día lo comparte con la cartola siguiente: sus líneas no cuentan para esta
      const nextStatement = serial === toSerial && STATEMENT_REF.test(m.externalId ?? '') && !refs.has(m.externalId ?? undefined);
      const adjustment = isAdjustment(m);
      if (serial <= toSerial && !nextStatement && !adjustment) sheet += signed(m);
      if (m.status === 'provisional' && !adjustment && !confirmedSerial.has(m.row) && serial >= fromSerial && serial <= toSerial) notInStatement.push(m);
    }
    for (const r of fresh) if (r.serial <= toSerial) sheet += (r.ingreso ?? 0) - (r.egreso ?? 0);
    if (opening) sheet += opening.amount;
    for (const g of gaps) if (g.before <= parsed.to) sheet += g.amount;
    check = { bank: parsed.closing, sheet, ok: sheet === parsed.closing };
  }

  // vista previa de qué movimientos calzarían como traspaso con otra de tus cuentas
  const preview = fresh.map((r, i) => ({ ...r, row: -1 - i, account, internal: null }));
  const others = movements.filter((m) => m.account !== account && !m.internal).map((m) => ({ ...m, serial: isoToSerial(m.date) }));
  const willPair = new Set(
    findPairs([...others, ...preview])
      .flatMap((p) => [p.out.row, p.in.row])
      .filter((r) => r < 0),
  );

  let added = 0;
  let paired = 0;
  if (commit) {
    const updates = confirmed.flatMap((c) => [
      // el provisorio toma la fecha y la descripción que trae el banco
      { range: `'Caja'!A${c.row}:B${c.row}`, values: [[c.incoming.serial, c.incoming.description]] as Cell[][] },
      { range: `'Caja'!G${c.row}`, values: [[STATUS.confirmed]] as Cell[][] },
      // si no tenía id (anotado a mano), se queda con el número de documento
      ...(c.incoming.ref && !byRow.get(c.row)?.externalId ? [{ range: `'Caja'!H${c.row}`, values: [[c.incoming.ref]] as Cell[][] }] : []),
    ]);
    if (opening?.action === 'update' && openingRow)
      updates.push({
        range: `'Caja'!A${openingRow.row}:F${openingRow.row}`,
        values: [[isoToSerial(opening.date), `Saldo inicial ${account}`, '', '', account, opening.amount]],
      });
    if (updates.length) await batchUpdateValues(updates);

    const rows: RowValues[] = fresh.map((r) => [r.serial, r.description, r.ingreso ?? '', r.egreso ?? '', account, '', STATUS.confirmed, r.ref ?? '']);
    // el saldo inicial va en "Entre mis cuentas": suma al saldo pero no cuenta como ingreso del mes
    if (opening?.action === 'add')
      rows.unshift([isoToSerial(opening.date), `Saldo inicial ${account}`, '', '', account, opening.amount, STATUS.confirmed, openingId]);
    const lastRow = movements.length ? Math.max(...movements.map((m) => m.row)) : CAJA.firstRow - 1;
    if (rows.length) added = (await appendRows(rows, lastRow)).added - (opening?.action === 'add' ? 1 : 0);
    else if (confirmed.some((c) => c.daysOff > 0) || opening?.action === 'update') await sortCaja();
    if (fresh.length || confirmed.length) paired = (await pairTransfers()).paired;
    if (thisRecord) await saveStatementRecord(thisRecord, statements, parsed.format);
    else if (fresh.length || confirmed.length) await applyGaps(account);
    // la cartola trae lo que faltaba: el ajuste de esa cuenta se borra o se achica
    if (parsed.to && movements.some((m) => m.externalId?.startsWith(ADJUST_PREFIX))) await applyAdjustments({ [account]: parsed.to });
  }

  const result = {
    /** tramos sin cartola en esta cuenta: entre "after" y "before" falta una, con su ajuste */
    gaps: gaps.map(({ after, before, amount }) => ({ after, before, amount })),
    emittedAt: parsed.emittedAt,
    format: parsed.format,
    account,
    accountDetected,
    period: parsed.from && parsed.to ? { from: parsed.from, to: parsed.to } : null,
    total: parsed.rows.length,
    duplicates: duplicates.length,
    opening,
    check,
    notInStatement: notInStatement.map((m) => ({ date: m.date, description: m.description, amount: Math.abs((m.ingreso ?? 0) - (m.egreso ?? 0) + (m.internal ?? 0)) })),
    confirmed: confirmed.map((c) => ({
      date: serialToIso(c.incoming.serial),
      description: c.incoming.description,
      amount: Math.abs((c.incoming.ingreso ?? 0) - (c.incoming.egreso ?? 0)),
      wasDate: byRow.get(c.row)?.date ?? null,
      wasDescription: byRow.get(c.row)?.description ?? null,
    })),
    fresh: preview.map((r) => ({
      date: serialToIso(r.serial),
      description: r.description,
      ingreso: r.ingreso,
      egreso: r.egreso,
      account,
      internal: null,
      betweenAccounts: willPair.has(r.row),
      category: willPair.has(r.row) ? INTERNAL_CATEGORY : categorize(r.description, r.ingreso !== null && r.egreso === null, rules),
    })),
    added,
    paired,
  };
  if (commit && source === 'email') await notify(importSummary(result)).catch((e) => console.error('aviso', e));
  return result;
}

type ImportResult = {
  account: string;
  gaps?: { after: string; before: string; amount: number }[];
  period: { from: string; to: string } | null;
  total: number;
  duplicates: number;
  added: number;
  paired: number;
  confirmed: unknown[];
  opening: { action: 'add' | 'update'; amount: number } | null;
  check: { bank: number; sheet: number; ok: boolean } | null;
  notInStatement: { date: string; description: string; amount: number }[];
};

const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** Resumen corto de una cartola importada, para Telegram. */
export function importSummary(r: ImportResult) {
  const lines = [`Importé la cartola de ${r.account}${r.period ? ` (${dm(r.period.from)} al ${dm(r.period.to)})` : ''}.`];
  if (!r.added && !r.confirmed.length && !r.opening) lines.push(`Ya tenía sus ${r.total} movimientos, no cambió nada.`);
  else {
    const parts = [
      r.added && `${r.added} nuevo${r.added === 1 ? '' : 's'}`,
      r.confirmed.length && `${r.confirmed.length} confirmado${r.confirmed.length === 1 ? '' : 's'}`,
      r.duplicates && `${r.duplicates} ya estaba${r.duplicates === 1 ? '' : 'n'}`,
    ].filter(Boolean);
    lines.push(`${r.total} movimientos: ${parts.join(', ')}.`);
  }
  if (r.paired) lines.push(`${r.paired} traspaso${r.paired === 1 ? '' : 's'} entre tus cuentas emparejado${r.paired === 1 ? '' : 's'}.`);
  if (r.opening) lines.push(`Saldo inicial de ${r.account}: ${clp(r.opening.amount)}.`);
  if (r.check)
    lines.push(
      r.check.ok
        ? `El saldo cuadra con el banco: ${clp(r.check.bank)}.`
        : `Ojo: el banco dice ${clp(r.check.bank)} y la planilla ${clp(r.check.sheet)} (diferencia ${clp(r.check.sheet - r.check.bank)}). Puede faltar una cartola anterior.`,
    );
  if (r.gaps?.length)
    lines.push(
      ...r.gaps.map((g) => `Falta la cartola del ${dm(g.after)} al ${dm(g.before)}: agregué un ajuste de ${clp(g.amount)} para que el saldo calce con el banco.`),
    );
  if (r.notInStatement.length)
    lines.push(`No aparecen en la cartola: ${r.notInStatement.map((m) => `${m.description} ${clp(m.amount)}`).join(', ')}.`);
  return lines.join('\n');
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

export interface FixedInput {
  name: string;
  amount: number;
  day: number;
  match?: string;
  active?: boolean;
}

/** Reemplaza la lista completa de gastos fijos (la app manda la lista entera al guardar). */
export async function saveFixed(body: unknown) {
  const items = (body as { items?: unknown })?.items;
  if (!Array.isArray(items)) throw new HttpError(400, 'Manda la lista en "items".');
  if (items.length > FIXED.maxRows) throw new HttpError(400, `Máximo ${FIXED.maxRows} gastos fijos.`);
  const rows = items.map((it, i) => {
    const f = it as Partial<FixedInput>;
    const where = `Gasto fijo ${i + 1}`;
    const name = String(f.name ?? '').trim();
    if (!name || name.length > 60) throw new HttpError(400, `${where}: falta el nombre o es muy largo.`);
    const amount = Math.round(Number(f.amount));
    if (!(amount > 0)) throw new HttpError(400, `${where}: el monto debe ser mayor a cero.`);
    const day = Math.round(Number(f.day));
    if (!(day >= 1 && day <= 31)) throw new HttpError(400, `${where}: el día de pago va del 1 al 31.`);
    const match = String(f.match ?? '').trim().slice(0, 40);
    return [name, amount, day, match, f.active !== false] as Cell[];
  });
  const padded = [...rows, ...Array.from({ length: FIXED.maxRows - rows.length }, () => ['', '', '', '', false] as Cell[])];
  await updateValues(FIXED.inputs, padded);
  const [totals, fixedRows] = await batchGet([FIXED.totals, FIXED.rows]);
  return {
    monthly: num(totals[0]?.[0] ?? null) ?? 0,
    pending: num(totals[1]?.[0] ?? null) ?? 0,
    items: fixedFrom(fixedRows),
  };
}
