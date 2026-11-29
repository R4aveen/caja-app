import { useState, type ReactNode } from 'react';
import { Pressable, View, type LayoutChangeEvent } from 'react-native';
import { BarChart, LineChart, PieChart } from 'react-native-gifted-charts';
import Svg, { Circle, G, Line, Path, Text as SvgText } from 'react-native-svg';
import { compact, money, monthName, monthShort, percent, shortDate } from '@/lib/format';
import { categoryColor, color, font, radius, space, tint } from '@/lib/theme';
import { Bullet } from './metro';
import { Icon } from './icons';
import { Amount, Scrub, useAnimate, useCountUp } from './scrub';
import { Choice, LineDot, T } from './ui';

const AXIS = 52;
const WEEKDAY = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

function useWidth(initial = 320) {
  const [w, setW] = useState(initial);
  return [w, (e: LayoutChangeEvent) => setW(Math.max(220, e.nativeEvent.layout.width))] as const;
}

/** Tope redondo para el eje, divisible en las tres guías. */
function niceMax(v: number) {
  const raw = Math.max(1, v) / 3;
  const unit = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((m) => m * unit >= raw) ?? 10) * unit;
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

/** El dato elegido, arriba del gráfico. */
function Readout({ title, value, format = money, tintValue = color.ink, note }: { title: string; value: number; format?: (n: number) => string; tintValue?: string; note?: string }) {
  return (
    <View style={{ gap: 2 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: space.md }}>
        <T v="label">{title}</T>
        <Amount value={value} format={format} tint={tintValue} />
      </View>
      {note ? (
        <T v="small" style={{ textAlign: 'right' }}>
          {note}
        </T>
      ) : null}
    </View>
  );
}

const against = (v: number, limit: number) => (v > limit ? `${money(v - limit)} sobre tu máximo` : `${money(limit - v)} bajo tu máximo`);

/** Los últimos 7 días contra tu máximo diario. Desliza para recorrerlos. */
export function WeekBars({ week, limit }: { week: { date: string; purchases: number; spent: number }[]; limit: number }) {
  const [w, onLayout] = useWidth();
  const animate = useAnimate();
  const [picked, setPicked] = useState(week.length - 1);
  const i = Math.min(picked, week.length - 1);
  const day = week[i];
  const area = w - AXIS;
  const slot = area / week.length;
  const bar = Math.min(28, slot * 0.55);
  const max = niceMax(Math.max(limit, ...week.map((d) => d.purchases)));
  const name = (n: number) => (n === week.length - 1 ? 'Hoy' : shortDate(week[n].date));
  return (
    <View onLayout={onLayout} style={{ gap: space.md }}>
      <Readout title={name(i)} value={day.purchases} tintValue={day.purchases > limit ? color.short : color.ink} note={against(day.purchases, limit)} />
      <View>
        <BarChart
          {...base()}
          {...limitLine(limit)}
          width={area}
          height={130}
          barWidth={bar}
          spacing={slot - bar}
          initialSpacing={(slot - bar) / 2}
          maxValue={max}
          barBorderTopLeftRadius={4}
          barBorderTopRightRadius={4}
          isAnimated={animate}
          data={week.map((d, n) => ({
            value: d.purchases,
            label: n === week.length - 1 ? 'hoy' : WEEKDAY[new Date(`${d.date}T12:00:00`).getDay()],
            frontColor: tint(d.purchases > limit ? color.short : color.line, n === i ? 1 : 0.45),
          }))}
        />
        <Scrub left={AXIS} slot={slot} count={week.length} value={i} onChange={setPicked} label={(n) => `${name(n)}: ${money(week[n].purchases)}`} />
      </View>
      <T v="small">Compras sin traspasos. La línea punteada es tu máximo de {money(limit)}.</T>
    </View>
  );
}

/** Compras del mes, día por día o acumuladas contra el ritmo de tu máximo. */
export function DailyStrip({ daily, limit, upTo }: { daily: number[]; limit: number; upTo?: number }) {
  const [w, onLayout] = useWidth();
  const animate = useAnimate();
  const [mode, setMode] = useState<'dia' | 'acumulado'>('dia');
  // El mes en curso se corta en hoy; los días que faltan no son ceros.
  const days = daily.slice(0, upTo ?? daily.length);
  const [picked, setPicked] = useState<number | null>(null);
  const i = Math.max(0, Math.min(picked ?? days.length - 1, days.length - 1));
  const totals = days.reduce<number[]>((acc, v) => [...acc, (acc.at(-1) ?? 0) + v], []);
  const area = w - AXIS;
  const slot = area / Math.max(1, days.length);
  const over = days.filter((d) => d > limit).length;
  const label = (n: number) => (n % 7 === 0 && n < days.length - 1 ? String(n + 1) : '');
  const pace = limit * (i + 1);
  return (
    <View onLayout={onLayout} style={{ gap: space.md }}>
      <Choice
        options={[
          { value: 'dia', label: 'Por día' },
          { value: 'acumulado', label: 'Acumulado' },
        ]}
        value={mode}
        onChange={setMode}
      />
      {mode === 'dia' ? (
        <Readout title={`Día ${i + 1}`} value={days[i] ?? 0} tintValue={(days[i] ?? 0) > limit ? color.short : color.ink} note={`${over} ${over === 1 ? 'día pasó' : 'días pasaron'} tu máximo`} />
      ) : (
        <Readout
          title={`Hasta el día ${i + 1}`}
          value={totals[i] ?? 0}
          tintValue={(totals[i] ?? 0) > pace ? color.short : color.ink}
          note={(totals[i] ?? 0) > pace ? `${money((totals[i] ?? 0) - pace)} sobre ese ritmo` : `${money(pace - (totals[i] ?? 0))} bajo ese ritmo`}
        />
      )}
      <View>
        {mode === 'dia' ? (
          <BarChart
            {...base()}
            {...limitLine(limit)}
            width={area}
            height={130}
            barWidth={slot * 0.7}
            spacing={slot * 0.3}
            initialSpacing={slot * 0.15}
            maxValue={niceMax(Math.max(limit, ...days))}
            barBorderTopLeftRadius={2}
            barBorderTopRightRadius={2}
            isAnimated={animate}
            data={days.map((v, n) => ({ value: v, label: label(n), labelWidth: 24, frontColor: tint(v > limit ? color.short : color.line, n === i ? 1 : 0.55) }))}
          />
        ) : (
          <LineChart
            {...base()}
            width={area}
            height={130}
            spacing={slot}
            initialSpacing={slot / 2}
            maxValue={niceMax(Math.max(totals.at(-1) ?? 0, limit * days.length))}
            data={totals.map((v) => ({ value: v }))}
            data2={days.map((_, n) => ({ value: limit * (n + 1) }))}
            color1={color.line}
            color2={color.inkFaint}
            thickness1={2.5}
            thickness2={1}
            strokeDashArray2={[4, 4]}
            hideDataPoints
            areaChart
            startFillColor1={color.line}
            startOpacity1={0.2}
            endOpacity1={0}
            startOpacity2={0}
            endOpacity2={0}
            isAnimated={animate}
          />
        )}
        {/* En líneas la librería corta las etiquetas al ancho del paso; las del acumulado van aparte. */}
        {mode === 'acumulado' &&
          days.map((_, n) =>
            label(n) ? (
              <T key={n} style={{ ...axisText(), position: 'absolute', bottom: 0, left: AXIS + slot * n + slot / 2 - 14, width: 28, textAlign: 'center' }}>
                {label(n)}
              </T>
            ) : null,
          )}
        <Scrub left={AXIS} slot={slot} count={days.length} value={i} onChange={setPicked} label={(n) => `Día ${n + 1}: ${money(mode === 'dia' ? days[n] : totals[n])}`} />
      </View>
      <T v="small">
        Sin contar traspasos. La línea punteada es {mode === 'dia' ? 'tu máximo diario' : 'el ritmo de tu máximo'} de hoy, {money(limit)} al día.
      </T>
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
  const index = months.findIndex((m) => m.month === selected);
  const current = months[index];
  const previous = months[index - 1];
  const change = current && previous?.egresos ? current.egresos / previous.egresos - 1 : null;
  return (
    <View onLayout={onLayout} style={{ gap: space.md }}>
      {current && (
        <Readout
          title={`Quedó en ${monthName(current.month).toLowerCase()}`}
          value={current.ingresos - current.egresos}
          format={(n) => money(n, { sign: true })}
          tintValue={current.ingresos < current.egresos ? color.short : color.enough}
          note={`Entró ${money(current.ingresos)}, salió ${money(current.egresos)}${
            change === null ? '' : `, ${percent(Math.abs(change))} ${change > 0 ? 'más' : 'menos'} que en ${monthName(previous.month).toLowerCase()}`
          }`}
        />
      )}
      <View>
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
            return [
              { value: m.ingresos, frontColor: tint(color.enough, alpha), spacing: 3, label: monthShort(m.month), labelWidth: bar * 2 + 3 },
              { value: m.egresos, frontColor: tint(color.violet, alpha), spacing: gap },
            ];
          })}
        />
        <Scrub left={AXIS} slot={slot} count={months.length} value={Math.max(0, index)} onChange={(n) => onSelect?.(months[n].month)} label={(n) => monthName(months[n].month)} />
      </View>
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
  const [picked, setPicked] = useState<string | null>(null);
  const visible = items.filter((i) => i.total > 0).sort((a, b) => b.total - a.total);
  if (!visible.length) return <T v="label">Sin gastos en este mes.</T>;
  const total = visible.reduce((s, i) => s + i.total, 0);
  // La dona muestra las seis mayores; lo demás se junta para que cada color siga siendo distinguible.
  const top = visible.slice(0, 6);
  const rest = visible.slice(6).reduce((s, i) => s + i.total, 0);
  const slices = [...top.map((i) => ({ name: i.name, value: i.total, c: categoryColor(i.name, order) })), ...(rest ? [{ name: 'Otras', value: rest, c: color.inkFaint }] : [])];
  const chosen = visible.find((i) => i.name === picked) ?? (picked === 'Otras' ? { name: 'Otras', total: rest, share: rest / total, count: 0 } : null);
  const slice = chosen ? (slices.some((s) => s.name === chosen.name) ? chosen.name : 'Otras') : null;
  const toggle = (name: string) => setPicked((p) => (p === name ? null : name));
  return (
    <View style={{ gap: space.lg }}>
      <View style={{ alignItems: 'center' }}>
        <PieChart
          key={`${color.concrete}-${slices.length}`}
          donut
          radius={104}
          innerRadius={76}
          innerCircleColor={color.concrete}
          strokeColor={color.concrete}
          strokeWidth={2}
          isAnimated={animate}
          onPress={(_: unknown, index: number) => toggle(slices[index].name)}
          data={slices.map((s) => ({ value: s.value, color: !slice || slice === s.name ? s.c : tint(s.c, 0.25) }))}
          centerLabelComponent={(): ReactNode => (
            <View style={{ alignItems: 'center', maxWidth: 130 }}>
              <T v="small" numberOfLines={2} style={{ textAlign: 'center' }}>
                {chosen ? chosen.name : 'Gastado'}
              </T>
              <Amount value={chosen ? chosen.total : total} format={money} />
              {chosen ? <T v="small">{percent(chosen.share)}</T> : null}
            </View>
          )}
        />
      </View>
      <View>
        {visible.map((i) => {
          const on = picked === i.name;
          return (
            <View key={i.name} style={{ flexDirection: 'row', alignItems: 'center', borderRadius: radius.field, backgroundColor: on ? color.lineSoft : 'transparent' }}>
              <Pressable
                onPress={() => toggle(i.name)}
                style={({ pressed }) => ({ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.sm, opacity: pressed ? 0.6 : 1 })}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={`${i.name}: ${money(i.total)}, ${percent(i.share)} del gasto`}>
                <Bullet category={i.name} order={order} s={34} />
                <View style={{ flex: 1, gap: 4 }}>
                  <T v="body" numberOfLines={1}>
                    {i.name}
                  </T>
                  <Meter share={i.total / visible[0].total} c={categoryColor(i.name, order)} />
                  <T v="small">
                    {percent(i.share)} del gasto, {i.count} {i.count === 1 ? 'movimiento' : 'movimientos'}
                  </T>
                </View>
                <T v="strong" style={{ fontVariant: ['tabular-nums'] }}>
                  {money(i.total)}
                </T>
              </Pressable>
              {onPress && (
                <Pressable onPress={() => onPress(i.name)} hitSlop={6} style={{ padding: space.sm }} accessibilityRole="link" accessibilityLabel={`Ver movimientos de ${i.name}`}>
                  <Icon name="right" size={18} tint={color.inkSoft} />
                </Pressable>
              )}
            </View>
          );
        })}
      </View>
    </View>
  );
}

/** Barra delgada que se estira hasta su proporción. */
function Meter({ share, c }: { share: number; c: string }) {
  const shown = useCountUp(Math.round(share * 1000), 700);
  return (
    <View style={{ height: 4, borderRadius: 2, backgroundColor: color.sunken }}>
      <View style={{ width: `${shown / 10}%`, height: 4, borderRadius: 2, backgroundColor: c }} />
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

/** Escala con el cero incluido y guías cada paso redondo, sirva para saldos positivos, negativos o mezclados. */
function scaleFor(values: number[]) {
  const hi = Math.max(0, ...values);
  const lo = Math.min(0, ...values);
  const step = niceMax(hi - lo || 1) / 3;
  const top = Math.ceil(hi / step) * step;
  const bottom = Math.floor(lo / step) * step;
  const ticks = Array.from({ length: Math.round((top - bottom) / step) + 1 }, (_, i) => bottom + step * i);
  return { top: top || step, bottom, ticks };
}

function BalanceLines({ width, slot, labels, series, all }: { width: number; slot: number; labels: string[]; series: { values: number[]; c: string }[]; all: number[] }) {
  const height = 170;
  const pad = 8;
  const { top, bottom, ticks } = scaleFor(all);
  const x = (i: number) => AXIS + slot * i + slot / 2;
  const y = (v: number) => pad + ((top - v) / (top - bottom)) * (height - pad * 2);
  const path = (values: number[]) => values.map((v, i) => `${i ? 'L' : 'M'}${x(i)},${y(v)}`).join(' ');
  return (
    <Svg width={width} height={height + 18}>
      {ticks.map((t) => (
        <G key={t}>
          <Line x1={AXIS} x2={width} y1={y(t)} y2={y(t)} stroke={t === 0 ? color.inkFaint : color.rule} strokeWidth={1} strokeDasharray={t === 0 ? undefined : '4 4'} />
          <SvgText x={0} y={y(t) + 4} fontSize={11} fontFamily={font.body} fill={color.inkFaint}>
            {t ? compact(t) : '0'}
          </SvgText>
        </G>
      ))}
      {series.map((serie, n) => (
        <G key={n}>
          <Path d={path(serie.values)} stroke={serie.c} strokeWidth={2.5} fill="none" strokeLinejoin="round" strokeLinecap="round" />
          {serie.values.map((v, i) => (
            <Circle key={i} cx={x(i)} cy={y(v)} r={4} fill={serie.c} stroke={color.concrete} strokeWidth={2} />
          ))}
        </G>
      ))}
      {labels.map((label, i) =>
        label ? (
          <SvgText key={i} x={x(i)} y={height + 14} fontSize={11} fontFamily={font.body} fill={color.inkFaint} textAnchor="middle">
            {label}
          </SvgText>
        ) : null,
      )}
    </Svg>
  );
}

/** Proyección del saldo al cierre de cada ciclo, con un simulador de cuánto recortas. */
export function ProjectionChart({ points, cut }: { points: { label: string; base: number; withCut: number; date: string | null }[]; cut: number }) {
  const [w, onLayout] = useWidth();
  const [picked, setPicked] = useState(points.length - 1);
  const saved = Math.round(cut * 100);
  const [try_, setTry] = useState(saved);
  const i = Math.max(0, Math.min(picked, points.length - 1));
  // El efecto del recorte es proporcional: se escala la diferencia que calcula la planilla con tu porcentaje.
  const factor = saved ? try_ / saved : 0;
  const sim = points.map((x) => Math.round(x.base + (x.withCut - x.base) * factor));
  const p = points[i];
  const cutLabel = `Gastando ${try_}% menos`;
  const area = w - AXIS;
  const slot = area / Math.max(1, points.length);
  const values = points.flatMap((x, n) => [x.base, sim[n]]);
  const when = (n: number) => (n === 0 || !points[n].date ? 'Ahora' : `Al ${shortDate(points[n].date!)}`);
  const choices = [...new Set([saved, 5, 10, 20, 30])].sort((a, b) => a - b);
  return (
    <View onLayout={onLayout} style={{ gap: space.md }}>
      {saved > 0 && (
        <View style={{ gap: space.sm }}>
          <T v="label">Prueba cuánto recortar</T>
          <Choice options={choices.map((c) => ({ value: String(c), label: `${c}%` }))} value={String(try_)} onChange={(v) => setTry(Number(v))} />
        </View>
      )}
      <Readout title={`${when(i)}, si sigues igual`} value={p.base} tintValue={color.violet} />
      <Readout title={cutLabel} value={sim[i]} tintValue={color.enough} note={`${money(sim[i] - p.base)} de diferencia`} />
      <View>
        <BalanceLines
          width={w}
          slot={slot}
          labels={points.map((x, n) => (n === 0 ? 'ahora' : n % 2 === 0 && x.date ? shortDate(x.date) : ''))}
          series={[
            { values: points.map((x) => x.base), c: color.violet },
            { values: sim, c: color.enough },
          ]}
          all={values}
        />
        <Scrub left={AXIS} slot={slot} count={points.length} value={i} onChange={setPicked} label={(n) => `${when(n)}: ${money(points[n].base)}, o ${money(sim[n])}`} />
      </View>
      <View style={{ flexDirection: 'row', gap: space.lg, flexWrap: 'wrap' }}>
        <Legend c={color.violet} label="Si sigues igual" />
        <Legend c={color.enough} label={cutLabel} />
      </View>
      {try_ !== saved && <T v="small">Es solo una simulación: tu recorte guardado sigue en {saved}%. Se cambia en Ajustes.</T>}
    </View>
  );
}
