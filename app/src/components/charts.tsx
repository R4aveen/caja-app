import { useEffect, useState } from 'react';
import { Pressable, View, type LayoutChangeEvent } from 'react-native';
import Animated, { Easing, ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { G, Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import { compact, money, monthName, monthShort, percent, shortDate } from '@/lib/format';
import { categoryColor, color, font, space } from '@/lib/theme';
import { Bullet, GrowBar } from './metro';
import { LineDot, T } from './ui';

function useWidth(initial = 320) {
  const [w, setW] = useState(initial);
  return [w, (e: LayoutChangeEvent) => setW(Math.max(200, e.nativeEvent.layout.width))] as const;
}

/** Relleno de barra horizontal que se estira al aparecer. */
function Fill({ pct, c }: { pct: number; c: string }) {
  const p = useSharedValue(0);
  useEffect(() => {
    p.value = withTiming(pct, { duration: 650, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System });
  }, [p, pct]);
  const a = useAnimatedStyle(() => ({ width: `${p.value * 100}%` }));
  return <Animated.View style={[{ height: '100%', backgroundColor: c }, a]} />;
}

/** Barras horizontales por categoría, con el color de línea de cada una. */
export function CategoryBars({
  items,
  order,
  onPress,
}: {
  items: { name: string; total: number; share: number; count: number }[];
  order: string[];
  onPress?: (name: string) => void;
}) {
  const visible = items.filter((i) => i.total > 0).sort((a, b) => b.total - a.total);
  const max = Math.max(1, ...visible.map((i) => i.total));
  if (!visible.length) return <T v="label">Sin gastos en este mes.</T>;
  return (
    <View style={{ gap: space.md }}>
      {visible.map((i) => {
        const c = categoryColor(i.name, order);
        return (
          <Pressable
            key={i.name}
            disabled={!onPress}
            onPress={() => onPress?.(i.name)}
            style={({ pressed }) => ({ gap: 6, opacity: pressed ? 0.6 : 1 })}
            accessibilityRole={onPress ? 'button' : undefined}
            accessibilityLabel={`${i.name}: ${money(i.total)}, ${percent(i.share)} del gasto`}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
              <Bullet category={i.name} order={order} s={26} />
              <T v="body" style={{ flex: 1 }} numberOfLines={1}>
                {i.name}
              </T>
              <T v="strong" style={{ fontVariant: ['tabular-nums'] }}>
                {money(i.total)}
              </T>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingLeft: 34 }}>
              <View style={{ flex: 1, height: 12, borderRadius: 3, borderWidth: 1.5, borderColor: color.edge, backgroundColor: color.sunken, overflow: 'hidden' }}>
                <Fill pct={i.total / max} c={c} />
              </View>
              <T v="small" style={{ width: 44, textAlign: 'right' }}>
                {percent(i.share)}
              </T>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Gasto de cada día del mes; los días que pasaron el máximo diario quedan en rojo. */
export function DailyStrip({ daily, limit }: { daily: number[]; limit: number }) {
  const [w, onLayout] = useWidth();
  const h = 96;
  const max = Math.max(limit * 1.2, ...daily, 1);
  const gap = 2;
  const bw = (w - gap * (daily.length - 1)) / daily.length;
  const ly = h - (limit / max) * h;
  const over = daily.filter((d) => d > limit).length;
  return (
    <View onLayout={onLayout} style={{ gap: space.sm }}>
      <Svg width={w} height={h + 18} accessibilityLabel={`${over} días gastaste más de ${money(limit)}`}>
        {daily.map((v, i) => {
          const bh = v ? Math.max(2, (v / max) * h) : 0;
          return <GrowBar key={i} x={i * (bw + gap)} base={h} width={bw} height={bh} rx={1.5} delay={i} fill={v > limit ? color.short : color.violet} opacity={v > limit ? 1 : 0.85} />;
        })}
        {limit > 0 && <Line x1={0} x2={w} y1={ly} y2={ly} stroke={color.edge} strokeWidth={1.5} strokeDasharray="4 4" />}
        {[1, 8, 15, 22, daily.length].map((d) => (
          <SvgText key={d} x={(d - 1) * (bw + gap) + bw / 2} y={h + 14} fontSize={11} fontFamily={font.body} fill={color.inkFaint} textAnchor="middle">
            {d}
          </SvgText>
        ))}
      </Svg>
      <T v="small">
        Sin contar traspasos. Línea punteada: tu máximo diario de {money(limit)}.{' '}
        {over ? `${over} ${over === 1 ? 'día' : 'días'} lo pasaste.` : 'Ningún día lo pasaste.'}
      </T>
    </View>
  );
}

/** Ingresos y egresos por mes, en columnas pareadas. */
export function MonthColumns({ months, selected, onSelect }: { months: { month: string; ingresos: number; egresos: number }[]; selected?: string; onSelect?: (m: string) => void }) {
  const [w, onLayout] = useWidth();
  const h = 150;
  const max = Math.max(1, ...months.flatMap((m) => [m.ingresos, m.egresos]));
  const axis = 56;
  const slot = (w - axis) / Math.max(1, months.length);
  const bw = Math.min(26, slot / 3.2);
  return (
    <View onLayout={onLayout} style={{ gap: space.sm }}>
      <View>
      <Svg width={w} height={h + 34}>
        <G transform="translate(0, 12)">
        {[0.5, 1].map((f) => (
          <G key={f}>
            <Line x1={axis} x2={w} y1={h - h * f} y2={h - h * f} stroke={color.rule} strokeWidth={1} />
            <SvgText x={0} y={h - h * f + 4} fontSize={11} fontFamily={font.body} fill={color.inkFaint}>
              {compact(max * f)}
            </SvgText>
          </G>
        ))}
        {months.map((m, i) => {
          const cx = axis + slot * i + slot / 2;
          const hi = (m.ingresos / max) * h;
          const he = (m.egresos / max) * h;
          const on = m.month === selected;
          return (
            <G key={m.month}>
              {on && <Rect x={cx - slot / 2 + 2} y={-8} width={slot - 4} height={h + 34} rx={4} fill={color.lineSoft} />}
              <GrowBar x={cx - bw - 2} base={h} width={bw} height={hi} rx={3} delay={i} fill={color.enough} />
              <GrowBar x={cx + 2} base={h} width={bw} height={he} rx={3} delay={i} fill={m.egresos > m.ingresos ? color.short : color.violet} />
              <SvgText x={cx} y={h + 16} fontSize={13} fontFamily={on ? font.bodyBold : font.body} fill={on ? color.ink : color.inkSoft} textAnchor="middle">
                {monthShort(m.month)}
              </SvgText>
            </G>
          );
        })}
        </G>
      </Svg>
      {onSelect &&
        months.map((m, i) => (
          <Pressable
            key={m.month}
            onPress={() => onSelect(m.month)}
            accessibilityRole="button"
            accessibilityLabel={`Ver ${monthName(m.month)}`}
            accessibilityState={{ selected: m.month === selected }}
            style={{ position: 'absolute', top: 0, bottom: 0, left: axis + slot * i, width: slot }}
          />
        ))}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.lg }}>
        <Legend c={color.enough} label="Ingresos" />
        <Legend c={color.violet} label="Egresos" />
        <Legend c={color.short} label="Gastaste más de lo que entró" />
      </View>
    </View>
  );
}

export function Legend({ c, label }: { c: string; label: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}>
      <LineDot c={c} s={10} />
      <T v="small" style={{ color: color.inkSoft }}>
        {label}
      </T>
    </View>
  );
}

/** Proyección del saldo al cierre de cada ciclo: ritmo actual vs. con recorte. */
export function ProjectionChart({ points, cutLabel }: { points: { label: string; base: number; withCut: number; date: string | null }[]; cutLabel: string }) {
  const [w, onLayout] = useWidth();
  const h = 160;
  const left = 4;
  const right = 64;
  const values = points.flatMap((p) => [p.base, p.withCut]);
  const max = Math.max(1, ...values);
  const min = Math.min(0, ...values);
  const x = (i: number) => left + ((w - left - right) * i) / Math.max(1, points.length - 1);
  const y = (v: number) => 8 + (h - 16) * (1 - (v - min) / (max - min || 1));
  const path = (key: 'base' | 'withCut') => points.map((p, i) => `${i ? 'L' : 'M'}${x(i)},${y(p[key])}`).join(' ');
  const last = points[points.length - 1];
  return (
    <View onLayout={onLayout} style={{ gap: space.sm }}>
      <Svg width={w} height={h + 20}>
        {min < 0 && <Line x1={0} x2={w - right} y1={y(0)} y2={y(0)} stroke={color.short} strokeWidth={1} strokeDasharray="3 3" />}
        <Path d={path('withCut')} stroke={color.enough} strokeWidth={4} fill="none" strokeLinecap="square" strokeLinejoin="miter" />
        <Path d={path('base')} stroke={color.violet} strokeWidth={4} fill="none" strokeLinecap="round" strokeLinejoin="round" />
        {points.map((p, i) => (
          <G key={i}>
            <Rect x={x(i) - 4.5} y={y(p.withCut) - 4.5} width={9} height={9} rx={2} fill={color.surface} stroke={color.enough} strokeWidth={2.5} />
            <Rect x={x(i) - 4.5} y={y(p.base) - 4.5} width={9} height={9} rx={2} fill={color.surface} stroke={color.violet} strokeWidth={2.5} />
          </G>
        ))}
        {last && (
          <>
            <SvgText x={w - right + 8} y={y(last.withCut) + 4} fontSize={13} fontFamily={font.bodyBold} fill={color.enough}>
              {compact(last.withCut)}
            </SvgText>
            <SvgText x={w - right + 8} y={y(last.base) + 4} fontSize={13} fontFamily={font.bodyBold} fill={color.violet}>
              {compact(last.base)}
            </SvgText>
          </>
        )}
        {points.map((p, i) =>
          p.date && (i === 0 || i === points.length - 1 || i % 2 === 0) ? (
            <SvgText key={`l${i}`} x={x(i)} y={h + 16} fontSize={11} fontFamily={font.body} fill={color.inkFaint} textAnchor={i === 0 ? 'start' : 'middle'}>
              {i === 0 ? 'ahora' : shortDate(p.date)}
            </SvgText>
          ) : null,
        )}
      </Svg>
      <View style={{ flexDirection: 'row', gap: space.lg, flexWrap: 'wrap' }}>
        <Legend c={color.violet} label="Si sigues igual" />
        <Legend c={color.enough} label={cutLabel} />
      </View>
    </View>
  );
}
