import { useState, type ReactNode } from 'react';
import { Pressable, View, type LayoutChangeEvent } from 'react-native';
import { BarChart, LineChart, PieChart } from 'react-native-gifted-charts';
import { useReducedMotion } from 'react-native-reanimated';
import { compact, money, monthName, monthShort, percent, shortDate } from '@/lib/format';
import { usePrefs } from '@/lib/prefs';
import { categoryColor, color, font, space, tint } from '@/lib/theme';
import { Bullet } from './metro';
import { LineDot, T } from './ui';

const AXIS = 52;
const WEEKDAY = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

function useWidth(initial = 320) {
  const [w, setW] = useState(initial);
  return [w, (e: LayoutChangeEvent) => setW(Math.max(220, e.nativeEvent.layout.width))] as const;
}

function useAnimate() {
  const reduce = useReducedMotion();
  return usePrefs().motion && !reduce;
}

/** Tope redondo para el eje, divisible en las tres guías. */
function niceMax(v: number) {
  const raw = Math.max(1, v) / 3;
  const unit = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 4, 5, 10].find((m) => m * unit >= raw) ?? 10) * unit;
  return Math.max(3, Math.ceil(step) * 3);
}

const axisText = () => ({ color: color.inkFaint, fontSize: 11, fontFamily: font.body });

/** Lo común a todos los gráficos: ejes discretos, guías finas y sin desplazamiento. */
const base = () => ({
  yAxisThickness: 0,
  xAxisThickness: 1,
  xAxisColor: color.rule,
  rulesColor: color.rule,
  rulesType: 'dashed' as const,
  yAxisTextStyle: axisText(),
  xAxisLabelTextStyle: axisText(),
  yAxisLabelWidth: AXIS,
  formatYLabel: (v: string) => (Number(v) ? compact(Number(v)) : '0'),
  noOfSections: 3,
  disableScroll: true,
  endSpacing: 0,
});

const limitLine = (limit: number) => ({
  showReferenceLine1: limit > 0,
  referenceLine1Position: limit,
  referenceLine1Config: { color: color.inkSoft, dashWidth: 4, dashGap: 4, thickness: 1 },
});

/** El dato del elemento tocado, arriba del gráfico. */
function Readout({ title, value, tintValue = color.ink }: { title: string; value: string; tintValue?: string }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: space.md }}>
      <T v="label">{title}</T>
      <T v="figure" style={{ color: tintValue }}>
        {value}
      </T>
    </View>
  );
}

/** Los últimos 7 días contra tu máximo diario. Toca un día para ver cuánto fue. */
export function WeekBars({ week, limit }: { week: { date: string; purchases: number; spent: number }[]; limit: number }) {
  const [w, onLayout] = useWidth();
  const animate = useAnimate();
  const [picked, setPicked] = useState<number | null>(null);
  const i = picked ?? week.length - 1;
  const day = week[i];
  const area = w - AXIS;
  const bar = Math.min(28, (area / week.length) * 0.55);
  const spacing = (area - bar * week.length) / week.length;
  const max = niceMax(Math.max(limit, ...week.map((d) => d.purchases)));
  return (
    <View onLayout={onLayout} style={{ gap: space.md }}>
      <Readout title={i === week.length - 1 ? 'Hoy' : shortDate(day.date)} value={money(day.purchases)} tintValue={day.purchases > limit ? color.short : color.ink} />
      <BarChart
        {...base()}
        {...limitLine(limit)}
        width={area}
        height={130}
        barWidth={bar}
        spacing={spacing}
        initialSpacing={spacing / 2}
        maxValue={max}
        barBorderTopLeftRadius={4}
        barBorderTopRightRadius={4}
        isAnimated={animate}
        data={week.map((d, n) => ({
          value: d.purchases,
          label: n === week.length - 1 ? 'hoy' : WEEKDAY[new Date(`${d.date}T12:00:00`).getDay()],
          frontColor: tint(d.purchases > limit ? color.short : color.line, n === i ? 1 : 0.45),
          onPress: () => setPicked(n),
        }))}
      />
      <T v="small">Compras sin traspasos. La línea punteada es tu máximo de {money(limit)}.</T>
    </View>
  );
}

/** Gasto de cada día del mes. */
export function DailyStrip({ daily, limit }: { daily: number[]; limit: number }) {
  const [w, onLayout] = useWidth();
  const animate = useAnimate();
  const [picked, setPicked] = useState<number | null>(null);
  const area = w - AXIS;
  const slot = area / Math.max(1, daily.length);
  const over = daily.filter((d) => d > limit).length;
  const max = niceMax(Math.max(limit, ...daily));
  return (
    <View onLayout={onLayout} style={{ gap: space.md }}>
      {picked !== null && picked < daily.length ? (
        <Readout title={`Día ${picked + 1}`} value={money(daily[picked])} tintValue={daily[picked] > limit ? color.short : color.ink} />
      ) : (
        <Readout title="Días sobre tu máximo" value={String(over)} />
      )}
      <BarChart
        {...base()}
        {...limitLine(limit)}
        width={area}
        height={120}
        barWidth={slot * 0.7}
        spacing={slot * 0.3}
        initialSpacing={slot * 0.15}
        maxValue={max}
        barBorderTopLeftRadius={2}
        barBorderTopRightRadius={2}
        isAnimated={animate}
        data={daily.map((v, n) => ({
          value: v,
          label: n === 0 || (n + 1) % 7 === 1 ? String(n + 1) : '',
          labelWidth: 24,
          frontColor: tint(v > limit ? color.short : color.line, picked === null || picked === n ? 0.9 : 0.35),
          onPress: () => setPicked(n),
        }))}
      />
      <T v="small">Sin contar traspasos. La línea punteada es tu máximo diario de {money(limit)}.</T>
    </View>
  );
}

/** Ingresos y egresos por mes, en columnas pareadas. Toca una para abrir ese mes. */
export function MonthColumns({ months, selected, onSelect }: { months: { month: string; ingresos: number; egresos: number }[]; selected?: string; onSelect?: (m: string) => void }) {
  const [w, onLayout] = useWidth();
  const animate = useAnimate();
  const area = w - AXIS;
  const slot = area / Math.max(1, months.length);
  const bar = Math.min(18, slot * 0.3);
  const gap = slot - bar * 2 - 3;
  const max = Math.max(1, ...months.flatMap((m) => [m.ingresos, m.egresos]));
  const current = months.find((m) => m.month === selected);
  return (
    <View onLayout={onLayout} style={{ gap: space.md }}>
      {current && <Readout title={`Quedó en ${monthName(current.month).toLowerCase()}`} value={money(current.ingresos - current.egresos, { sign: true })} tintValue={current.ingresos < current.egresos ? color.short : color.enough} />}
      <BarChart
        {...base()}
        width={area}
        height={150}
        barWidth={bar}
        initialSpacing={gap / 2}
        maxValue={niceMax(max)}
        barBorderTopLeftRadius={3}
        barBorderTopRightRadius={3}
        isAnimated={animate}
        data={months.flatMap((m) => {
          const alpha = m.month === selected ? 1 : 0.4;
          const onPress = () => onSelect?.(m.month);
          return [
            { value: m.ingresos, frontColor: tint(color.enough, alpha), spacing: 3, label: monthShort(m.month), labelWidth: bar * 2 + 3, onPress },
            { value: m.egresos, frontColor: tint(color.violet, alpha), spacing: gap, onPress },
          ];
        })}
      />
      <View style={{ flexDirection: 'row', gap: space.lg }}>
        <Legend c={color.enough} label="Ingresos" />
        <Legend c={color.violet} label="Egresos" />
      </View>
    </View>
  );
}

/** Dona del gasto por categoría y la lista con el detalle. */
export function CategoryBars({
  items,
  order,
  onPress,
}: {
  items: { name: string; total: number; share: number; count: number }[];
  order: string[];
  onPress?: (name: string) => void;
}) {
  const animate = useAnimate();
  const visible = items.filter((i) => i.total > 0).sort((a, b) => b.total - a.total);
  if (!visible.length) return <T v="label">Sin gastos en este mes.</T>;
  const total = visible.reduce((s, i) => s + i.total, 0);
  return (
    <View style={{ gap: space.lg }}>
      <View style={{ alignItems: 'center' }}>
        <PieChart
          donut
          radius={96}
          innerRadius={72}
          innerCircleColor={color.concrete}
          strokeColor={color.concrete}
          strokeWidth={2}
          isAnimated={animate}
          data={visible.map((i) => ({ value: i.total, color: categoryColor(i.name, order) }))}
          centerLabelComponent={(): ReactNode => (
            <View style={{ alignItems: 'center' }}>
              <T v="small">Gastado</T>
              <T v="figure">{money(total)}</T>
            </View>
          )}
        />
      </View>
      <View>
        {visible.map((i) => (
          <Pressable
            key={i.name}
            disabled={!onPress}
            onPress={() => onPress?.(i.name)}
            style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm, opacity: pressed ? 0.6 : 1 })}
            accessibilityRole={onPress ? 'button' : undefined}
            accessibilityLabel={`${i.name}: ${money(i.total)}, ${percent(i.share)} del gasto`}>
            <Bullet category={i.name} order={order} s={34} />
            <View style={{ flex: 1 }}>
              <T v="body" numberOfLines={1}>
                {i.name}
              </T>
              <T v="small">
                {percent(i.share)} del gasto, {i.count} {i.count === 1 ? 'movimiento' : 'movimientos'}
              </T>
            </View>
            <T v="strong" style={{ fontVariant: ['tabular-nums'] }}>
              {money(i.total)}
            </T>
          </Pressable>
        ))}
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

/** Proyección del saldo al cierre de cada ciclo: ritmo actual contra recorte. */
export function ProjectionChart({ points, cutLabel }: { points: { label: string; base: number; withCut: number; date: string | null }[]; cutLabel: string }) {
  const [w, onLayout] = useWidth();
  const animate = useAnimate();
  const [picked, setPicked] = useState<number | null>(null);
  const i = Math.min(picked ?? points.length - 1, points.length - 1);
  const p = points[i];
  const area = w - AXIS;
  const spacing = (area - 36) / Math.max(1, points.length - 1);
  const values = points.flatMap((x) => [x.base, x.withCut]);
  const max = Math.max(1, ...values);
  const min = Math.min(0, ...values);
  const series = (key: 'base' | 'withCut') =>
    points.map((x, n) => ({
      value: x[key],
      label: n === 0 ? 'ahora' : n % 2 === 0 && x.date ? shortDate(x.date) : '',
    }));
  return (
    <View onLayout={onLayout} style={{ gap: space.md }}>
      <Readout title={i === 0 || !p.date ? 'Ahora, si sigues igual' : `Al ${shortDate(p.date)}, si sigues igual`} value={money(p.base)} tintValue={color.violet} />
      <Readout title={cutLabel} value={money(p.withCut)} tintValue={color.enough} />
      {/* Las zonas táctiles van encima: un onPress sobre el SVG ensucia la consola en la web. */}
      <View>
      <LineChart
        {...base()}
        width={area}
        height={150}
        spacing={spacing}
        initialSpacing={12}
        endSpacing={24}
        maxValue={niceMax(max)}
        mostNegativeValue={min < 0 ? min * 1.1 : undefined}
        data={series('base')}
        data2={series('withCut')}
        color1={color.violet}
        color2={color.enough}
        thickness={2.5}
        dataPointsColor1={color.violet}
        dataPointsColor2={color.enough}
        dataPointsRadius={3.5}
        areaChart
        curved
        startFillColor1={color.violet}
        startFillColor2={color.enough}
        startOpacity={0.16}
        endOpacity={0}
        isAnimated={animate}
      />
      {points.map((x, n) => (
        <Pressable
          key={n}
          onPress={() => setPicked(n)}
          accessibilityRole="button"
          accessibilityLabel={n === 0 || !x.date ? 'Ahora' : shortDate(x.date)}
          style={{ position: 'absolute', top: 0, bottom: 0, left: AXIS + 12 + spacing * n - spacing / 2, width: spacing }}
        />
      ))}
      </View>
      <View style={{ flexDirection: 'row', gap: space.lg, flexWrap: 'wrap' }}>
        <Legend c={color.violet} label="Si sigues igual" />
        <Legend c={color.enough} label={cutLabel} />
      </View>
    </View>
  );
}
