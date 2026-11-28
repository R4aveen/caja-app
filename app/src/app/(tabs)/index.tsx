import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MovementRow } from '@/components/movement-row';
import { PanelBackground, SalaryLinePanel, Skeleton, WeekBars } from '@/components/metro';
import { Button, ErrorState, Group, Notice, Rule, Section, T, TextLink } from '@/components/ui';
import { ApiError, loadName, type Dashboard } from '@/lib/api';
import { capitalize, longDate, money, shortDate, todayIso } from '@/lib/format';
import { useDashboard } from '@/lib/queries';
import { color, font, greeting, radius, space } from '@/lib/theme';

export default function Today() {
  const q = useDashboard();
  const insets = useSafeAreaInsets();
  const [name, setName] = useState('');
  const d = q.data;

  useEffect(() => {
    loadName().then(setName);
  }, []);

  const spentToday = d ? todaySpent(d) : 0;
  const over = !!d && spentToday > d.budget.perDay;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: color.concrete }}
      contentContainerStyle={{ paddingBottom: insets.bottom + 120 }}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={color.line} />}>
      <PanelBackground alert={over} style={{ borderBottomLeftRadius: 32, borderBottomRightRadius: 32 }}>
        <View style={{ paddingTop: insets.top + space.lg, paddingBottom: space.xl, paddingHorizontal: space.xl }}>
          <View style={{ width: '100%', maxWidth: 640, alignSelf: 'center', gap: space.lg }}>
            <View style={{ gap: 2 }}>
              <T v="title" style={{ color: '#fff', fontSize: 28, lineHeight: 32 }}>
                {greeting()}
                {name ? `, ${name}` : ''}
              </T>
              <T v="label" style={{ color: color.panelSoft }}>
                {capitalize(longDate(d?.today ?? todayIso()))}
              </T>
            </View>
            {d ? <Panel d={d} spentToday={spentToday} /> : q.isPending ? <PanelSkeleton /> : null}
          </View>
        </View>
      </PanelBackground>

      <View style={{ width: '100%', maxWidth: 640, alignSelf: 'center', paddingHorizontal: space.xl, paddingTop: space.xl, gap: space.xxl }}>
        {q.error ? <Problem error={q.error} retry={() => void q.refetch()} /> : d ? <Body d={d} /> : <BodySkeleton />}
      </View>
    </ScrollView>
  );
}

function todaySpent(d: Dashboard) {
  const today = d.today ?? todayIso();
  const last = d.week?.at(-1);
  return last && last.date === today ? last.spent : 0;
}

function mood(left: number, perDay: number) {
  if (left < 0) return 'Hoy te pasaste. Mañana el diario se ajusta solo, tranqui.';
  if (left === perDay) return 'Día limpio por ahora. Cada peso que no gastes hoy se reparte en los que vienen.';
  if (left < perDay * 0.25) return 'Te queda poquito para hoy. Si puedes, déjalo hasta aquí.';
  return 'Vas bien hoy.';
}

function Panel({ d, spentToday }: { d: Dashboard; spentToday: number }) {
  const b = d.budget;
  const today = d.today ?? todayIso();
  const left = b.perDay - spentToday;
  const share = b.perDay > 0 ? Math.min(1, spentToday / b.perDay) : 0;
  const cycleStart = d.cycles.at(-1)?.start ?? today;

  return (
    <>
      <View style={{ gap: 2, paddingTop: space.sm }}>
        <T v="body" style={{ color: '#fff', fontFamily: font.bodyMedium }}>
          {left >= 0 ? 'Te quedan para hoy' : 'Hoy te pasaste por'}
        </T>
        <T v="hero" style={{ color: left >= 0 ? '#fff' : color.panelShort }} adjustsFontSizeToFit numberOfLines={1}>
          {money(Math.abs(left))}
        </T>
        <T v="label" style={{ color: '#fff' }}>
          {mood(left, b.perDay)}
        </T>
      </View>

      <View style={{ gap: space.sm }} accessible accessibilityLabel={`Hoy llevas ${money(spentToday)} de ${money(b.perDay)}`}>
        <View style={{ height: 10, borderRadius: radius.pill, backgroundColor: color.panelTrack, overflow: 'hidden' }}>
          <View style={{ width: `${share * 100}%`, height: '100%', borderRadius: radius.pill, backgroundColor: left >= 0 ? '#fff' : color.panelShort }} />
        </View>
        <T v="small" style={{ color: color.panelSoft }}>
          Llevas {money(spentToday)} de tus {money(b.perDay)} diarios
          {b.fixedPending ? `, ya descontados ${money(b.fixedPending)} de gastos fijos que vienen` : ''}.
        </T>
      </View>

      {b.nextPayday ? (
        <View style={{ paddingTop: space.xs }}>
          <SalaryLinePanel start={cycleStart} today={today} end={b.nextPayday} />
        </View>
      ) : null}
    </>
  );
}

function Body({ d }: { d: Dashboard }) {
  const b = d.budget;
  const short = b.margin < 0;
  const upcoming = (d.fixed?.items ?? []).filter((f) => f.active && !f.paid && f.pending).sort((a, z) => (a.nextDate ?? '').localeCompare(z.nextDate ?? ''));
  const accounts = (d.accounts ?? []).filter((a) => a.count > 0);

  return (
    <>
      <View style={{ flexDirection: 'row' }}>
        <Figure label="Saldo total" value={money(b.saldo)} />
        <Divider />
        <Figure label="Tu ritmo diario" value={money(b.normalPerDay)} />
        <Divider />
        <Figure label="Margen diario" value={money(b.margin, { sign: true })} tint={short ? color.short : color.enough} />
      </View>

      {short ? (
        <Notice
          tone="short"
          title={`A tu ritmo no llegas al ${b.nextPayday ? shortDate(b.nextPayday) : 'próximo sueldo'}`}
          body={`Gasta ${money(-b.margin)} menos al día en compras. Un traspaso grande se come todo el margen.`}
        />
      ) : (
        <Notice tone="enough" title="A tu ritmo llegas al próximo sueldo" body={`Te sobran ${money(b.margin)} al día en compras.`} />
      )}

      {accounts.length > 1 && (
        <Section title="Tus cuentas">
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {accounts.map((a) => (
              <View key={a.name} style={{ flexGrow: 1, minWidth: '30%', backgroundColor: color.surface, borderRadius: radius.field, padding: space.md, gap: 2 }}>
                <T v="small">{a.name}</T>
                <T v="figure" style={{ fontSize: 20, color: a.saldo < 0 ? color.short : color.ink }} adjustsFontSizeToFit numberOfLines={1}>
                  {money(a.saldo)}
                </T>
              </View>
            ))}
          </View>
        </Section>
      )}

      <Section title="Gastos fijos que vienen" action={<TextLink label={upcoming.length ? 'Administrar' : 'Agregar'} onPress={() => router.push('/fijos')} />}>
        {upcoming.length ? (
          <Group>
            {upcoming.slice(0, 4).map((f, i) => (
              <View key={f.name + i}>
                {i > 0 && <Rule />}
                <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: space.md, gap: space.md }}>
                  <View style={{ width: 44, alignItems: 'center' }}>
                    <T v="figure" style={{ fontSize: 22, lineHeight: 24, color: color.line }}>
                      {f.nextDate ? Number(f.nextDate.slice(8, 10)) : f.day}
                    </T>
                    <T v="small">{f.nextDate ? shortDate(f.nextDate).split(' ')[1] : ''}</T>
                  </View>
                  <T v="body" style={{ flex: 1 }} numberOfLines={1}>
                    {f.name}
                  </T>
                  <T v="strong" style={{ fontVariant: ['tabular-nums'] }}>
                    {money(f.amount)}
                  </T>
                </View>
              </View>
            ))}
          </Group>
        ) : (
          <Pressable onPress={() => router.push('/fijos')} accessibilityRole="button" style={{ backgroundColor: color.lineSoft, borderRadius: radius.sheet, padding: space.lg, gap: 4 }}>
            <T v="strong" style={{ color: color.line }}>
              {d.fixed?.items.length ? 'Ya pagaste todos tus gastos fijos de este ciclo' : 'Anota tus gastos fijos'}
            </T>
            <T v="label">
              {d.fixed?.items.length
                ? 'Nada pendiente hasta el próximo sueldo.'
                : 'Arriendo, planes, suscripciones: se descuentan de tu diario hasta que los pagues.'}
            </T>
          </Pressable>
        )}
      </Section>

      {d.week?.length ? (
        <Section title="Esta semana">
          <WeekBars week={d.week} limit={b.perDay} />
        </Section>
      ) : null}

      <Section title="Últimos movimientos" action={<TextLink label="Ver todos" onPress={() => router.push('/movimientos')} />}>
        <Group>
          {d.recent.slice(0, 6).map((m, i) => (
            <View key={`${m.row}-${i}`}>
              {i > 0 && <Rule />}
              <MovementRow m={m} order={d.categories} showAccount={accounts.length > 1} />
            </View>
          ))}
        </Group>
        <View style={{ flexDirection: 'row', gap: space.md }}>
          <View style={{ flex: 1 }}>
            <Button label="Anotar un gasto" onPress={() => router.push('/agregar')} />
          </View>
          <View style={{ flex: 1 }}>
            <Button label="Importar cartola" kind="quiet" onPress={() => router.push('/importar')} />
          </View>
        </View>
      </Section>
    </>
  );
}

function Problem({ error, retry }: { error: Error; retry: () => void }) {
  const notConnected = error instanceof ApiError && error.status === 0 && error.message.startsWith('Falta');
  if (!notConnected) return <ErrorState message={error.message} onRetry={retry} onSettings={() => router.push('/ajustes')} />;
  return (
    <View style={{ gap: space.lg }}>
      <T v="body">Conecta tu planilla para ver cuánto puedes gastar hoy y anotar tus movimientos desde el teléfono.</T>
      <Button label="Conectar planilla" onPress={() => router.push('/ajustes')} />
    </View>
  );
}

function Figure({ label, value, tint = color.ink }: { label: string; value: string; tint?: string }) {
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <T v="label">{label}</T>
      <T v="figure" style={{ color: tint, fontSize: 22 }} adjustsFontSizeToFit numberOfLines={1}>
        {value}
      </T>
    </View>
  );
}

const Divider = () => <View style={{ width: 1, backgroundColor: color.rule, marginHorizontal: space.md }} />;

function PanelSkeleton() {
  return (
    <View style={{ gap: space.lg }} accessibilityLabel="Leyendo la planilla">
      <Skeleton onPanel w="35%" h={16} />
      <Skeleton onPanel w="80%" h={64} r={12} />
      <Skeleton onPanel h={10} />
      <Skeleton onPanel h={30} />
    </View>
  );
}

function BodySkeleton() {
  return (
    <View style={{ gap: space.lg }}>
      <View style={{ flexDirection: 'row', gap: space.lg }}>
        {[0, 1, 2].map((i) => (
          <View key={i} style={{ flex: 1, gap: 6 }}>
            <Skeleton w="60%" h={12} />
            <Skeleton h={22} />
          </View>
        ))}
      </View>
      <Skeleton h={120} r={16} />
      <Skeleton h={240} r={16} />
    </View>
  );
}
