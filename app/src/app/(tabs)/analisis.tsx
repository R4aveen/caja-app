import { router } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { CategoryBars, DailyStrip, MonthColumns, ProjectionChart } from '@/components/charts';
import { ErrorState, Group, Loading, Notice, PageTitle, Rule, Screen, Section, T, TextLink } from '@/components/ui';
import { dayStatus, inSentence, money, percent, shortDate } from '@/lib/format';
import { MonthSwitcher } from '@/components/metro';
import { useDashboard, useInsights } from '@/lib/queries';
import { color, space } from '@/lib/theme';

export default function Analysis() {
  const [month, setMonth] = useState<string | undefined>();
  const q = useDashboard(month);
  const refresh = <RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={color.line} />;

  if (q.isPending) return <Screen><PageTitle>Análisis</PageTitle><Loading /></Screen>;
  if (q.error) return <Screen refresh={refresh}><PageTitle>Análisis</PageTitle><ErrorState message={q.error.message} onRetry={() => void q.refetch()} /></Screen>;

  const d = q.data;
  const m = d.month;
  const complete = d.cycles.filter((c) => c.complete);
  const cutLabel = `Gastando ${percent(d.settings.cut)} menos`;

  return (
    <Screen refresh={refresh}>
      <PageTitle>Análisis</PageTitle>

      <MonthSwitcher months={d.months.map((x) => x.month)} value={m?.month} onChange={setMonth} />

      {m && (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: space.lg }}>
            <Stat label="Entró" value={money(m.ingresos)} tint={color.enough} />
            <Stat label="Salió" value={money(m.egresos)} />
            <Stat label="Quedó" value={money(m.saldo)} tint={m.saldo < 0 ? color.short : color.ink} />
            <Stat label="Del ingreso gastaste" value={m.ingresos ? percent(m.egresos / m.ingresos) : '—'} />
            <Stat label="Gastos hormiga" value={`${m.ants.count}, ${money(m.ants.total)}`} hint={`menores a ${money(d.settings.antThreshold)}`} />
            <Stat label="Movimientos" value={String(m.count)} />
          </View>
          {m.betweenAccounts ? (
            <T v="label">Además moviste {money(m.betweenAccounts)} entre tus cuentas, que no cuentan como gasto ni ingreso.</T>
          ) : null}
          {m.lent || m.repaid ? (
            <T v="label">
              {m.lent ? `Prestaste o pagaste por otros ${money(m.lent)}` : ''}
              {m.lent && m.repaid ? ' y ' : ''}
              {m.repaid ? `${m.lent ? 'te devolvieron' : 'Te devolvieron'} ${money(m.repaid)}` : ''}: no cuentan como gasto ni ingreso.
            </T>
          ) : null}
          {m.largest && (
            <T v="label">
              El gasto más grande fue {inSentence(m.largest.description)}: {money(m.largest.egreso)} el {shortDate(m.largest.date)}.
            </T>
          )}

          <Section title="En qué se fue">
            <T v="small">Toca una categoría para destacarla; la flecha abre sus movimientos.</T>
            <CategoryBars
              items={m.categories}
              order={d.categories}
              onPress={(name) => router.push({ pathname: '/movimientos', params: { q: name, month: m.month, n: String(Date.now()) } })}
            />
          </Section>

          <Section title="Compras por día">
            <DailyStrip key={m.month} daily={m.daily} limit={dayStatus(d).allowance} upTo={d.today.startsWith(m.month) ? Number(d.today.slice(8, 10)) : undefined} />
          </Section>
        </>
      )}

      <Recurring />

      <Section title="Mes a mes">
        <MonthColumns months={d.months} selected={m?.month} onSelect={setMonth} />
      </Section>

      <Section title="Si sigues así">
        <T v="body">
          Con un sueldo promedio de {money(d.projection.salary)} y un gasto de {money(d.projection.spendPerCycle)} por ciclo, en 6 ciclos tendrías{' '}
          {money(d.projection.points.at(-1)?.base)}. {cutLabel}, tendrías {money(d.projection.points.at(-1)?.withCut)}.
        </T>
        <ProjectionChart key={d.settings.cut} points={d.projection.points} cut={d.settings.cut} />
      </Section>

      <Section title="Ciclos de sueldo">
        <Group>
          {d.cycles.map((c, i) => (
            <View key={c.start}>
              {i > 0 && <Rule />}
              <View style={{ paddingVertical: space.md, gap: 4 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <T v="strong">
                    {shortDate(c.start)} al {c.end ? shortDate(c.end) : 'hoy'}
                  </T>
                  <T v="strong" style={{ color: c.ahorro < 0 ? color.short : color.enough, fontVariant: ['tabular-nums'] }}>
                    {money(c.ahorro, { sign: true })}
                  </T>
                </View>
                <T v="small">
                  {c.complete ? 'Ciclo completo' : 'En curso'}: gastaste {percent(c.spentShare)} del sueldo, {money(c.perDay)} al día. En los primeros {d.settings.postPaydayDays} días se fueron {money(c.firstDays)}.
                </T>
              </View>
            </View>
          ))}
        </Group>
        {complete.length > 0 && (
          <T v="label">
            En los ciclos completos ahorraste {money(complete.reduce((s, c) => s + c.ahorro, 0))} en total.
          </T>
        )}
      </Section>
    </Screen>
  );
}

function Stat({ label, value, tint = color.ink, hint }: { label: string; value: string; tint?: string; hint?: string }) {
  return (
    <View style={{ width: '50%', paddingRight: space.md, gap: 2 }}>
      <T v="label">{label}</T>
      <T v="figure" style={{ color: tint }} adjustsFontSizeToFit numberOfLines={1}>
        {value}
      </T>
      {hint ? <T v="small">{hint}</T> : null}
    </View>
  );
}

/** Suscripciones, cobros dobles y comisiones: lo que se repite sin que te des cuenta. */
function Recurring() {
  const q = useInsights();
  const ins = q.data;
  if (!ins) return null;
  const subs = ins.subscriptions;
  const c = ins.commissions;
  return (
    <>
      {ins.doubleCharges.map((dc) => (
        <Notice
          key={dc.description + dc.dates.join()}
          tone="short"
          title={`¿Cobro doble en ${dc.description}?`}
          body={`${dc.dates.length} cobros de ${money(dc.amount)} el ${dc.dates.map(shortDate).join(' y ')} en ${dc.account}. Si fue una sola compra, reclama al banco.`}
        />
      ))}
      {subs.length > 0 && (
        <Section title="Lo que se cobra cada mes" action={<TextLink label="Gastos fijos" onPress={() => router.push('/fijos')} />}>
          <T v="label">Suman {money(ins.monthlySubscriptions)} al mes. Lo que no está en tus gastos fijos no se descuenta de tu diario antes de que llegue.</T>
          <Group>
            {subs.map((sub, i) => (
              <View key={sub.key}>
                {i > 0 && <Rule />}
                <View style={{ flexDirection: 'row', gap: space.md, paddingVertical: space.md }}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <T v="body" numberOfLines={1}>
                      {sub.name}
                    </T>
                    <T v="small">
                      Próximo ~{shortDate(sub.nextDate)}, {sub.account}
                      {sub.inFixed ? '' : '. No está en gastos fijos'}
                    </T>
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 2 }}>
                    <T v="strong" style={{ fontVariant: ['tabular-nums'] }}>
                      {money(sub.amount)}
                    </T>
                    {sub.change > 0 && sub.previous ? (
                      <T v="small" style={{ color: color.short }}>
                        subió {money(sub.change)}
                      </T>
                    ) : null}
                  </View>
                </View>
              </View>
            ))}
          </Group>
        </Section>
      )}
      {c.last12Months > 0 && (
        <Section title="Comisiones del banco">
          <T v="body">
            En el último año pagaste {money(c.last12Months)} en {c.count12} comisiones y cobros del banco ({money(c.thisYear)} en lo que va de este año).
          </T>
          <Group>
            {c.kinds.slice(0, 4).map((k, i) => (
              <View key={k.name}>
                {i > 0 && <Rule />}
                <View style={{ flexDirection: 'row', gap: space.md, paddingVertical: space.md }}>
                  <T v="body" style={{ flex: 1 }} numberOfLines={1}>
                    {k.name}
                  </T>
                  <T v="small">{k.count}×</T>
                  <T v="strong" style={{ fontVariant: ['tabular-nums'] }}>
                    {money(k.total)}
                  </T>
                </View>
              </View>
            ))}
          </Group>
          {c.kinds.some((k) => /tef terceros/i.test(k.name)) && (
            <T v="label">Cada transferencia desde BancoEstado a otro banco viene con su comisión: revisa si te conviene hacerlas desde otra cuenta.</T>
          )}
        </Section>
      )}
    </>
  );
}
