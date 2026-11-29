import type { Kind } from './format';
import { store } from './storage';

export interface Movement {
  row: number;
  date: string;
  description: string;
  ingreso: number | null;
  egreso: number | null;
  account: string;
  /** Traspaso entre mis cuentas: + entró a esta cuenta, - salió. */
  internal: number | null;
  category: string;
  /** Provisorio hasta que aparece en la cartola. Un servidor antiguo no lo manda. */
  status?: 'provisional' | 'confirmed';
  /** Con valor: tiene un aviso por correo del banco. */
  externalId?: string | null;
  /** préstamo, compartido o devolución, si lo marcaste */
  tag?: { kind: TagKind; person: string; mine: number | null } | null;
}

export interface Pending {
  today: string;
  provisional: number;
  /** Provisorios con 5 días o más sin aparecer en la cartola. */
  stale: (Movement & { amount: number })[];
}

/** Un provisorio que la cartola confirmó; toma la fecha y la descripción del banco. */
export interface Confirmed {
  date: string;
  description: string;
  amount: number;
  wasDate: string | null;
  wasDescription: string | null;
}

export interface FixedExpense {
  row?: number;
  name: string;
  amount: number;
  day: number;
  match: string;
  active: boolean;
  nextDate?: string | null;
  paid?: boolean;
  pending?: number;
}

export interface FixedSummary {
  monthly: number;
  pending: number;
  items: FixedExpense[];
}

export interface Settings {
  cushion: number;
  cut: number;
  antThreshold: number;
  postPaydayDays: number;
}

export interface Dashboard {
  updatedAt: string;
  lastMovement: string | null;
  saldo: number;
  accounts?: {
    name: string;
    saldo: number;
    count: number;
    /** ajuste por movimientos que faltan, si cuadraste esta cuenta con el banco */
    adjustment?: { amount: number; date: string; bank: number } | null;
  }[];
  /** quién te debe plata (préstamos y compartidos) */
  people?: { person: string; owed: number }[];
  fixed?: FixedSummary;
  settings: Settings;
  budget: {
    nextPayday: string | null;
    from: string | null;
    daysLeft: number;
    saldo: number;
    cushion: number;
    available: number;
    /** lo libre sin recortar en 0 (negativo si ya te pasaste) */
    free?: number;
    perDay: number;
    perWeek: number;
    normalPerDay: number;
    margin: number;
    fixedPending?: number;
    /** ciclo: desde el último sueldo; saldo: con el saldo total (pestaña Estadísticas) */
    base?: 'ciclo' | 'saldo';
    cycle?: { from: string; income: number; spent: number; purchases: number; left: number; days: number } | null;
  };
  cycles: {
    start: string;
    end: string | null;
    days: number;
    complete: boolean;
    ingresos: number;
    egresos: number;
    ahorro: number;
    spentShare: number;
    perDay: number;
    firstDays: number;
  }[];
  projection: {
    salary: number;
    spendPerCycle: number;
    spendWithCut: number;
    points: { label: string; date: string | null; base: number; withCut: number }[];
  };
  months: { month: string; ingresos: number; egresos: number }[];
  month: {
    month: string;
    ingresos: number;
    egresos: number;
    saldo: number;
    count: number;
    betweenAccounts?: number;
    /** préstamos y partes ajenas de lo compartido del mes, y lo que te devolvieron */
    lent?: number;
    repaid?: number;
    ants: { count: number; total: number };
    largest: Movement | null;
    daily: number[];
    categories: { name: string; total: number; count: number; share: number }[];
  } | null;
  recent: Movement[];
  today: string;
  week: { date: string; spent: number; purchases: number }[];
  rules: { name: string; pattern: string }[];
  categories: string[];
}

export interface ImportResult {
  emittedAt: string | null;
  format?: 'banco-de-chile' | 'generico' | 'banco-de-chile-pdf' | 'bancoestado-pdf';
  account?: string;
  /** true si la cuenta salió del archivo y no de lo que mandó la app */
  accountDetected?: boolean;
  period?: { from: string; to: string } | null;
  /** primera cartola de la cuenta: su saldo anterior queda como saldo inicial */
  opening?: { action: 'add' | 'update'; amount: number; date: string } | null;
  /** saldo que trae la cartola contra cómo queda la planilla al final del período */
  check?: { bank: number; sheet: number; ok: boolean } | null;
  /** tramos sin cartola en esta cuenta, con el ajuste que deja el saldo igual al banco */
  gaps?: { after: string; before: string; amount: number }[];
  /** provisorios del período que no aparecen en la cartola */
  notInStatement?: { date: string; description: string; amount: number }[];
  total: number;
  duplicates: number;
  fresh: (Omit<Movement, 'row' | 'status' | 'externalId'> & { betweenAccounts?: boolean })[];
  confirmed?: Confirmed[];
  added: number;
  paired?: number;
}

export const ACCOUNTS = ['Banco de Chile', 'BancoEstado', 'Tenpo'];

export type TagKind = 'Préstamo' | 'Compartido' | 'Devolución';

export interface Subscription {
  key: string;
  name: string;
  amount: number;
  previous: number | null;
  change: number;
  months: number;
  lastDate: string;
  nextDate: string;
  account: string;
  inFixed: boolean;
}

export interface Insights {
  today: string;
  subscriptions: Subscription[];
  monthlySubscriptions: number;
  doubleCharges: { description: string; amount: number; account: string; dates: string[] }[];
  commissions: {
    thisYear: number;
    last12Months: number;
    count12: number;
    byAccount: { account: string; last12Months: number }[];
    kinds: { name: string; total: number; count: number }[];
  };
}

export interface PersonBalance {
  person: string;
  owed: number;
  lent: number;
  repaid: number;
  items: { date: string; description: string; amount: number; kind: 'prestado' | 'compartido' | 'devuelto' }[];
}

/** Resultado de una cartola que importó el script de Gmail. */
export interface StatementRun {
  subject: string;
  date: string;
  ok: boolean;
  error?: string;
  account?: string;
  period?: { from: string; to: string } | null;
  added?: number;
  confirmed?: number;
  paired?: number;
  check?: { bank: number; sheet: number; ok: boolean } | null;
}

export interface EmailRun {
  at?: number;
  /** al rehacer una cuenta: filas borradas y traspasos que se soltaron para emparejarse de nuevo */
  rebuild?: { account: string; removed: number; reverted: number };
  paired?: number;
  ok: boolean;
  busy?: boolean;
  error?: string;
  emails?: { received: number; added: number; linked: number; existing: number; ignored: number; unrecognized: number };
  statements?: StatementRun[];
}

export interface GmailStatus {
  /** última revisión de correos (ms) */
  lastCheck: number | null;
  revisar: EmailRun | null;
  cartolas: (EmailRun & { desde?: string; kind?: 'cartolas' | 'rehacer' }) | null;
  /** importación de cartolas corriendo en segundo plano */
  job?: { kind: 'cartolas' | 'rehacer'; done: number; total: number | null; startedAt: number; step: 'rebuild' | 'import' } | null;
  /** funciones que tienen disparador: revisarCorreos y resumenDiario si está instalado */
  triggers: string[];
}

export type GmailAction = 'revisar' | 'revisar30' | 'cartolas' | 'rehacer';

export interface NewMovement {
  date: string;
  kind: Kind | 'interno';
  name: string;
  amount: number;
  account?: string;
  toAccount?: string;
}

// --- conexión guardada en el teléfono ---
const KEY_URL = 'caja.apiUrl';
const KEY_TOKEN = 'caja.apiKey';
const KEY_NAME = 'caja.name';

export interface Connection {
  url: string;
  key: string;
}

export async function loadConnection(): Promise<Connection | null> {
  const [url, key] = await Promise.all([store.get(KEY_URL), store.get(KEY_TOKEN)]);
  return url && key ? { url, key } : null;
}

export async function saveConnection(c: Connection) {
  await Promise.all([store.set(KEY_URL, c.url.trim().replace(/\/+$/, '')), store.set(KEY_TOKEN, c.key.trim())]);
}

export const clearConnection = () => Promise.all([store.set(KEY_URL, ''), store.set(KEY_TOKEN, '')]);

export const loadName = () => store.get(KEY_NAME).then((n) => n ?? '');
export const saveName = (n: string) => store.set(KEY_NAME, n.trim());

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init: RequestInit = {}, conn?: Connection): Promise<T> {
  const c = conn ?? (await loadConnection());
  if (!c) throw new ApiError('Falta conectar la planilla. Ve a Ajustes.', 0);
  let res: Response;
  try {
    res = await fetch(`${c.url}/api${path}`, {
      ...init,
      headers: { 'content-type': 'application/json', 'x-api-key': c.key, ...init.headers },
    });
  } catch {
    throw new ApiError('No hay conexión con el servidor. Revisa tu internet o la URL en Ajustes.', 0);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError((data as { error?: string }).error ?? `El servidor respondió ${res.status}.`, res.status);
  return data as T;
}

export const api = {
  dashboard: (month?: string, base: 'ciclo' | 'saldo' = 'ciclo') => {
    const qs = new URLSearchParams({ base });
    if (month) qs.set('month', month);
    return request<Dashboard>(`/dashboard?${qs}`);
  },
  movements: (month?: string) =>
    request<{ movements: Movement[]; categories: string[]; accounts?: string[] }>(`/movements${month ? `?month=${month}` : ''}`),
  pending: () => request<Pending>('/pending'),
  add: (items: NewMovement[]) => request<{ added: number; paired?: number }>('/movements', { method: 'POST', body: JSON.stringify({ items }) }),
  // la cuenta es opcional: la API la reconoce en el archivo y solo usa esta si no puede
  importPreview: (fileBase64: string, account?: string) =>
    request<ImportResult>('/import', { method: 'POST', body: JSON.stringify({ fileBase64, account }) }),
  importCommit: (fileBase64: string, account?: string) =>
    request<ImportResult>('/import', { method: 'POST', body: JSON.stringify({ fileBase64, account, commit: true }) }),
  saveFixed: (items: FixedExpense[]) => request<FixedSummary>('/fixed', { method: 'PUT', body: JSON.stringify({ items }) }),
  settings: (s: Partial<Settings>) => request<{ settings: Settings }>('/settings', { method: 'PUT', body: JSON.stringify(s) }),
  pair: () => request<{ paired: number; savings?: number }>('/pair', { method: 'POST' }),
  // el script de Gmail corre en tu cuenta de Google; la API le pasa la orden
  balance: (account: string, balance: number) =>
    request<{ account: string; date: string; bank: number; sheet: number; adjustment: number }>('/balance', {
      method: 'POST',
      body: JSON.stringify({ account, balance }),
    }),
  insights: () => request<Insights>('/insights'),
  people: () => request<{ people: PersonBalance[] }>('/people'),
  setTag: (v: { row: number; date: string; amount: number; kind: TagKind | null; person?: string; mine?: number }) =>
    request<{ row: number; id: string | null; kind: TagKind | null }>('/tags', { method: 'PUT', body: JSON.stringify(v) }),
  gmailStatus: () => request<GmailStatus>('/gmail/status'),
  gmail: (action: GmailAction, desde?: string, account?: string) =>
    request<EmailRun & { desde?: string; started?: boolean }>('/gmail', { method: 'POST', body: JSON.stringify({ action, desde, account }) }),
  test: (conn: Connection) => request<Dashboard>('/dashboard', {}, conn),
};
