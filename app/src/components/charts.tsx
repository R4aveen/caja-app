import { useState } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, G, Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import { compact, money, monthShort, percent, shortDate } from '@/lib/format';
import { categoryColor, color, font, space } from '@/lib/theme';
import { LineDot, T } from './ui';

function useWidth(initial = 320) {
  const [w, setW] = useState(initial);
  return [w, (e: LayoutChangeEvent) => setW(Math.max(200, e.nativeEvent.layout.width))] as const;
}

/**
 * La línea del sueldo: del último sueldo al próximo, con una estación por semana y "Hoy" marcado.
 * Lo recorrido va en azul sólido; lo que falta, en el tramo claro.
 */
export function SalaryLine({ start, today, end }: { start: string; today: string; end: string }) {
  const [w, onLayout] = useWidth();
  const total = Math.max(1, (Date.parse(end) - Date.parse(start)) / 86_400_000);
  const done = Math.min(total, Math.max(0, (Date.parse(today) - Date.parse(start)) / 86_400_000));
  const pad = 10;
  const x = (d: number) => pad + ((w - pad * 2) * d) / total;
  const y = 22;
  const weeks = Array.from({ length: Math.floor(total / 7) }, (_, i) => (i + 1) * 7).filter((d) => d < total - 2);
  const todayX = x(done);
  const label = (text: string, at: number, anchor: 'start' | 'middle' | 'end', bold = false) => (
    <SvgText x={at} y={y + 32} fontSize={13} fontFamily={bold ? font.bodyBold : font.body} fill={bold ? color.ink : color.inkSoft} textAnchor={anchor}>
      {text}
    </SvgText>
  );
  const nearEdge = todayX - x(0) < 48 || x(total) - todayX < 48;
  return (
    <View onLayout={onLayout} accessible accessibilityLabel={`Ciclo de sueldo del ${shortDate(start)} al ${shortDate(end)}. Hoy vas en el día ${Math.round(done)} de ${Math.round(total)}.`}>
      <Svg width={w} height={64}>
        <Line x1={x(0)} y1={y} x2={x(total)} y2={y} stroke={color.track} strokeWidth={8} strokeLinecap="round" />
        <Line x1={x(0)} y1={y} x2={todayX} y2={y} stroke={color.line} strokeWidth={8} strokeLinecap="round" />
        {weeks.map((d) => (
          <Circle key={d} cx={x(d)} cy={y} r={3} fill={d <= done ? '#fff' : color.surface} opacity={d <= done ? 0.9 : 1} />
        ))}
        <Circle cx={x(0)} cy={y} r={8} fill="#fff" stroke={color.line} strokeWidth={4} />
        <Circle cx={x(total)} cy={y} r={8} fill="#fff" stroke={color.track} strokeWidth={4} />
        <Circle cx={todayX} cy={y} r={11} fill="#fff" stroke={color.ink} strokeWidth={4} />
        {label(shortDate(start), x(0) - 4, 'start')}
        {label(shortDate(end), x(total) + 4, 'end')}
        {!nearEdge && label('Hoy', todayX, 'middle', true)}
      </Svg>
    </View>
  );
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
          <View key={i.name} style={{ gap: 6 }} accessible accessibilityLabel={`${i.name}: ${money(i.total)}, ${percent(i.share)} del gasto`}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
              <LineDot c={c} />
              <T v="body" style={{ flex: 1 }} numberOfLines={1} onPress={onPress ? () => onPress(i.name) : undefined}>
                {i.name}
              </T>
              <T v="strong" style={{ fontVariant: ['tabular-nums'] }}>
                {money(i.total)}
              </T>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingLeft: 20 }}>
              <View style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: color.rule }}>
                <View style={{ width: `${(i.total / max) * 100}%`, height: 6, borderRadius: 3, backgroundColor: c }} />
              </View>
              <T v="small" style={{ width: 44, textAlign: 'right' }}>
                {percent(i.share)}
              </T>
            </View>
          </View>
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
          return <Rect key={i} x={i * (bw + gap)} y={h - bh} width={bw} height={bh} rx={Math.min(2, bw / 2)} fill={v > limit ? color.short : color.ink} opacity={v > limit ? 1 : 0.75} />;
        })}
        {limit > 0 && <Line x1={0} x2={w} y1={ly} y2={ly} stroke={color.line} strokeWidth={1.5} strokeDasharray="4 4" />}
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
            <G key={m.month} onPress={onSelect ? () => onSelect(m.month) : undefined}>
              <Rect x={cx - bw - 2} y={h - hi} width={bw} height={hi} rx={3} fill={color.enough} />
              <Rect x={cx + 2} y={h - he} width={bw} height={he} rx={3} fill={m.egresos > m.ingresos ? color.short : color.ink} />
              <SvgText x={cx} y={h + 16} fontSize={13} fontFamily={on ? font.bodyBold : font.body} fill={on ? color.ink : color.inkSoft} textAnchor="middle">
                {monthShort(m.month)}
              </SvgText>
            </G>
          );
        })}
        </G>
      </Svg>
      <View style={{ flexDirection: 'row', gap: space.lg }}>
        <Legend c={color.enough} label="Ingresos" />
        <Legend c={color.ink} label="Egresos" />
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
        <Path d={path('withCut')} stroke={color.enough} strokeWidth={4} fill="none" strokeLinecap="round" strokeLinejoin="round" />
        <Path d={path('base')} stroke={color.line} strokeWidth={4} fill="none" strokeLinecap="round" strokeLinejoin="round" />
        {points.map((p, i) => (
          <G key={i}>
            <Circle cx={x(i)} cy={y(p.withCut)} r={4} fill="#fff" stroke={color.enough} strokeWidth={2.5} />
            <Circle cx={x(i)} cy={y(p.base)} r={4} fill="#fff" stroke={color.line} strokeWidth={2.5} />
          </G>
        ))}
        {last && (
          <>
            <SvgText x={w - right + 8} y={y(last.withCut) + 4} fontSize={13} fontFamily={font.bodyBold} fill={color.enough}>
              {compact(last.withCut)}
            </SvgText>
            <SvgText x={w - right + 8} y={y(last.base) + 4} fontSize={13} fontFamily={font.bodyBold} fill={color.line}>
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
        <Legend c={color.line} label="Si sigues igual" />
        <Legend c={color.enough} label={cutLabel} />
      </View>
    </View>
  );
}
