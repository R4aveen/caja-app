import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import Animated, { Easing, ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MovementRow } from '@/components/movement-row';
import { WeekBars } from '@/components/charts';
import { Icon, type IconName } from '@/components/icons';
import { PanelBackground, SalaryLinePanel, Skeleton } from '@/components/metro';
import { Button, Card, ErrorState, Field, Group, Notice, Reveal, Rule, Section, T, TextLink } from '@/components/ui';
import { ApiError, loadName, type Dashboard } from '@/lib/api';
import { capitalize, dayStatus, longDate, money, shortDate, todayIso } from '@/lib/format';
import { setPrefs, usePrefs } from '@/lib/prefs';
import { useBankBalance, useDashboard, usePending } from '@/lib/queries';
import { border, color, font, greeting, radius, space } from '@/lib/theme';

export default function Today() {
  const q = useDashboard();
  const pending = usePending();
  const insets = useSafeAreaInsets();
  const [name, setName] = useState('');
  const prefs = usePrefs();
  const d = q.data;

  useEffect(() => {
    loadName().then(setName);
  }, []);

  const day = d ? dayStatus(d) : null;
  const over = !!day && day.left < 0;
  const refresh = () => {
    void q.refetch();
    void pending.refetch();
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: color.concrete }}
      contentContainerStyle={{ paddingBottom: insets.bottom + 120 }}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={refresh} tintColor={color.line} />}>
      <PanelBackground alert={over}>
        <View style={{ paddingTop: insets.top + space.lg, paddingBottom: space.xl, paddingHorizontal: space.xl }}>
          <View style={{ width: '100%', maxWidth: 640, alignSelf: 'center', gap: space.lg }}>
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: space.sm }}>
              <Quick icon={prefs.hideAmounts ? 'eyeOff' : 'eye'} label={prefs.hideAmounts ? 'Mostrar montos' : 'Ocultar montos'} onPress={() => setPrefs({ hideAmounts: !prefs.hideAmounts })} />
              <Quick icon="refresh" label="Actualizar" onPress={refresh} />
              <Quick icon="settings" label="Ajustes" onPress={() => router.push('/ajustes')} />
            </View>
            <View style={{ gap: 2 }}>
              <T v="title" style={{ color: color.panelInk, fontSize: 32, lineHeight: 36 }}>
                {greeting()}
                {name ? `, ${name}` : ''}
              </T>
              <T v="label" style={{ color: color.panelSoft, fontFamily: font.bodyBold }}>
                {capitalize(longDate(d?.today ?? todayIso()))}
              </T>
            </View>
            {d && day ? <Panel d={d} day={day} /> : q.isPending ? <PanelSkeleton /> : null}
          </View>
        </View>
      </PanelBackground>

      <View style={{ width: '100%', maxWidth: 640, alignSelf: 'center', paddingHorizontal: space.xl, paddingTop: space.xl, gap: space.xxl }}>
        {q.error ? <Problem error={q.error} retry={() => void q.refetch()} /> : d ? <Reveal i={1} gap={space.xxl}><Body d={d} /></Reveal> : <BodySkeleton />}
      </View>
    </ScrollView>
  );
}

function Quick({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => ({ width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: radius.field, borderWidth: border, borderColor: color.edge, backgroundColor: pressed ? color.lineSoft : color.surface })}>
      <Icon name={icon} size={20} />
    </Pressable>
  );
}

function mood(left: number, perDay: number) {
  if (left < 0) return 'Hoy te pasaste. Mañana el diario se ajusta solo, tranqui.';
  if (left === perDay) return 'Día limpio por ahora. Cada peso que no gastes hoy se reparte en los que vienen.';
  if (left < perDay * 0.25) return 'Te queda poquito para hoy. Si puedes, déjalo hasta aquí.';
  return 'Vas bien hoy.';
}

function Panel({ d, day }: { d: Dashboard; day: ReturnType<typeof dayStatus> }) {
  const b = d.budget;
  const today = d.today ?? todayIso();
  const { spent: spentToday, allowance, left } = day;
  const share = allowance > 0 ? Math.min(1, spentToday / allowance) : 0;
  const cycleStart = d.cycles.at(-1)?.start ?? today;

  return (
    <>
      <View style={{ gap: 2, paddingTop: space.sm }}>
        <T v="body" style={{ color: color.panelInk, fontFamily: font.bodyBold }}>
          {left >= 0 ? 'Te quedan para hoy' : 'Hoy te pasaste por'}
        </T>
        <T v="hero" style={{ color: left >= 0 ? color.panelInk : color.panelShort }} adjustsFontSizeToFit numberOfLines={1}>
          {money(Math.abs(left))}
        </T>
        <T v="label" style={{ color: color.panelInk }}>
          {mood(left, allowance)}
        </T>
      </View>

      <View style={{ gap: space.sm }} accessible accessibilityLabel={`Hoy llevas ${money(spentToday)} de ${money(allowance)}`}>
        <View style={{ height: 8, borderRadius: 4, backgroundColor: color.panelTrack, overflow: 'hidden' }}>
          <Bar share={share} c={left >= 0 ? color.line : color.short} />
        </View>
        <T v="small" style={{ color: color.panelSoft }}>
          Llevas {money(spentToday)} en compras de tus {money(allowance)} para hoy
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
  // cuenta que se está cuadrando con el banco
  const [squaring, setSquaring] = useState<string | null>(null);

  return (
    <>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
        {b.cycle ? (
          <Stat
            icon="wallet"
            label="Desde el sueldo"
            value={money(b.cycle.left)}
            tint={b.cycle.left < 0 ? color.short : color.ink}
            hint={`Entró ${money(b.cycle.income)} y salió ${money(b.cycle.spent)} desde el ${shortDate(b.cycle.from)}`}
          />
        ) : (
          <Stat icon="wallet" label="Saldo total" value={money(b.saldo)} hint={d.lastMovement ? `Último movimiento ${shortDate(d.lastMovement)}` : undefined} />
        )}
        <Stat
          icon="calendar"
          label="Libre hasta el sueldo"
          value={money(b.available)}
          hint={`${b.daysLeft} ${b.daysLeft === 1 ? 'día' : 'días'}, ${money(b.perWeek)} por semana`}
          tint={color.line}
        />
        <Stat
          icon="bolt"
          label="Tu ritmo diario"
          value={money(b.normalPerDay)}
          hint={b.cycle && b.cycle.days >= 3 ? `En compras, en ${b.cycle.days} días de este sueldo` : b.cushion ? `Con colchón de ${money(b.cushion)}` : undefined}
        />
        <Stat icon="scale" label="Margen diario" value={money(b.margin, { sign: true })} tint={short ? color.short : color.enough} hint={short ? 'Te falta' : 'Te sobra'} />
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

      <Waiting />

      {accounts.length > 1 && (
        <Section title="Tus cuentas">
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {accounts.map((a) => (
              <View key={a.name} style={{ flexGrow: 1, minWidth: '30%' }}>
                <Pressable onPress={() => setSquaring(squaring === a.name ? null : a.name)} accessibilityRole="button" accessibilityLabel={`${a.name}, cuadrar con el banco`}>
                  <Card style={{ padding: space.md, gap: 2, borderColor: squaring === a.name ? color.line : undefined }}>
                    <T v="small">{a.name}</T>
                    <T v="figure" style={{ fontSize: 20, color: a.saldo < 0 ? color.short : color.ink }} adjustsFontSizeToFit numberOfLines={1}>
                      {money(a.saldo)}
                    </T>
                    {a.adjustment ? <T v="small">Cuadrado con el banco el {shortDate(a.adjustment.date)}</T> : null}
                  </Card>
                </Pressable>
              </View>
            ))}
          </View>
          {squaring ? (
            <SquareWithBank key={squaring} account={accounts.find((a) => a.name === squaring)!} onDone={() => setSquaring(null)} />
          ) : (
            <T v="small">Incluye lo que está por confirmar. Si no calza con tu banco, toca la cuenta y anota el saldo que ves allá.</T>
          )}
        </Section>
      )}

      {d.people?.length ? (
        <Section title="Te deben" action={<TextLink label="Detalle" onPress={() => router.push('/personas')} />}>
          <Group>
            {d.people.map((p, i) => (
              <View key={p.person}>
                {i > 0 && <Rule />}
                <View style={{ flexDirection: 'row', paddingVertical: space.md, gap: space.md }}>
                  <T v="body" style={{ flex: 1 }} numberOfLines={1}>
                    {p.person}
                  </T>
                  <T v="strong" style={{ fontVariant: ['tabular-nums'] }}>
                    {money(p.owed)}
                  </T>
                </View>
              </View>
            ))}
          </Group>
        </Section>
      ) : null}

      <Section title="Gastos fijos que vienen" action={<TextLink label={upcoming.length ? 'Administrar' : 'Agregar'} onPress={() => router.push('/fijos')} />}>
        {upcoming.length ? (
          <Group>
            {upcoming.slice(0, 4).map((f, i) => (
              <View key={f.name + i}>
                {i > 0 && <Rule />}
                <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: space.md, gap: space.md }}>
                  <View style={{ width: 46, paddingVertical: 4, alignItems: 'center', backgroundColor: color.violetSoft, borderRadius: radius.field }}>
                    <T v="figure" style={{ fontSize: 22, lineHeight: 24, color: color.ink }}>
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
          <Pressable onPress={() => router.push('/fijos')} accessibilityRole="button">
          <Card bg={color.violetSoft} style={{ padding: space.lg, gap: 4 }}>
            <T v="strong">
              {d.fixed?.items.length ? 'Ya pagaste todos tus gastos fijos de este ciclo' : 'Anota tus gastos fijos'}
            </T>
            <T v="label">
              {d.fixed?.items.length
                ? 'Nada pendiente hasta el próximo sueldo.'
                : 'Arriendo, planes, suscripciones: se descuentan de tu diario hasta que los pagues.'}
            </T>
          </Card>
          </Pressable>
        )}
      </Section>

      {d.week?.length ? (
        <Section title="Esta semana">
          <WeekBars week={d.week} limit={dayStatus(d).allowance} />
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

/** Cuánto falta por confirmar. Solo levanta la voz si hay atrasados. */
function Waiting() {
  const { data } = usePending();
  if (!data?.provisional) return null;
  const late = data.stale.length;
  return (
    <Pressable onPress={() => router.push('/por-confirmar')} accessibilityRole="button">
      <Card style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.lg }}>
        <Icon name="clock" tint={late ? color.short : color.inkSoft} />
        <View style={{ flex: 1, gap: 2 }}>
          <T v="strong">
            {data.provisional} {data.provisional === 1 ? 'movimiento' : 'movimientos'} por confirmar
          </T>
          <T v="small">{late ? `${late} ${late === 1 ? 'lleva' : 'llevan'} 5 días o más sin aparecer en la cartola` : 'Se confirman con la próxima cartola'}</T>
        </View>
        <Icon name="right" size={16} tint={color.inkSoft} />
      </Card>
    </Pressable>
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

function Stat({ icon, label, value, tint = color.ink, hint }: { icon: IconName; label: string; value: string; tint?: string; hint?: string }) {
  return (
    <View style={{ flexBasis: '47%', flexGrow: 1 }}>
      <Card style={{ flexGrow: 1, padding: space.lg, gap: space.xs }}>
        <Icon name={icon} size={24} tint={color.line} />
        <T v="label" style={{ marginTop: space.xs }}>
          {label}
        </T>
        <T v="figure" style={{ color: tint }} adjustsFontSizeToFit numberOfLines={1}>
          {value}
        </T>
        {hint ? <T v="small" numberOfLines={2}>{hint}</T> : null}
      </Card>
    </View>
  );
}

/** Relleno del medidor de hoy: se llena al abrir. */
function Bar({ share, c }: { share: number; c: string }) {
  const p = useSharedValue(0);
  useEffect(() => {
    p.value = withTiming(share, { duration: 800, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System });
  }, [p, share]);
  const a = useAnimatedStyle(() => ({ width: `${p.value * 100}%` }));
  return <Animated.View style={[{ height: '100%', borderRadius: 4, backgroundColor: c }, a]} />;
}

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

type Account = NonNullable<Dashboard['accounts']>[number];

/** Anotas lo que dice el banco y la planilla agrega un ajuste por los movimientos que faltan. */
function SquareWithBank({ account, onDone }: { account: Account; onDone: () => void }) {
  const save = useBankBalance();
  const [text, setText] = useState(account.adjustment ? String(account.adjustment.bank) : '');
  const value = Number(text.replace(/[^\d-]/g, ''));
  const valid = text.trim() !== '' && Number.isFinite(value);
  const diff = valid ? value - account.saldo : 0;
  return (
    <Card style={{ padding: space.md, gap: space.md }}>
      <T v="strong">Cuadrar {account.name} con el banco</T>
      <Field
        label="Saldo que ves hoy en el banco"
        keyboardType="number-pad"
        value={text}
        onChangeText={setText}
        placeholder="150983"
        hint={
          valid && diff
            ? `La planilla dice ${money(account.saldo)}: se agrega un ajuste de ${money(diff)} por movimientos que todavía no llegan. Se borra solo cuando llegue la cartola.`
            : valid
              ? 'Ya calza con la planilla.'
              : undefined
        }
      />
      {save.error ? <Notice tone="short" title="No se pudo" body={save.error.message} /> : null}
      <Button label="Cuadrar" disabled={!valid} loading={save.isPending} onPress={() => save.mutate({ account: account.name, balance: value }, { onSuccess: onDone })} />
      <Button label="Cancelar" kind="quiet" onPress={onDone} />
    </Card>
  );
}
