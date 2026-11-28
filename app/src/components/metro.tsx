import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { Easing, useAnimatedProps, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Circle, Defs, G, Line, LinearGradient, Rect, Stop, Text as SvgText } from 'react-native-svg';
import { capitalize, money, monthName, shortDate } from '@/lib/format';
import { badgeLabel, categoryColor, color, font, readableOn, space } from '@/lib/theme';
import { T } from './ui';

const ALine = Animated.createAnimatedComponent(Line);
const AG = Animated.createAnimatedComponent(G);

/** Círculo de color con la letra de la categoría, como el número de una línea de Metro. */
export function Bullet({ category, order, s = 30 }: { category: string; order: string[]; s?: number }) {
  const label = badgeLabel(category);
  const c = categoryColor(category, order);
  return (
    <View
      style={{ width: s, height: s, borderRadius: s / 2, backgroundColor: c, alignItems: 'center', justifyContent: 'center' }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants">
      <T style={{ fontFamily: font.display, fontSize: label.length > 1 ? s * 0.42 : s * 0.55, lineHeight: s * 0.62, color: readableOn(c) }}>{label}</T>
    </View>
  );
}

/** Fondo del panel de Hoy: degradado azul con dos círculos grandes de fondo, como un letrero de estación. */
export function PanelBackground({ children, style, alert }: { children: ReactNode; style?: StyleProp<ViewStyle>; alert?: boolean }) {
  const [size, setSize] = useState({ w: 360, h: 400 });
  return (
    <View style={[{ overflow: 'hidden' }, style]} onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
      <Svg width={size.w} height={size.h} style={{ position: 'absolute', top: 0, left: 0 }}>
        <Defs>
          <LinearGradient id="panel" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={color.panelFrom} />
            <Stop offset="1" stopColor={alert ? '#7A2E6B' : color.panelTo} />
          </LinearGradient>
        </Defs>
        <Rect width={size.w} height={size.h} fill="url(#panel)" />
        <Circle cx={size.w - 30} cy={40} r={130} fill="#FFFFFF" opacity={0.06} />
        <Circle cx={size.w - 30} cy={40} r={70} fill="#FFFFFF" opacity={0.06} />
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
        borderRadius: 22,
        backgroundColor: color.surface,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: target ? (pressed ? 0.6 : 1) : 0.35,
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

/** Bloques grises mientras carga, con la forma del contenido que viene. */
export function Skeleton({ w = '100%', h = 16, r = 8, onPanel }: { w?: number | `${number}%`; h?: number; r?: number; onPanel?: boolean }) {
  return <View style={{ width: w, height: h, borderRadius: r, backgroundColor: onPanel ? 'rgba(255,255,255,0.18)' : color.sunken }} />;
}

function useWidth(initial = 320) {
  const [w, setW] = useState(initial);
  return [w, (e: LayoutChangeEvent) => setW(Math.max(200, e.nativeEvent.layout.width))] as const;
}

/** Un vagón de Metro visto de lado, del tamaño justo para ir sobre la línea. */
function Train() {
  return (
    <G>
      <Rect x={-17} y={-11} width={34} height={20} rx={7} fill="#FFFFFF" stroke="#1D2330" strokeWidth={2.5} />
      <Rect x={-12} y={-6} width={8} height={7} rx={2} fill="#1D2330" />
      <Rect x={-2} y={-6} width={8} height={7} rx={2} fill="#1D2330" />
      <Rect x={8} y={-6} width={5} height={7} rx={2} fill="#1D2330" />
      <Circle cx={-9} cy={11} r={3} fill="#1D2330" />
      <Circle cx={9} cy={11} r={3} fill="#1D2330" />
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
        <Line x1={x(0)} y1={y} x2={x(total)} y2={y} stroke={color.panelTrack} strokeWidth={8} strokeLinecap="round" />
        <ALine x1={x(0)} y1={y} y2={y} stroke="#fff" strokeWidth={8} strokeLinecap="round" animatedProps={lineProps} />
        {weeks.map((d) => (
          <Circle key={d} cx={x(d)} cy={y} r={3.5} fill={d <= done ? color.panelFrom : '#fff'} />
        ))}
        <Circle cx={x(0)} cy={y} r={8} fill={color.panelFrom} stroke="#fff" strokeWidth={4} />
        <Circle cx={x(total)} cy={y} r={8} fill={color.panelTo} stroke={color.panelSoft} strokeWidth={4} />
        <AG animatedProps={trainProps}>
          <Train />
        </AG>
      </Svg>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <T v="small" style={{ color: color.panelSoft }}>Sueldo {shortDate(start)}</T>
        <T v="small" style={{ color: '#fff', fontFamily: font.bodyBold }}>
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
          <Line x1={0} x2={w} y1={ly} y2={ly} stroke={color.line} strokeWidth={1.5} strokeDasharray="4 4" />
          {week.map((d, i) => {
            const bh = d.purchases ? Math.max(4, (d.purchases / max) * h) : 2;
            const cx = slot * i + slot / 2;
            const isToday = i === week.length - 1;
            const over = d.purchases > limit;
            const wd = new Date(`${d.date}T12:00:00`).getDay();
            return (
              <G key={d.date}>
                <SvgText x={cx} y={h - bh - 6} fontSize={11} fontFamily={font.bodyMedium} fill={over ? color.short : color.inkSoft} textAnchor="middle">
                  {d.purchases ? Math.round(d.purchases / 1000) + 'k' : ''}
                </SvgText>
                <Rect x={cx - bw / 2} y={h - bh} width={bw} height={bh} rx={Math.min(8, bw / 2)} fill={over ? color.short : isToday ? color.line : color.ink} opacity={isToday || over ? 1 : 0.78} />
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
