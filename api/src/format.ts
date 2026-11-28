// Reglas de formato que usa la pestaña Caja.
// Las descripciones siguen el estilo de la cartola del Banco de Chile, normalizado:
//   "Pago:merpago*pedroramo"      (después de "Pago:" va en minúscula)
//   "Traspaso A:Luna Barrientos"  (después de "Traspaso A:" / "Traspaso De:" va con mayúscula)

export type Kind = 'pago' | 'traspaso_a' | 'traspaso_de' | 'sueldo' | 'otro_ingreso' | 'otro_egreso';

export const KIND_DIRECTION: Record<Kind, 'ingreso' | 'egreso'> = {
  pago: 'egreso',
  traspaso_a: 'egreso',
  otro_egreso: 'egreso',
  traspaso_de: 'ingreso',
  sueldo: 'ingreso',
  otro_ingreso: 'ingreso',
};

const capitalizeWords = (text: string) =>
  text
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');

/** Normaliza una descripción cruda (por ejemplo "PAGO:MERPAGO*PEDRORAMO" de la cartola). */
export function normalizeDescription(raw: string): string {
  const text = capitalizeWords(raw);
  const idx = text.indexOf(':');
  if (idx === -1) return text;
  const prefix = text.slice(0, idx);
  const rest = text.slice(idx + 1);
  if (prefix === 'Pago') return `${prefix}:${rest.charAt(0).toLowerCase()}${rest.slice(1)}`;
  return `${prefix}:${rest.charAt(0).toUpperCase()}${rest.slice(1)}`;
}

/** Arma la descripción a partir de lo que el usuario escribe en la app. */
export function buildDescription(kind: Kind, name: string): string {
  const clean = name.trim();
  switch (kind) {
    case 'pago':
      return normalizeDescription(`Pago:${clean}`);
    case 'traspaso_a':
      return normalizeDescription(`Traspaso A:${clean}`);
    case 'traspaso_de':
      return normalizeDescription(`Traspaso De:${clean}`);
    case 'sueldo':
      return clean ? normalizeDescription(`Pago:de Sueldos ${clean}`) : 'Pago:de Sueldos';
    default:
      return capitalizeWords(clean);
  }
}

// Fechas: Google Sheets guarda las fechas como número de serie (días desde 30/12/1899).
const EPOCH = Date.UTC(1899, 11, 30);
const DAY = 86_400_000;

export const isoToSerial = (iso: string): number => {
  const [y, m, d] = iso.split('-').map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - EPOCH) / DAY);
};

export const serialToIso = (serial: number): string =>
  new Date(EPOCH + Math.round(serial) * DAY).toISOString().slice(0, 10);

export const isIsoDate = (s: unknown): s is string =>
  typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

export interface Rule {
  name: string;
  pattern: string;
}

/** Devuelve la categoría de un egreso según las reglas de la pestaña Estadísticas (primera que calza). */
export function categorize(description: string, isIncome: boolean, rules: Rule[]): string {
  if (isIncome) return 'Ingresos';
  const lower = description.toLowerCase();
  for (const rule of rules) {
    if (!rule.pattern) continue;
    try {
      if (new RegExp(rule.pattern).test(lower)) return rule.name;
    } catch {
      // regla mal escrita en la planilla: se ignora
    }
  }
  return 'Otros pagos';
}
