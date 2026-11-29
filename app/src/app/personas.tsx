import { RefreshControl, View } from 'react-native';
import { ErrorState, Group, Loading, Notice, Rule, Screen, Section, T } from '@/components/ui';
import { displayName, money, shortDate } from '@/lib/format';
import { usePeople } from '@/lib/queries';
import { color, space } from '@/lib/theme';

const KIND = { prestado: 'Le prestaste', compartido: 'Su parte de un gasto compartido', devuelto: 'Te devolvió' } as const;

/** Quién te debe: préstamos y partes ajenas de gastos compartidos, menos lo que te devolvieron. */
export default function PeopleScreen() {
  const q = usePeople();
  const people = q.data?.people ?? [];
  return (
    <Screen contentStyle={{ paddingTop: space.lg }} refresh={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={color.line} />}>
      <T v="label">
        En Movimientos, abre un traspaso y márcalo como préstamo o compartido. Lo que esa persona te transfiera después se descuenta solo de lo que te debe y no cuenta como ingreso.
      </T>
      {q.error ? (
        <ErrorState message={q.error.message} onRetry={() => void q.refetch()} />
      ) : q.isPending ? (
        <Loading />
      ) : !people.length ? (
        <Notice tone="info" title="Nadie te debe" body="Cuando marques un préstamo o un gasto compartido, aparece aquí." />
      ) : (
        people.map((p) => (
          <Section key={p.person} title={p.person}>
            <T v="label">
              {p.owed ? `Te debe ${money(p.owed)}.` : 'Está al día.'} Le prestaste {money(p.lent)} en total y te ha devuelto {money(p.repaid)}.
            </T>
            <Group>
              {p.items
                .slice()
                .reverse()
                .map((it, i) => (
                  <View key={`${it.date}-${i}`}>
                    {i > 0 && <Rule />}
                    <View style={{ flexDirection: 'row', gap: space.md, paddingVertical: space.md }}>
                      <View style={{ flex: 1, gap: 2 }}>
                        <T v="body" numberOfLines={1}>
                          {displayName(it.description)}
                        </T>
                        <T v="small">
                          {KIND[it.kind]}, {shortDate(it.date)}
                        </T>
                      </View>
                      <T v="strong" style={{ fontVariant: ['tabular-nums'], color: it.kind === 'devuelto' ? color.enough : color.ink }}>
                        {it.kind === 'devuelto' ? '+' : ''}
                        {money(it.amount)}
                      </T>
                    </View>
                  </View>
                ))}
            </Group>
          </Section>
        ))
      )}
    </Screen>
  );
}
