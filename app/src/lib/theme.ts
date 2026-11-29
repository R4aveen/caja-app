// Sistema visual "Papel y sello".
// Hojas de papel crema (claro) o zinc (oscuro), esquinas cuadradas, bordes de tinta y sombras duras como sellos.
// Acento aqua apagado, violeta apagado para lo que va "entre cuentas". El rojo y el verde quedan reservados
// para "te falta" y "te sobra". El modo y el acento se eligen en Ajustes (por defecto, el modo del teléfono).

export type Scheme = 'light' | 'dark';

const light = {
  concrete: '#F6EFDF', // fondo: papel crema
  surface: '#FFFBF1',
  knob: '#FFFBF1', // perilla de los interruptores
  sunken: '#EBE2CC', // esqueletos y rieles vacíos
  ink: '#2A2622',
  inkSoft: '#6A6253',
  inkFaint: '#8E8573',
  rule: '#DDD3BB',
  edge: '#2A2622', // borde de tinta de cada pieza
  shadow: '#2A2622', // sombra dura (sello)
  track: '#CFE5DF',
  line: '#2A8178', // aqua apagado: acción principal y recorrido
  lineSoft: '#DCEDE8',
  short: '#B5483C', // te falta plata / sobre el presupuesto
  shortSoft: '#F4DAD3',
  enough: '#5C8A3E', // te sobra / ingresos
  enoughSoft: '#E4EBD2',
  violet: '#7E6DB3', // violeta apagado: traspasos y detalles
  violetSoft: '#E6E1F2',
  panelFrom: '#9ED5CA',
  panelTo: '#9ED5CA',
  panelAlert: '#EBB9AC',
  panelInk: '#1E2B28',
  panelSoft: '#35544F',
  panelTrack: 'rgba(30,43,40,0.16)',
  panelShort: '#8E2F24',
  between: '#7E6DB3', // traspasos entre mis cuentas
};

const dark: typeof light = {
  concrete: '#1B1B1E',
  surface: '#27272A', // zinc 800
  knob: '#F4F1E8',
  sunken: '#3A3A40',
  ink: '#F4F1E8',
  inkSoft: '#B4B0A4',
  inkFaint: '#85827A',
  rule: '#3F3F46',
  edge: '#6E6E78',
  shadow: '#0B0B0D',
  track: '#2E4A46',
  line: '#6CC4B8',
  lineSoft: '#25403C',
  short: '#E5806F',
  shortSoft: '#3F2824',
  enough: '#9CC47A',
  enoughSoft: '#2C3624',
  violet: '#AC9EDD',
  violetSoft: '#35304A',
  panelFrom: '#2F6B64',
  panelTo: '#2F6B64',
  panelAlert: '#6B3B37',
  panelInk: '#F4F1E8',
  panelSoft: '#BFDDD7',
  panelTrack: 'rgba(244,241,232,0.2)',
  panelShort: '#FFB4A6',
  between: '#AC9EDD',
};

// Acento violeta: reemplaza al aqua en acciones y panel, y el aqua pasa a ser el detalle.
const violetAccent: Record<Scheme, Partial<typeof light>> = {
  light: { line: '#6B579F', lineSoft: '#E6E1F2', track: '#DAD3EC', violet: '#2A8178', violetSoft: '#DCEDE8', panelFrom: '#C6BBE6', panelTo: '#C6BBE6', panelInk: '#231F2E', panelSoft: '#463C63', panelTrack: 'rgba(35,31,46,0.16)' },
  dark: { line: '#AC9EDD', lineSoft: '#35304A', track: '#3F3858', violet: '#6CC4B8', violetSoft: '#25403C', panelFrom: '#4F4377', panelTo: '#4F4377', panelSoft: '#D6CFEE' },
};

const palettes = { light, dark };
let active: Scheme = 'light';
let current = light;

/** Lo llama el layout raíz cuando cambia el modo del teléfono (y vuelve a montar la app). */
export function setAppearance(s: Scheme, accent: 'aqua' | 'violeta') {
  active = s;
  current = accent === 'violeta' ? { ...palettes[s], ...violetAccent[s] } : palettes[s];
}
export const currentScheme = () => active;

/** Colores del modo activo. Se leen al dibujar, así que siempre corresponden al modo actual. */
export const color = new Proxy({} as typeof light, {
  get: (_t, key: string) => current[key as keyof typeof light],
});

// Colores de categoría, en el mismo orden que la tabla de categorías de la planilla.
const lineColors = {
  light: ['#2A8178', '#B5557A', '#8A6540', '#D1A038', '#7E6DB3', '#4C8FB0', '#D4783C', '#5C8A3E', '#8D8678'],
  dark: ['#6CC4B8', '#E58AAE', '#C79A70', '#E8BF56', '#AC9EDD', '#79B7D6', '#EBA064', '#9CC47A', '#A19B8C'],
};

export const font = {
  display: 'BarlowCondensed_700Bold',
  displaySemi: 'BarlowCondensed_600SemiBold',
  body: 'Barlow_400Regular',
  bodyMedium: 'Barlow_500Medium',
  bodyBold: 'Barlow_600SemiBold',
} as const;

// Escala tipográfica (relación ~1.25), en puntos.
export const size = { xs: 12, sm: 14, md: 16, lg: 20, xl: 25, xxl: 32, hero: 76 } as const;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 36 } as const;

// Todo cuadrado: esquinas de 4 a 8 puntos.
export const radius = { field: 6, sheet: 8, pill: 6 } as const;

/** Sombra dura de "sello": cuánto se corre hacia abajo y a la derecha. */
export const stamp = 4;
export const border = 2;

export const INTERNAL = 'Entre mis cuentas';

export function categoryColor(name: string, order: string[]): string {
  if (name === 'Ingresos') return color.enough;
  if (name === INTERNAL) return color.between;
  const list = lineColors[active];
  const i = order.indexOf(name);
  return list[i >= 0 ? i % list.length : list.length - 1];
}

/** Color con transparencia, para fondos suaves de cada categoría. */
export function tint(hex: string, alpha: number) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.replace(/./g, (c) => c + c) : h, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/** Letra de la "insignia" de cada categoría, como el número en el círculo de una línea de Metro. */
export function badgeLabel(name: string): string {
  const n = name.toLowerCase();
  if (name === 'Ingresos') return '+';
  if (name === INTERNAL) return '⇄';
  if (n.startsWith('otros traspasos')) return 'OT';
  if (n.startsWith('otros pagos')) return 'O';
  if (n.startsWith('traspasos a ')) return name.slice(12, 13).toUpperCase();
  if (n.startsWith('mercado pago')) return 'MP';
  if (n.startsWith('comision')) return '$';
  return name.slice(0, 1).toUpperCase();
}

/** Saludo según la hora. */
export function greeting(date = new Date()) {
  const h = date.getHours();
  if (h < 6) return 'Buenas noches';
  if (h < 13) return 'Buenos días';
  if (h < 20) return 'Buenas tardes';
  return 'Buenas noches';
}

/** Texto oscuro o blanco según el fondo, para que siempre se lea. */
export function readableOn(hex: string) {
  if (!hex.startsWith('#')) return '#FFFFFF';
  const n = parseInt(hex.replace('#', ''), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? '#1E1B18' : '#FFFFFF';
}
