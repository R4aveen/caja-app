// Sistema visual "Línea del sueldo".
// Cada ciclo de sueldo se dibuja como una línea de Metro: los días son estaciones y hoy es la estación actual.
// Las categorías usan colores de líneas; el rojo y el verde quedan reservados para "te falta" y "te sobra".

export const color = {
  concrete: '#ECEEF1', // fondo: hormigón del andén
  surface: '#FFFFFF', // superficies de formulario y listas
  ink: '#16212E', // texto principal
  inkSoft: '#5B6573', // texto secundario
  inkFaint: '#8A94A3', // ayudas y ejes
  rule: '#D5D9DF', // separadores
  track: '#C9D6E6', // tramo de la línea que falta recorrer
  line: '#0E5AA7', // azul de línea: acción principal y recorrido
  short: '#C8281C', // te falta plata / sobre el presupuesto
  enough: '#00875A', // te sobra / ingresos
  panel: '#0E5AA7', // panel de letrero de la pantalla Hoy
  panelInk: '#FFFFFF',
  panelSoft: '#C9DBF0', // texto secundario sobre el panel
  panelTrack: '#3D7BC0', // tramo pendiente de la línea sobre el panel
  panelShort: '#FFB4A8', // alerta legible sobre azul
} as const;

// Colores de categoría, en el mismo orden que la tabla de categorías de la planilla.
export const lineColors = ['#0E5AA7', '#C2185B', '#7A4A2B', '#F2B705', '#8C3E97', '#3FA0D8', '#E47A1F', '#12857A', '#8A94A3'];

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

export const radius = { field: 10, sheet: 16, pill: 999 } as const;

export function categoryColor(name: string, order: string[]): string {
  if (name === 'Ingresos') return color.enough;
  const i = order.indexOf(name);
  return lineColors[i >= 0 ? i % lineColors.length : lineColors.length - 1];
}

/** Letra de la "insignia" de cada categoría, como el número en el círculo de una línea de Metro. */
export function badgeLabel(name: string): string {
  const n = name.toLowerCase();
  if (name === 'Ingresos') return '+';
  if (n.startsWith('otros traspasos')) return 'OT';
  if (n.startsWith('otros pagos')) return 'O';
  if (n.startsWith('traspasos a ')) return name.slice(12, 13).toUpperCase();
  if (n.startsWith('mercado pago')) return 'MP';
  if (n.startsWith('comision')) return '$';
  return name.slice(0, 1).toUpperCase();
}
