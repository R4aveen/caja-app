// Sistema visual "Línea del sueldo".
// Cada ciclo de sueldo se dibuja como una línea de Metro: los días son estaciones y hoy es la estación actual.
// Las categorías usan colores de líneas; el rojo y el verde quedan reservados para "te falta" y "te sobra".
// Hay una paleta clara (cálida) y una oscura; la app sigue el modo del teléfono.

export type Scheme = 'light' | 'dark';

const light = {
  concrete: '#F0EDE9', // fondo: andén al sol de la tarde
  surface: '#FFFFFF',
  sunken: '#E6E2DD', // esqueletos y rieles vacíos
  ink: '#1D2330',
  inkSoft: '#5D6472',
  inkFaint: '#8B909B',
  rule: '#DED9D3',
  track: '#CFDDF0',
  line: '#1259B0', // azul de línea: acción principal y recorrido
  lineSoft: '#E3ECF8',
  short: '#C9372C', // te falta plata / sobre el presupuesto
  shortSoft: '#FBE7E4',
  enough: '#16875B', // te sobra / ingresos
  enoughSoft: '#E2F3EA',
  panelFrom: '#1259B0',
  panelTo: '#3F49B8',
  panelInk: '#FFFFFF',
  panelSoft: '#D2DEF4',
  panelTrack: 'rgba(255,255,255,0.28)',
  panelShort: '#FFC2B8',
  between: '#6E7FA3', // traspasos entre mis cuentas
};

const dark: typeof light = {
  concrete: '#13171E',
  surface: '#1C222C',
  sunken: '#262D39',
  ink: '#ECEFF4',
  inkSoft: '#A9B1BF',
  inkFaint: '#7C8594',
  rule: '#2B3340',
  track: '#2C3E58',
  line: '#5EA4F2',
  lineSoft: '#1D2E45',
  short: '#FF7B6C',
  shortSoft: '#3A2220',
  enough: '#46D394',
  enoughSoft: '#16322A',
  panelFrom: '#0F3E7C',
  panelTo: '#2D2E86',
  panelInk: '#FFFFFF',
  panelSoft: '#BACBE8',
  panelTrack: 'rgba(255,255,255,0.22)',
  panelShort: '#FFB0A4',
  between: '#8C9BBD',
};

const palettes = { light, dark };
let active: Scheme = 'light';

/** Lo llama el layout raíz cuando cambia el modo del teléfono (y vuelve a montar la app). */
export function setScheme(s: Scheme) {
  active = s;
}
export const currentScheme = () => active;

/** Colores del modo activo. Se leen al dibujar, así que siempre corresponden al modo actual. */
export const color = new Proxy({} as typeof light, {
  get: (_t, key: string) => palettes[active][key as keyof typeof light],
});

// Colores de categoría, en el mismo orden que la tabla de categorías de la planilla.
const lineColors = {
  light: ['#1259B0', '#C2185B', '#7A4A2B', '#E9A800', '#8C3E97', '#2F95D2', '#E2711D', '#12857A', '#8A909B'],
  dark: ['#5EA4F2', '#F0619A', '#C08A64', '#F5C443', '#C27FD0', '#5DB9EE', '#F59A52', '#3CC2B2', '#9AA2B0'],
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

export const radius = { field: 12, sheet: 20, pill: 999 } as const;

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
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? '#1D2330' : '#FFFFFF';
}
