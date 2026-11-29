import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { Easing, useAnimatedProps, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import Svg, { Circle, Line } from 'react-native-svg';
import { capitalize, monthName, shortDate } from '@/lib/format';
import { getPrefs } from '@/lib/prefs';
import { border, categoryColor, color, font, radius, space, tint } from '@/lib/theme';
import { categoryIcon, Icon } from './icons';
import { T } from './ui';

const ALine = Animated.createAnimatedComponent(Line);
const ACircle = Animated.createAnimatedComponent(Circle);

/** Icono de la categoría sobre un fondo de su mismo color, muy suave. */
export function Bullet({ category, order, s = 36 }: { category: string; order: string[]; s?: number }) {
  const c = categoryColor(category, order);
  return (
    <View style={{ width: s, height: s, borderRadius: radius.field, backgroundColor: tint(c, 0.16), alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={categoryIcon(category)} size={s * 0.58} tint={c} />
    </View>
  );
}

/** Cabecera de Hoy: un fondo liso que cambia a terracota si te pasaste. */
export function PanelBackground({ children, style, alert }: { children: ReactNode; style?: StyleProp<ViewStyle>; alert?: boolean }) {
  return <View style={[{ backgroundColor: alert ? color.panelAlert : color.panelFrom, borderBottomWidth: border, borderColor: color.edge }, style]}>{children}</View>;
}

/** Mes anterior / siguiente con flechas, en vez de una fila de botones que se corta. */
export function MonthSwitcher({ months, value, onChange }: { months: string[]; value?: string; onChange: (m: string) => void }) {
  const i = value ? months.indexOf(value) : months.length - 1;
  const prev = i > 0 ? months[i - 1] : null;
  const next = i >= 0 && i < months.length - 1 ? months[i + 1] : null;
  const arrow = (target: string | null, glyph: 'left' | 'right', label: string) => (
    <Pressable
      onPress={() => target && onChange(target)}
      disabled={!target}
      hitSlop={12}
      accessibilityRole="button"
      accessibilityLabel={target ? `${label}: ${monthName(target)}` : label}
      accessibilityState={{ disabled: !target }}
      style={({ pressed }) => ({
        width: 40,
        height: 40,
        borderRadius: radius.field,
        borderWidth: border,
        borderColor: color.edge,
        backgroundColor: pressed ? color.lineSoft : color.surface,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: target ? 1 : 0.35,
      })}>
      <Icon name={glyph} size={18} />
    </Pressable>
  );
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
      {arrow(prev, 'left', 'Mes anterior')}
      <T v="section" style={{ flex: 1, textAlign: 'center', fontSize: 22 }} accessibilityRole="header">
        {value ? capitalize(monthName(value)) : '—'}
      </T>
      {arrow(next, 'right', 'Mes siguiente')}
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

/**
 * Línea del sueldo sobre el panel. Al abrir, la línea avanza desde el último sueldo hasta hoy
 * (si el teléfono tiene "reducir movimiento" activado, aparece directo en su lugar).
 */
export function SalaryLinePanel({ start, today, end }: { start: string; today: string; end: string }) {
  const [w, onLayout] = useWidth();
  const total = Math.max(1, (Date.parse(end) - Date.parse(start)) / 86_400_000);
  const done = Math.min(total, Math.max(0, (Date.parse(today) - Date.parse(start)) / 86_400_000));
  const pad = 10;
  const x = (d: number) => pad + ((w - pad * 2) * d) / total;
  const y = 14;
  const progress = useSharedValue(0);

  useEffect(() => {
    progress.value = withTiming(done / total, { duration: 1100, easing: Easing.out(Easing.cubic) });
  }, [done, total, progress]);

  const lineProps = useAnimatedProps(() => ({ x2: pad + (w - pad * 2) * progress.value }));
  const todayProps = useAnimatedProps(() => ({ cx: pad + (w - pad * 2) * progress.value }));
  const weeks = Array.from({ length: Math.floor(total / 7) }, (_, i) => (i + 1) * 7).filter((d) => d < total - 2);
  const left = Math.round(total - done);

  return (
    <View onLayout={onLayout} style={{ gap: 6 }} accessible accessibilityLabel={`Ciclo de sueldo del ${shortDate(start)} al ${shortDate(end)}. Faltan ${left} días.`}>
      <Svg width={w} height={28}>
        <Line x1={x(0)} y1={y} x2={x(total)} y2={y} stroke={color.panelTrack} strokeWidth={3} strokeLinecap="round" />
        <ALine x1={x(0)} y1={y} y2={y} stroke={color.line} strokeWidth={3} strokeLinecap="round" animatedProps={lineProps} />
        {weeks.map((d) => (
          <Circle key={d} cx={x(d)} cy={y} r={2.5} fill={d <= done ? color.line : color.inkFaint} />
        ))}
        <Circle cx={x(0)} cy={y} r={4} fill={color.line} />
        <Circle cx={x(total)} cy={y} r={5} fill={color.surface} stroke={color.inkSoft} strokeWidth={1.5} />
        <ACircle cy={y} r={7} fill={color.surface} stroke={color.line} strokeWidth={3} animatedProps={todayProps} />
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
