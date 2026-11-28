import { router } from 'expo-router';
import { RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MovementRow } from '@/components/movement-row';
import { SalaryLinePanel, Skeleton, WeekBars } from '@/components/metro';
import { Button, ErrorState, Group, Notice, Rule, Section, T, TextLink } from '@/components/ui';
import { ApiError, type Dashboard } from '@/lib/api';
import { capitalize, longDate, money, shortDate, todayIso } from '@/lib/format';
import { useDashboard } from '@/lib/queries';
import { color, font, radius, space } from '@/lib/theme';

export default function Today() {
  const q = useDashboard();
  const insets = useSafeAreaInsets();
  const d = q.data;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: color.concrete }}
      contentContainerStyle={{ paddingBottom: insets.bottom + 120 }}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={d ? '#fff' : color.line} />}>
      <View style={{ backgroundColor: color.panel, paddingTop: insets.top + space.lg, paddingBottom: space.xl, paddingHorizontal: space.xl, borderBottomLeftRadius: 28, borderBottomRightRadius: 28 }}>
        <View style={{ width: '100%', maxWidth: 640, alignSelf: 'center', gap: space.lg }}>
          {d ? <Panel d={d} /> : q.isPending ? <PanelSkeleton /> : <T v="title" style={{ color: '#fff' }}>Caja</T>}
        </View>
      </View>

      <View style={{ width: '100%', maxWidth: 640, alignSelf: 'center', paddingHorizontal: space.xl, paddingTop: space.xl, gap: space.xxl }}>
        {q.error ? <Problem error={q.error} retry={() => void q.refetch()} /> : d ? <Body d={d} /> : <BodySkeleton />}
      </View>
    </ScrollView>
  );
}

function Panel({ d }: { d: Dashboard }) {
  const b = d.budget;
  const today = d.today ?? todayIso();
  const last = d.week?.at(-1);
  const spentToday = last && last.date === today ? last.spent : 0;
  const left = b.perDay - spentToday;
  const share = b.perDay > 0 ? Math.min(1, spentToday / b.perDay) : 0;
  const cycleStart = d.cycles.at(-1)?.start ?? today;

  return (
    <>
      <T v="label" style={{ color: color.panelSoft }}>
        {capitalize(longDate(today))}
      </T>
      <View style={{ gap: 2 }}>
        <T v="body" style={{ color: '#fff', fontFamily: font.bodyMedium }}>
          {left >= 0 ? 'Te quedan para hoy' : 'Hoy te pasaste por'}
        </T>
        <T v="hero" style={{ color: left >= 0 ? '#fff' : color.panelShort }} adjustsFontSizeToFit numberOfLines={1}>
          {money(Math.abs(left))}
        </T>
      </View>

      <View style={{ gap: space.sm }} accessible accessibilityLabel={`Hoy llevas ${money(spentToday)} de ${money(b.perDay)}`}>
        <View style={{ height: 10, borderRadius: radius.pill, backgroundColor: color.panelTrack, overflow: 'hidden' }}>
          <View style={{ width: `${share * 100}%`, height: '100%', borderRadius: radius.pill, backgroundColor: left >= 0 ? '#fff' : color.panelShort }} />
        </View>
        <T v="label" style={{ color: color.panelSoft }}>
          Llevas {money(spentToday)} de tus {money(b.perDay)} diarios.
        </T>
      </View>

      {b.nextPayday ? (
        <View style={{ paddingTop: space.sm }}>
          <SalaryLinePanel start={cycleStart} today={today} end={b.nextPayday} />
        </View>
      ) : null}
    </>
  );
}

function Body({ d }: { d: Dashboard }) {
  const b = d.budget;
  const short = b.margin < 0;
  return (
    <>
      <View style={{ flexDirection: 'row' }}>
        <Figure label="Saldo" value={money(b.saldo)} />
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
              <MovementRow m={m} order={d.categories} />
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
    <View style={{ gap: space.lg, opacity: 0.35 }} accessibilityLabel="Leyendo la planilla">
      <Skeleton w="45%" h={14} />
      <Skeleton w="35%" h={16} />
      <Skeleton w="80%" h={64} r={12} />
      <Skeleton h={10} />
      <Skeleton h={30} />
    </View>
  );
}

function BodySkeleton() {
  return (
    <View style={{ gap: space.lg }}>
      <View style={{ flexDirection: 'row', gap: space.lg }}>
        <View style={{ flex: 1, gap: 6 }}><Skeleton w="60%" h={12} /><Skeleton h={22} /></View>
        <View style={{ flex: 1, gap: 6 }}><Skeleton w="60%" h={12} /><Skeleton h={22} /></View>
        <View style={{ flex: 1, gap: 6 }}><Skeleton w="60%" h={12} /><Skeleton h={22} /></View>
      </View>
      <Skeleton h={120} r={16} />
      <Skeleton h={240} r={16} />
    </View>
  );
}
