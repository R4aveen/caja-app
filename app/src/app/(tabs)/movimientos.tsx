import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { MonthSwitcher } from '@/components/metro';
import { MovementRow } from '@/components/movement-row';
import { Button, Choice, ErrorState, Field, Group, Loading, PageTitle, Rule, Screen, T } from '@/components/ui';
import type { Movement } from '@/lib/api';
import { capitalize, displayName, isProvisional, longDate, money, originOf, repeatParams } from '@/lib/format';
import { exportCsv } from '@/lib/export';
import { useDashboard, useMovements } from '@/lib/queries';
import { color, font, space } from '@/lib/theme';

type Filter = 'todos' | 'gastos' | 'ingresos' | 'internos';

export default function Movements() {
  const p = useLocalSearchParams<{ q?: string; month?: string; n?: string }>();
  // La key reinicia los filtros cuando se llega desde Análisis con otra categoría.
  return <List key={p.n ?? ''} initialSearch={p.q} initialMonth={p.month} />;
}

function List({ initialSearch = '', initialMonth }: { initialSearch?: string; initialMonth?: string }) {
  const [open, setOpen] = useState<number | null>(null);
  const dash = useDashboard();
  const months = dash.data?.months.map((m) => m.month) ?? [];
  const [month, setMonth] = useState<string | undefined>(initialMonth);
  const current = month ?? months.at(-1);
  const q = useMovements(current);
  const [filter, setFilter] = useState<Filter>('todos');
  const [search, setSearch] = useState(initialSearch);
  const [account, setAccount] = useState('todas');
  const used = (dash.data?.accounts ?? []).filter((a) => a.count > 0).map((a) => a.name);

  const groups = useMemo(() => {
    const list = (q.data?.movements ?? []).filter((m) => {
      if (filter === 'gastos' && !m.egreso) return false;
      if (filter === 'ingresos' && !m.ingreso) return false;
      if (filter === 'internos' && !m.internal) return false;
      if (account !== 'todas' && m.account !== account) return false;
      if (!search.trim()) return true;
      const s = search.trim().toLowerCase();
      return displayName(m.description).toLowerCase().includes(s) || m.category.toLowerCase().includes(s);
    });
    const byDay = new Map<string, typeof list>();
    for (const m of list) byDay.set(m.date, [...(byDay.get(m.date) ?? []), m]);
    return [...byDay.entries()];
  }, [q.data, filter, search, account]);

  const order = q.data?.categories ?? [];
  const totalOut = groups.flatMap(([, l]) => l).reduce((s, m) => s + (m.egreso ?? 0), 0);

  return (
    <Screen refresh={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={color.line} />}>
      <PageTitle>Movimientos</PageTitle>

      <MonthSwitcher months={months} value={current} onChange={setMonth} />

      <View style={{ gap: space.md }}>
        <Field label="Buscar" placeholder="Comercio, persona o categoría" value={search} onChangeText={setSearch} autoCorrect={false} />
        <Choice
          options={[
            { value: 'todos', label: 'Todos' },
            { value: 'gastos', label: 'Gastos' },
            { value: 'ingresos', label: 'Ingresos' },
            { value: 'internos', label: 'Entre mis cuentas' },
          ]}
          value={filter}
          onChange={setFilter}
          tint={color.line}
        />
        {used.length > 1 && (
          <Choice options={[{ value: 'todas', label: 'Todas las cuentas' }, ...used.map((a) => ({ value: a, label: a }))]} value={account} onChange={setAccount} tint={color.between} />
        )}
      </View>

      {q.isPending ? (
        <Loading />
      ) : q.error ? (
        <ErrorState message={q.error.message} onRetry={() => void q.refetch()} />
      ) : groups.length === 0 ? (
        <T v="label">{search ? 'Nada calza con esa búsqueda.' : 'No hay movimientos en este mes.'}</T>
      ) : (
        <>
          <T v="label">
            {groups.reduce((n, [, l]) => n + l.length, 0)} movimientos, {money(totalOut)} en gastos
          </T>
          <Button
            label="Exportar lo que ves (CSV)"
            kind="quiet"
            onPress={() => void exportCsv(`caja-${current ?? 'movimientos'}.csv`, groups.flatMap(([, l]) => l)).catch(() => {})}
          />
          {groups.map(([day, list]) => (
            <View key={day} style={{ gap: space.sm }}>
              <T v="label" style={{ fontFamily: font.bodyBold, color: color.ink }}>
                {capitalize(longDate(day))}
              </T>
              <Group>
                {list.map((m, i) => (
                  <View key={`${m.row}-${i}`}>
                    {i > 0 && <Rule />}
                    <MovementRow m={m} order={order} showDate={false} showAccount={used.length > 1} onPress={() => setOpen(open === m.row ? null : m.row)} />
                    {open === m.row && <Detail m={m} />}
                  </View>
                ))}
              </Group>
            </View>
          ))}
        </>
      )}
    </Screen>
  );
}

/** Detalle de un movimiento, con atajo para anotar otro igual. */
function Detail({ m }: { m: Movement }) {
  const repeat = () => router.push({ pathname: '/agregar', params: { ...repeatParams(m), n: String(Date.now()) } });
  return (
    <View style={{ gap: space.sm, paddingBottom: space.md }}>
      <T v="label">{m.description}</T>
      <T v="small">
        {m.category}
        {m.account ? `, en ${m.account}` : ''}
      </T>
      <T v="small">
        {isProvisional(m) ? 'Provisorio' : 'Confirmado'}. {originOf(m)}.
      </T>
      {!m.internal && <Button label="Repetir con fecha de hoy" kind="quiet" onPress={repeat} />}
    </View>
  );
}
