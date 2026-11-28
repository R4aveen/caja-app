import { router } from 'expo-router';
import { RefreshControl, View } from 'react-native';
import { SalaryLine } from '@/components/charts';
import { MovementRow } from '@/components/movement-row';
import { ErrorState, Group, Loading, Notice, Rule, Screen, Section, T, TextLink, Button } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { capitalize, longDate, money, shortDate, todayIso } from '@/lib/format';
import { useDashboard } from '@/lib/queries';
import { color, space } from '@/lib/theme';

export default function Today() {
  const q = useDashboard();
  const refresh = <RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={color.line} />;

  if (q.isPending) return <Screen><Loading /></Screen>;
  if (q.error) {
    const notConnected = q.error instanceof ApiError && q.error.status === 0 && q.error.message.startsWith('Falta');
    return (
      <Screen refresh={refresh}>
        <T v="title">Caja</T>
        {notConnected ? (
          <View style={{ gap: space.lg }}>
            <T v="body">Conecta tu planilla para ver cuánto puedes gastar hoy y anotar tus movimientos desde el teléfono.</T>
            <Button label="Conectar planilla" onPress={() => router.push('/ajustes')} />
          </View>
        ) : (
          <ErrorState message={q.error.message} onRetry={() => void q.refetch()} onSettings={() => router.push('/ajustes')} />
        )}
      </Screen>
    );
  }

  const d = q.data;
  const b = d.budget;
  const today = todayIso();
  const cycleStart = d.cycles.at(-1)?.start ?? today;
  const short = b.margin < 0;

  return (
    <Screen refresh={refresh}>
      <T v="label">
        {capitalize(longDate(today))}
      </T>

      <View style={{ gap: space.sm }}>
        <T v="body">Puedes gastar</T>
        <T v="hero" accessibilityLabel={`${money(b.perDay)} al día`} adjustsFontSizeToFit numberOfLines={1}>
          {money(b.perDay)}
        </T>
        <T v="body" style={{ color: color.inkSoft }}>
          al día, por {b.daysLeft} días, hasta el sueldo del {b.nextPayday ? shortDate(b.nextPayday) : '—'}.
        </T>
      </View>

      {b.nextPayday ? <SalaryLine start={cycleStart} today={today} end={b.nextPayday} /> : null}

      <View style={{ flexDirection: 'row' }}>
        <Figure label="Saldo en la cuenta" value={money(b.saldo)} />
        <View style={{ width: 1, backgroundColor: color.rule, marginHorizontal: space.lg }} />
        <Figure label="Tu ritmo normal" value={`${money(b.normalPerDay)}/día`} />
      </View>

      <Notice
        tone={short ? 'short' : 'enough'}
        title={short ? `Gasta ${money(-b.margin)} menos al día` : `Te sobran ${money(b.margin)} al día`}
        body={
          short
            ? 'A tu ritmo normal en compras no llegas al próximo sueldo. Un traspaso grande se come el margen.'
            : 'A tu ritmo normal en compras llegas al próximo sueldo con plata.'
        }
      />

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
    </Screen>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <T v="label">{label}</T>
      <T v="figure" adjustsFontSizeToFit numberOfLines={1}>
        {value}
      </T>
    </View>
  );
}
