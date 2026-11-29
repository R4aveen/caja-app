import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { Bullet } from '@/components/metro';
import { Button, Choice, Field, Group, Notice, PageTitle, Screen, T, TextLink } from '@/components/ui';
import {
  addDays,
  categorize,
  dayStatus,
  digits,
  displayName,
  findSimilar,
  money,
  parseChileanDate,
  previewDescription,
  shortDate,
  todayIso,
  type Kind,
} from '@/lib/format';
import { ACCOUNTS } from '@/lib/api';
import { buzz, usePrefs } from '@/lib/prefs';
import { useAddMovements, useDashboard, useMovements } from '@/lib/queries';
import { color, font, radius, size, space } from '@/lib/theme';

type Direction = 'egreso' | 'ingreso' | 'interno';
type When = 'hoy' | 'ayer' | 'otra';

const KINDS: Record<Exclude<Direction, 'interno'>, { value: Kind; label: string; placeholder: string; field: string }[]> = {
  egreso: [
    { value: 'pago', label: 'Compra o pago', placeholder: 'Jumbo Puente Alto', field: 'Comercio' },
    { value: 'traspaso_a', label: 'Traspaso a alguien', placeholder: 'Luna Barrientos', field: 'Persona' },
    { value: 'otro_egreso', label: 'Otro gasto', placeholder: 'Comisión del banco', field: 'Descripción' },
  ],
  ingreso: [
    { value: 'sueldo', label: 'Sueldo', placeholder: '0964650004', field: 'Número de la empresa (opcional)' },
    { value: 'traspaso_de', label: 'Me transfirieron', placeholder: 'Francisca Ulloa', field: 'Persona' },
    { value: 'otro_ingreso', label: 'Otro ingreso', placeholder: 'Venta de la bici', field: 'Descripción' },
  ],
};

type Prefill = { kind?: Kind; direction?: Direction; name?: string; amount?: string; account?: string; n?: string };

export default function AddMovement() {
  const p = useLocalSearchParams<Prefill>();
  // La key rellena el formulario de nuevo cada vez que se pide "repetir".
  return <Form key={p.n ?? ''} initial={p} />;
}

function Form({ initial }: { initial: Prefill }) {
  const dash = useDashboard();
  const all = useMovements();
  const save = useAddMovements();

  const [direction, setDirection] = useState<Direction>(initial.direction ?? 'egreso');
  const [kind, setKind] = useState<Kind>(initial.kind ?? 'pago');
  const [amountText, setAmountText] = useState(initial.amount ?? '');
  const [name, setName] = useState(initial.name ?? '');
  const [when, setWhen] = useState<When>('hoy');
  const [dateText, setDateText] = useState('');
  const [saved, setSaved] = useState<string | null>(null);
  const preferred = usePrefs().account;
  const [account, setAccount] = useState(initial.account && ACCOUNTS.includes(initial.account) ? initial.account : preferred);
  const [toAccount, setToAccount] = useState(ACCOUNTS.find((a) => a !== preferred) ?? ACCOUNTS[1]);

  const internal = direction === 'interno';
  const kinds = KINDS[internal ? 'egreso' : direction];
  const kindInfo = kinds.find((k) => k.value === kind) ?? kinds[0];
  const amount = Number(amountText.replace(/\D/g, '')) || 0;
  const date = when === 'hoy' ? todayIso() : when === 'ayer' ? addDays(todayIso(), -1) : parseChileanDate(dateText);
  const description = internal ? `De ${account} a ${toAccount}` : previewDescription(kindInfo.value, name);
  const category = internal ? 'Entre mis cuentas' : categorize(description, direction === 'ingreso', dash.data?.rules ?? []);
  const order = dash.data?.categories ?? [];
  const today = dash.data ? dayStatus(dash.data) : null;
  const perDay = today?.allowance ?? 0;

  // Nombres que más usas para este tipo, para tocarlos en vez de escribirlos.
  const suggestions = (() => {
    const prefix = { pago: 'Pago:', traspaso_a: 'Traspaso A:', traspaso_de: 'Traspaso De:' }[kindInfo.value as 'pago'];
    if (!prefix) return [];
    const counts = new Map<string, number>();
    for (const m of all.data?.movements ?? []) {
      if (m.internal || !m.description.startsWith(prefix) || m.description.includes('Sueldos')) continue;
      const n = m.description.slice(prefix.length);
      counts.set(n, (counts.get(n) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([n]) => n);
  })();

  const nameRequired = !internal && kindInfo.value !== 'sueldo';
  const errors = {
    amount: amountText && amount <= 0 ? 'Escribe un monto mayor a cero.' : null,
    date: when === 'otra' && dateText && !date ? 'Escribe la fecha como 28/11/2026.' : null,
  };
  const sameAccount = internal && account === toAccount;
  const ready = amount > 0 && !!date && (!nameRequired || name.trim().length > 0) && !sameAccount;

  const changeDirection = (d: Direction) => {
    setDirection(d);
    setKind(KINDS[d === 'interno' ? 'egreso' : d][0].value);
    setName('');
  };

  // Los correos del banco entran solos: avisa antes de anotar algo que quizás ya está.
  const similar =
    amount > 0 && date
      ? findSimilar(all.data?.movements ?? [], { date, account, signed: direction === 'ingreso' ? amount : -amount })
      : undefined;

  const submit = async () => {
    if (!ready || !date) return;
    try {
      await save.mutateAsync([
        internal ? { date, kind: 'interno', name: '', amount, account, toAccount } : { date, kind: kindInfo.value, name, amount, account },
      ]);
      buzz(true);
      setSaved(internal ? `${money(amount)} de ${account} a ${toAccount}, ${shortDate(date)}.` : `${money(amount)} en ${description}, ${shortDate(date)}.`);
      setAmountText('');
      setName('');
    } catch {
      buzz(false);
    }
  };

  const overBudget = direction === 'egreso' && perDay > 0 && amount > perDay;
  const fresh = saved && !save.isPending;

  return (
    <Screen>
      <PageTitle>Agregar</PageTitle>

      <Choice
        options={[
          { value: 'egreso', label: 'Gasto' },
          { value: 'ingreso', label: 'Ingreso' },
          { value: 'interno', label: 'Entre mis cuentas' },
        ]}
        value={direction}
        onChange={changeDirection}
        tint={direction === 'egreso' ? color.line : direction === 'ingreso' ? color.enough : color.between}
      />

      <View style={{ gap: space.xs }}>
        <T v="label">Monto</T>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.sm }}>
          <T v="hero" style={{ fontSize: 56, lineHeight: 60, color: amount ? color.ink : color.inkFaint }}>
            $
          </T>
          <TextInput
            value={amount ? digits(amount) : amountText}
            onChangeText={(t) => setAmountText(t.replace(/\D/g, ''))}
            keyboardType="number-pad"
            placeholder="0"
            placeholderTextColor={color.inkFaint}
            accessibilityLabel="Monto en pesos"
            style={{ flex: 1, fontFamily: font.display, fontSize: 56, color: color.ink, padding: 0 }}
          />
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {[1000, 2000, 5000, 10000, 20000].map((v) => (
            <Pressable
              key={v}
              onPress={() => setAmountText(String(amount + v))}
              accessibilityRole="button"
              accessibilityLabel={`Sumar ${digits(v)} pesos`}
              style={({ pressed }) => ({ paddingVertical: 8, paddingHorizontal: space.md, borderRadius: radius.pill, borderWidth: 1, borderColor: color.edge, backgroundColor: pressed ? color.track : color.surface, transform: [{ scale: pressed ? 0.94 : 1 }] })}>
              <T v="label" style={{ color: color.line, fontFamily: font.bodyBold }}>+{digits(v)}</T>
            </Pressable>
          ))}
          {amount > 0 && (
            <Pressable onPress={() => setAmountText('')} accessibilityRole="button" style={{ paddingVertical: 8, paddingHorizontal: space.md }}>
              <T v="label">Borrar</T>
            </Pressable>
          )}
        </View>
        {errors.amount ? <T v="small" style={{ color: color.short }}>{errors.amount}</T> : null}
        {overBudget ? (
          <T v="small" style={{ color: color.short }}>
            Es más que tu máximo diario de {money(perDay)}. Los próximos días te quedará menos.
          </T>
        ) : null}
      </View>

      {internal ? (
        <View style={{ gap: space.md }}>
          <View style={{ gap: space.sm }}>
            <T v="label">Sale de</T>
            <Choice options={ACCOUNTS.map((a) => ({ value: a, label: a }))} value={account} onChange={setAccount} tint={color.between} />
          </View>
          <View style={{ gap: space.sm }}>
            <T v="label">Llega a</T>
            <Choice options={ACCOUNTS.map((a) => ({ value: a, label: a }))} value={toAccount} onChange={setToAccount} tint={color.between} />
          </View>
          {sameAccount ? <T v="small" style={{ color: color.short }}>Elige dos cuentas distintas.</T> : null}
          <T v="small">Se anotan las dos patas del traspaso y no cuenta como gasto ni ingreso. Si después importas la cartola de la otra cuenta, no se duplica.</T>
        </View>
      ) : (
        <>
          <View style={{ gap: space.sm }}>
            <T v="label">Tipo</T>
            <Choice options={kinds.map((k) => ({ value: k.value, label: k.label }))} value={kindInfo.value} onChange={setKind} tint={color.violet} />
          </View>

          <View style={{ gap: space.sm }}>
            <Field label={kindInfo.field} placeholder={kindInfo.placeholder} value={name} onChangeText={setName} autoCapitalize="words" autoCorrect={false} maxLength={80} returnKeyType="done" />
            {suggestions.length > 0 && (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                {suggestions.map((s) => (
                  <Pressable key={s} onPress={() => setName(s)} style={({ pressed }) => ({ paddingVertical: 6, paddingHorizontal: space.md, borderRadius: radius.pill, borderWidth: 1, borderColor: color.edge, backgroundColor: pressed ? color.violetSoft : color.surface })} accessibilityRole="button" accessibilityLabel={`Usar ${s}`}>
                    <T v="small" style={{ color: color.ink, fontSize: size.sm }}>{s}</T>
                  </Pressable>
                ))}
              </View>
            )}
          </View>

          <View style={{ gap: space.sm }}>
            <T v="label">Cuenta</T>
            <Choice options={ACCOUNTS.map((a) => ({ value: a, label: a }))} value={account} onChange={setAccount} tint={color.line} />
          </View>
        </>
      )}

      <View style={{ gap: space.sm }}>
        <T v="label">Fecha</T>
        <Choice
          options={[
            { value: 'hoy', label: 'Hoy' },
            { value: 'ayer', label: 'Ayer' },
            { value: 'otra', label: 'Otro día' },
          ]}
          value={when}
          onChange={setWhen}
          tint={color.line}
        />
        {when === 'otra' && (
          <Field label="Día" placeholder="28/11/2026" value={dateText} onChangeText={setDateText} keyboardType="numbers-and-punctuation" error={errors.date} />
        )}
      </View>

      <Group style={{ paddingVertical: space.md, gap: space.xs }}>
        <T v="small">{internal ? 'Se guarda como un traspaso entre tus cuentas' : `Se guarda en ${account} como`}</T>
        <T v="strong">{name || !nameRequired ? description : '—'}</T>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <Bullet category={category} order={order} s={28} />
          <T v="label">{category}</T>
        </View>
      </Group>

      {similar && !save.isPending ? (
        <Notice
          tone="info"
          title="Puede que ya esté anotado"
          body={`En ${similar.account} hay ${money(amount)} el ${shortDate(similar.date)}: ${displayName(similar.description)}. Si es el mismo, no lo guardes de nuevo.`}
        />
      ) : null}
      {save.error ? <Notice tone="short" title="No se guardó" body={save.error.message} /> : null}
      {fresh ? <Notice tone="enough" title="Movimiento guardado" body={`${saved} Queda provisorio hasta que aparezca en la cartola.`} /> : null}

      <Button label="Guardar movimiento" onPress={submit} loading={save.isPending} disabled={!ready} />
      <View style={{ alignItems: 'center' }}>
        <TextLink label="Importar la cartola del banco" onPress={() => router.push('/importar')} />
      </View>
    </Screen>
  );
}
