const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

let masked = false;
/** "Ocultar montos": todo lo que se muestra con money() y compact() sale tapado. */
export const setMasked = (v: boolean) => {
  masked = v;
};
export const isMasked = () => masked;

/** 1234567 -> 1.234.567, para los campos donde se escribe (nunca se tapa). */
export const digits = (n: number) =>
  Math.round(Math.abs(n))
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');

/** $ 1.234.567 (sin depender de Intl, que no siempre trae es-CL en Android). */
export function money(n: number | null | undefined, opts: { sign?: boolean } = {}): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  if (masked) return '$ •••';
  const abs = digits(n);
  const sign = n < 0 ? '-' : opts.sign && n > 0 ? '+' : '';
  return `${sign}$ ${abs}`;
}

/** 1,4 M / 295 mil, para ejes de gráficos. */
export function compact(n: number): string {
  if (masked) return '•••';
  const a = Math.abs(n);
  if (a >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace('.', ',')} M`;
  if (a >= 1_000) return `${Math.round(n / 1_000)} mil`;
  return String(Math.round(n));
}

export const percent = (x: number) => `${(x * 100).toFixed(x < 0.1 ? 1 : 0).replace('.', ',')}%`;

const parse = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
};

export const shortDate = (iso: string) => {
  const d = parse(iso);
  return `${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}`;
};

export const longDate = (iso: string) => {
  const d = parse(iso);
  return `${DAYS[d.getDay()]} ${d.getDate()} de ${MONTHS[d.getMonth()]}`;
};

export const capitalize = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

export const monthName = (ym: string) => {
  const [y, m] = ym.split('-').map(Number);
  return `${capitalize(MONTHS[m - 1])} ${y}`;
};

/** "el traspaso a Luna Barrientos" / "Jumbo Puente Alto", para usar dentro de una oración. */
export function inSentence(description: string): string {
  if (description.startsWith('Traspaso A:')) return `el traspaso a ${description.slice(11)}`;
  if (description.startsWith('Traspaso De:')) return `el traspaso de ${description.slice(12)}`;
  return displayName(description);
}

export const monthShort = (ym: string) => MONTHS[Number(ym.split('-')[1]) - 1].slice(0, 3);

export const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const addDays = (iso: string, days: number) => {
  const d = parse(iso);
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const daysBetween = (a: string, b: string) => Math.round((parse(b).getTime() - parse(a).getTime()) / 86_400_000);

/** "28/11/2026" -> "2026-11-28" o null si no es una fecha válida. */
export function parseChileanDate(text: string): string | null {
  const m = text.trim().match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (!m) return null;
  const iso = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  const d = parse(iso);
  return d.getDate() === +m[1] && d.getMonth() + 1 === +m[2] ? iso : null;
}

/** Saca los prefijos del banco para mostrar la descripción más limpia. */
export function displayName(description: string): string {
  return description
    .replace(/^Pago:de Sueldos.*/i, 'Sueldo')
    .replace(/^Pago:/, '')
    .replace(/^Traspaso A:/, 'A ')
    .replace(/^Traspaso De:/, 'De ')
    .replace(/^./, (c) => c.toUpperCase());
}

// Debe coincidir con api/src/format.ts (buildDescription) para que la vista previa sea fiel.
export type Kind = 'pago' | 'traspaso_a' | 'traspaso_de' | 'sueldo' | 'otro_ingreso' | 'otro_egreso';

const capitalizeWords = (text: string) =>
  text
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');

function normalize(raw: string) {
  const text = capitalizeWords(raw);
  const idx = text.indexOf(':');
  if (idx === -1) return text;
  const prefix = text.slice(0, idx);
  const rest = text.slice(idx + 1);
  return prefix === 'Pago'
    ? `${prefix}:${rest.charAt(0).toLowerCase()}${rest.slice(1)}`
    : `${prefix}:${rest.charAt(0).toUpperCase()}${rest.slice(1)}`;
}

export function previewDescription(kind: Kind, name: string): string {
  const clean = name.trim();
  switch (kind) {
    case 'pago':
      return normalize(`Pago:${clean}`);
    case 'traspaso_a':
      return normalize(`Traspaso A:${clean}`);
    case 'traspaso_de':
      return normalize(`Traspaso De:${clean}`);
    case 'sueldo':
      return clean ? normalize(`Pago:de Sueldos ${clean}`) : 'Pago:de Sueldos';
    default:
      return capitalizeWords(clean);
  }
}

export function categorize(description: string, isIncome: boolean, rules: { name: string; pattern: string }[]) {
  if (isIncome) return 'Ingresos';
  const lower = description.toLowerCase();
  for (const r of rules) {
    try {
      if (new RegExp(r.pattern).test(lower)) return r.name;
    } catch {}
  }
  return 'Otros pagos';
}

/** Datos para volver a anotar un movimiento, a partir de su descripción del banco. */
export function repeatParams(m: { description: string; ingreso: number | null; egreso: number | null; account: string }) {
  const income = !!m.ingreso && !m.egreso;
  const d = m.description;
  const known: [string, Kind][] = [
    ['Pago:', 'pago'],
    ['Traspaso A:', 'traspaso_a'],
    ['Traspaso De:', 'traspaso_de'],
  ];
  const match = known.find(([prefix]) => d.startsWith(prefix));
  // El sueldo también empieza con "Pago:", así que se revisa antes que los prefijos.
  const salary = income && d.includes('Sueldos');
  const kind: Kind = salary ? 'sueldo' : (match?.[1] ?? (income ? 'otro_ingreso' : 'otro_egreso'));
  return {
    direction: income ? 'ingreso' : 'egreso',
    kind,
    name: kind === 'sueldo' ? '' : match ? d.slice(match[0].length) : d,
    amount: String(Math.round(Math.abs(m.ingreso || m.egreso || 0))),
    account: m.account,
  };
}

type Origin = { status?: 'provisional' | 'confirmed'; externalId?: string | null };

export const isProvisional = (m: Origin) => m.status === 'provisional';

/** De dónde salió, hasta donde lo permiten los datos de la API. */
export function originOf(m: Origin) {
  const id = m.externalId ?? '';
  // ids: gm:/TEF/BE (aviso por correo), be: (línea de cartola), apertura: (saldo inicial),
  // ajuste: (cuadrar con el banco), tag: (marcado como préstamo o compartido, sin otro id)
  if (id.startsWith('ajuste:')) return 'Ajuste para cuadrar con el banco';
  if (id.startsWith('tramo:')) return 'Ajuste por una cartola que falta';
  if (id.startsWith('apertura:')) return 'Saldo inicial de la primera cartola';
  if (id.startsWith('be:')) return 'De la cartola';
  if (id && !id.startsWith('tag:')) return 'Con aviso por correo del banco';
  return isProvisional(m) ? 'Anotado a mano o por Telegram' : 'De la cartola';
}

/**
 * Lo de hoy, con la misma cuenta que usa el bot de Telegram (api/src/automation.ts, dayStatus):
 * solo compras, y se suman de vuelta al disponible para que el diario no se achique con cada una.
 */
export function dayStatus(d: {
  today: string;
  budget: { available: number; free?: number; daysLeft: number };
  week: { date: string; purchases: number }[];
}) {
  const last = d.week?.at(-1);
  const spent = last && last.date === d.today ? last.purchases : 0;
  const allowance = Math.max(0, Math.round(((d.budget.free ?? d.budget.available) + spent) / Math.max(1, d.budget.daysLeft)));
  return { spent, allowance, left: allowance - spent };
}

/** Un movimiento de la misma cuenta y monto a 3 días o menos: puede ser el que se va a anotar. */
export function findSimilar<T extends { date: string; account: string; ingreso: number | null; egreso: number | null; internal: number | null }>(
  movements: T[],
  target: { date: string; account: string; signed: number },
) {
  return movements.find(
    (m) =>
      m.account === target.account &&
      (m.ingreso ?? 0) - (m.egreso ?? 0) + (m.internal ?? 0) === target.signed &&
      Math.abs(daysBetween(m.date, target.date)) <= 3,
  );
}
