import { router } from 'expo-router';
import { RefreshControl, View } from 'react-native';
import { MovementRow } from '@/components/movement-row';
import { Button, ErrorState, Group, Loading, Notice, Rule, Screen, Section, T } from '@/components/ui';
import { ApiError, type Movement } from '@/lib/api';
import { isProvisional, originOf } from '@/lib/format';
import { useDashboard, useMovements, usePending } from '@/lib/queries';
import { color, space } from '@/lib/theme';

export default function PendingScreen() {
  const pending = usePending();
  const all = useMovements();
  const order = useDashboard().data?.categories ?? [];
  const refetch = () => {
    void pending.refetch();
    void all.refetch();
  };

  const stale = pending.data?.stale ?? [];
  // La API entrega los atrasados; el resto de lo provisorio sale de la lista de movimientos.
  const late = new Set(stale.map((m) => m.row));
  const recent = (all.data?.movements ?? []).filter((m) => isProvisional(m) && !late.has(m.row));
  const error = all.error ?? pending.error;
  const outdated = pending.error instanceof ApiError && pending.error.status === 404;

  return (
    <Screen
      contentStyle={{ paddingTop: space.lg }}
      refresh={<RefreshControl refreshing={pending.isRefetching || all.isRefetching} onRefresh={refetch} tintColor={color.line} />}>
      <T v="label">
        Un movimiento queda provisorio cuando llega por el correo del banco o lo anotas a mano o por Telegram. La cartola lo confirma.
      </T>
      {outdated ? (
        <Notice tone="info" title="Tu servidor todavía no tiene esta lista" body="Vuelve a desplegar la API para verla." />
      ) : error ? (
        <ErrorState message={error.message} onRetry={refetch} />
      ) : pending.isPending || all.isPending ? (
        <Loading />
      ) : (
        <>
          {stale.length > 0 && (
            <Section title="Hace días que no aparecen">
              <T v="label">Llevan 5 días o más sin salir en una cartola. Revisa que no estén repetidos o importa una más nueva.</T>
              <List items={stale} order={order} />
            </Section>
          )}
          {recent.length > 0 && (
            <Section title="Por confirmar">
              <List items={recent} order={order} />
            </Section>
          )}
          {!stale.length && !recent.length && <Notice tone="enough" title="Está todo confirmado" />}
          <Button label="Importar cartola" onPress={() => router.push('/importar')} />
        </>
      )}
    </Screen>
  );
}

function List({ items, order }: { items: Movement[]; order: string[] }) {
  return (
    <Group>
      {items.map((m, i) => (
        <View key={`${m.row}-${i}`}>
          {i > 0 && <Rule />}
          <MovementRow m={m} order={order} showAccount />
          <T v="small" style={{ paddingBottom: space.sm }}>
            {originOf(m)}
          </T>
        </View>
      ))}
    </Group>
  );
}
