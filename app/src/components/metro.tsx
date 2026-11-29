import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { Easing, ReduceMotion, useAnimatedProps, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import Svg, { Circle, G, Line, Rect, Text as SvgText } from 'react-native-svg';
import { capitalize, isMasked, money, monthName, shortDate } from '@/lib/format';
import { getPrefs } from '@/lib/prefs';
import { badgeLabel, border, categoryColor, color, font, radius, readableOn, space } from '@/lib/theme';
import { T } from './ui';

const ALine = Animated.createAnimatedComponent(Line);
const AG = Animated.createAnimatedComponent(G);
const ARect = Animated.createAnimatedComponent(Rect);

/** Insignia cuadrada de color con la letra de la categoría, como la placa de una línea de Metro. */
export function Bullet({ category, order, s = 30 }: { category: string; order: string[]; s?: number }) {
  const label = badgeLabel(category);
  const c = categoryColor(category, order);
  return (
    <View
      style={{ width: s, height: s, borderRadius: Math.max(3, s * 0.18), backgroundColor: c, borderWidth: 1.5, borderColor: color.edge, alignItems: 'center', justifyContent: 'center' }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants">
      <T style={{ fontFamily: font.display, fontSize: label.length > 1 ? s * 0.42 : s * 0.55, lineHeight: s * 0.62, color: readableOn(c) }}>{label}</T>
    </View>
  );
}

/** Barra que crece desde la base al aparecer (aparece directa con "reducir movimiento"). */
export function GrowBar({ x, base, width, height, fill, delay = 0, rx = 3, opacity = 1 }: { x: number; base: number; width: number; height: number; fill: string; delay?: number; rx?: number; opacity?: number }) {
  const p = useSharedValue(0);
  useEffect(() => {
    p.value = withTiming(1, { duration: 600, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System });
  }, [p, height, delay]);
  const props = useAnimatedProps(() => ({ y: base - height * p.value, height: Math.max(0, height * p.value) }));
  return <ARect x={x} width={width} rx={rx} fill={fill} stroke={color.edge} strokeWidth={1.5} opacity={opacity} animatedProps={props} />;
}

/** Cabecera de Hoy: bloque aqua (o terracota si te pasaste) con cuadrados de colores, como un letrero de estación. */
export function PanelBackground({ children, style, alert }: { children: ReactNode; style?: StyleProp<ViewStyle>; alert?: boolean }) {
  const [size, setSize] = useState({ w: 360, h: 400 });
  const bg = alert ? color.panelAlert : color.panelFrom;
  return (
    <View
      style={[{ overflow: 'hidden', backgroundColor: bg, borderBottomWidth: border, borderColor: color.edge }, style]}
      onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
      <Svg width={size.w} height={size.h} style={{ position: 'absolute', top: 0, left: 0 }}>
        <Rect x={size.w - 92} y={-26} width={84} height={84} rx={6} fill={color.violet} stroke={color.edge} strokeWidth={2} opacity={0.9} transform={`rotate(14 ${size.w - 50} 16)`} />
        <Rect x={size.w - 150} y={34} width={40} height={40} rx={5} fill={color.surface} stroke={color.edge} strokeWidth={2} transform={`rotate(-10 ${size.w - 130} 54)`} />
        <Circle cx={size.w - 36} cy={96} r={9} fill={color.panelInk} opacity={0.85} />
        <Rect x={-18} y={size.h - 60} width={58} height={58} rx={6} fill={color.line} stroke={color.edge} strokeWidth={2} opacity={0.35} transform={`rotate(12 11 ${size.h - 31})`} />
      </Svg>
      {children}
    </View>
  );
}

/** Mes anterior / siguiente con flechas, en vez de una fila de botones que se corta. */
export function MonthSwitcher({ months, value, onChange }: { months: string[]; value?: string; onChange: (m: string) => void }) {
  const i = value ? months.indexOf(value) : months.length - 1;
  const prev = i > 0 ? months[i - 1] : null;
  const next = i >= 0 && i < months.length - 1 ? months[i + 1] : null;
  const arrow = (target: string | null, glyph: string, label: string) => (
    <Pressable
      onPress={() => target && onChange(target)}
      disabled={!target}
      hitSlop={12}
      accessibilityRole="button"
      accessibilityLabel={target ? `${label}: ${monthName(target)}` : label}
      accessibilityState={{ disabled: !target }}
      style={({ pressed }) => ({
        width: 44,
        height: 44,
        borderRadius: radius.field,
        borderWidth: border,
        borderColor: color.edge,
        backgroundColor: pressed ? color.lineSoft : color.surface,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: target ? 1 : 0.35,
        transform: [{ scale: pressed ? 0.94 : 1 }],
      })}>
      <T style={{ fontFamily: font.display, fontSize: 24, lineHeight: 26, color: color.line }}>{glyph}</T>
    </Pressable>
  );
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
      {arrow(prev, '‹', 'Mes anterior')}
      <T v="section" style={{ flex: 1, textAlign: 'center', fontSize: 22 }} accessibilityRole="header">
        {value ? capitalize(monthName(value)) : '—'}
      </T>
      {arrow(next, '›', 'Mes siguiente')}
    </View>
  );
}

/** Bloques que laten mientras carga, con la forma del contenido que viene. */
export function Skeleton({ w = '100%', h = 16, r = 6, onPanel }: { w?: number | `${number}%`; h?: number; r?: number; onPanel?: boolean }) {
  const system = useReducedMotion();
  const reduce = system || !getPrefs().motion;
  const o = useSharedValue(1);
  useEffect(() => {
    if (!reduce) o.value = withRepeat(withSequence(withTiming(0.45, { duration: 700 }), withTiming(1, { duration: 700 })), -1);
  }, [o, reduce]);
  const anim = useAnimatedStyle(() => ({ opacity: o.value }));
  return <Animated.View style={[{ width: w, height: h, borderRadius: r, backgroundColor: onPanel ? color.panelTrack : color.sunken }, anim]} />;
}

function useWidth(initial = 320) {
  const [w, setW] = useState(initial);
  return [w, (e: LayoutChangeEvent) => setW(Math.max(200, e.nativeEvent.layout.width))] as const;
}

/** Un vagón de Metro cuadradito, del tamaño justo para ir sobre la línea. */
function Train() {
  return (
    <G>
      <Rect x={-17} y={-12} width={34} height={22} rx={4} fill={color.violet} stroke={color.edge} strokeWidth={2.5} />
      <Rect x={-12} y={-7} width={8} height={7} rx={1.5} fill={color.surface} />
      <Rect x={-2} y={-7} width={8} height={7} rx={1.5} fill={color.surface} />
      <Rect x={8} y={-7} width={5} height={7} rx={1.5} fill={color.surface} />
      <Rect x={-12} y={10} width={7} height={4} rx={1} fill={color.edge} />
      <Rect x={5} y={10} width={7} height={4} rx={1} fill={color.edge} />
    </G>
  );
}

/**
 * Línea del sueldo sobre el panel. Al abrir, el tren avanza desde el último sueldo hasta hoy
 * (si el teléfono tiene "reducir movimiento" activado, aparece directo en su lugar).
 */
export function SalaryLinePanel({ start, today, end }: { start: string; today: string; end: string }) {
  const [w, onLayout] = useWidth();
  const total = Math.max(1, (Date.parse(end) - Date.parse(start)) / 86_400_000);
  const done = Math.min(total, Math.max(0, (Date.parse(today) - Date.parse(start)) / 86_400_000));
  const pad = 20;
  const x = (d: number) => pad + ((w - pad * 2) * d) / total;
  const y = 26;
  const progress = useSharedValue(0);

  useEffect(() => {
    progress.value = withTiming(done / total, { duration: 1100, easing: Easing.out(Easing.cubic) });
  }, [done, total, progress]);

  const lineProps = useAnimatedProps(() => ({ x2: pad + (w - pad * 2) * progress.value }));
  const trainProps = useAnimatedProps(() => ({ transform: [{ translateX: pad + (w - pad * 2) * progress.value }, { translateY: y - 2 }] }));
  const weeks = Array.from({ length: Math.floor(total / 7) }, (_, i) => (i + 1) * 7).filter((d) => d < total - 2);
  const left = Math.round(total - done);

  return (
    <View onLayout={onLayout} style={{ gap: 6 }} accessible accessibilityLabel={`Ciclo de sueldo del ${shortDate(start)} al ${shortDate(end)}. Faltan ${left} días.`}>
      <Svg width={w} height={44}>
        <Line x1={x(0)} y1={y} x2={x(total)} y2={y} stroke={color.panelTrack} strokeWidth={8} strokeLinecap="square" />
        <ALine x1={x(0)} y1={y} y2={y} stroke={color.panelInk} strokeWidth={8} strokeLinecap="square" animatedProps={lineProps} />
        {weeks.map((d) => (
          <Rect key={d} x={x(d) - 3.5} y={y - 3.5} width={7} height={7} rx={1} fill={d <= done ? color.panelFrom : color.panelInk} />
        ))}
        <Rect x={x(0) - 8} y={y - 8} width={16} height={16} rx={3} fill={color.panelFrom} stroke={color.panelInk} strokeWidth={4} />
        <Rect x={x(total) - 8} y={y - 8} width={16} height={16} rx={3} fill={color.surface} stroke={color.edge} strokeWidth={3} />
        <AG animatedProps={trainProps}>
          <Train />
        </AG>
      </Svg>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <T v="small" style={{ color: color.panelSoft }}>Sueldo {shortDate(start)}</T>
        <T v="small" style={{ color: color.panelInk, fontFamily: font.bodyBold }}>
          {left === 1 ? 'Falta 1 día' : `Faltan ${left} días`}
        </T>
        <T v="small" style={{ color: color.panelSoft }}>Sueldo {shortDate(end)}</T>
      </View>
    </View>
  );
}

const WEEKDAY = ['D', 'L', 'M', 'M', 'J', 'V', 'S'];

/** Los últimos 7 días contra tu máximo diario: cada columna es un día, el último es hoy. */
export function WeekBars({ week, limit }: { week: { date: string; purchases: number; spent: number }[]; limit: number }) {
  const [w, onLayout] = useWidth();
  const h = 110;
  const max = Math.max(limit * 1.3, ...week.map((d) => d.purchases), 1);
  const slot = w / week.length;
  const bw = Math.min(30, slot * 0.56);
  const ly = h - (limit / max) * h;
  return (
    <View onLayout={onLayout} style={{ gap: space.sm }}>
      <Svg width={w} height={h + 58}>
        <G transform="translate(0, 18)">
          <Line x1={0} x2={w} y1={ly} y2={ly} stroke={color.edge} strokeWidth={1.5} strokeDasharray="4 4" />
          {week.map((d, i) => {
            const bh = d.purchases ? Math.max(4, (d.purchases / max) * h) : 2;
            const cx = slot * i + slot / 2;
            const isToday = i === week.length - 1;
            const over = d.purchases > limit;
            const wd = new Date(`${d.date}T12:00:00`).getDay();
            return (
              <G key={d.date}>
                <SvgText x={cx} y={h - bh - 6} fontSize={11} fontFamily={font.bodyBold} fill={over ? color.short : color.inkSoft} textAnchor="middle">
                  {d.purchases && !isMasked() ? Math.round(d.purchases / 1000) + 'k' : ''}
                </SvgText>
                <GrowBar x={cx - bw / 2} base={h} width={bw} height={bh} rx={3} delay={i} fill={over ? color.short : isToday ? color.line : color.violet} opacity={isToday || over ? 1 : 0.8} />
                <SvgText x={cx} y={h + 18} fontSize={13} fontFamily={isToday ? font.bodyBold : font.body} fill={isToday ? color.ink : color.inkSoft} textAnchor="middle">
                  {isToday ? 'Hoy' : WEEKDAY[wd]}
                </SvgText>
                <SvgText x={cx} y={h + 34} fontSize={11} fontFamily={font.body} fill={color.inkFaint} textAnchor="middle">
                  {new Date(`${d.date}T12:00:00`).getDate()}
                </SvgText>
              </G>
            );
          })}
        </G>
      </Svg>
      <T v="small">Compras de cada día, sin traspasos. Línea punteada: tu máximo de {money(limit)}.</T>
    </View>
  );
}
