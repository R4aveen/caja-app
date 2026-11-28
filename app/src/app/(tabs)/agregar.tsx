import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { Bullet } from '@/components/metro';
import { Button, Choice, Field, Group, Notice, Screen, T, TextLink } from '@/components/ui';
import {
  addDays,
  categorize,
  money,
  parseChileanDate,
  previewDescription,
  shortDate,
  todayIso,
  type Kind,
} from '@/lib/format';
import { useAddMovements, useDashboard, useMovements } from '@/lib/queries';
import { color, font, radius, size, space } from '@/lib/theme';

type Direction = 'egreso' | 'ingreso';
type When = 'hoy' | 'ayer' | 'otra';

const KINDS: Record<Direction, { value: Kind; label: string; placeholder: string; field: string }[]> = {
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

export default function AddMovement() {
  const dash = useDashboard();
  const all = useMovements();
  const save = useAddMovements();

  const [direction, setDirection] = useState<Direction>('egreso');
  const [kind, setKind] = useState<Kind>('pago');
  const [amountText, setAmountText] = useState('');
  const [name, setName] = useState('');
  const [when, setWhen] = useState<When>('hoy');
  const [dateText, setDateText] = useState('');
  const [saved, setSaved] = useState<string | null>(null);

  const kindInfo = KINDS[direction].find((k) => k.value === kind) ?? KINDS[direction][0];
  const amount = Number(amountText.replace(/\D/g, '')) || 0;
  const date = when === 'hoy' ? todayIso() : when === 'ayer' ? addDays(todayIso(), -1) : parseChileanDate(dateText);
  const description = previewDescription(kindInfo.value, name);
  const category = categorize(description, direction === 'ingreso', dash.data?.rules ?? []);
  const order = dash.data?.categories ?? [];
  const perDay = dash.data?.budget.perDay ?? 0;

  // Nombres que más usas para este tipo, para tocarlos en vez de escribirlos.
  const suggestions = (() => {
    const prefix = { pago: 'Pago:', traspaso_a: 'Traspaso A:', traspaso_de: 'Traspaso De:' }[kindInfo.value as 'pago'];
    if (!prefix) return [];
    const counts = new Map<string, number>();
    for (const m of all.data?.movements ?? []) {
      if (!m.description.startsWith(prefix) || m.description.includes('Sueldos')) continue;
      const n = m.description.slice(prefix.length);
      counts.set(n, (counts.get(n) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([n]) => n);
  })();

  const nameRequired = kindInfo.value !== 'sueldo';
  const errors = {
    amount: amountText && amount <= 0 ? 'Escribe un monto mayor a cero.' : null,
    date: when === 'otra' && dateText && !date ? 'Escribe la fecha como 28/11/2026.' : null,
  };
  const ready = amount > 0 && !!date && (!nameRequired || name.trim().length > 0);

  const changeDirection = (d: Direction) => {
    setDirection(d);
    setKind(KINDS[d][0].value);
    setName('');
  };

  const submit = async () => {
    if (!ready || !date) return;
    try {
      await save.mutateAsync([{ date, kind: kindInfo.value, name, amount }]);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setSaved(`${money(amount)} en ${description}, ${shortDate(date)}.`);
      setAmountText('');
      setName('');
    } catch {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    }
  };

  const overBudget = direction === 'egreso' && perDay > 0 && amount > perDay;

  return (
    <Screen>
      <T v="title">Agregar</T>

      <Choice
        options={[
          { value: 'egreso', label: 'Gasto' },
          { value: 'ingreso', label: 'Ingreso' },
        ]}
        value={direction}
        onChange={changeDirection}
        tint={direction === 'egreso' ? color.ink : color.enough}
      />

      <View style={{ gap: space.xs }}>
        <T v="label">Monto</T>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.sm }}>
          <T v="hero" style={{ fontSize: 56, lineHeight: 60, color: amount ? color.ink : color.inkFaint }}>
            $
          </T>
          <TextInput
            value={amount ? money(amount).replace('$ ', '') : amountText}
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
              accessibilityLabel={`Sumar ${money(v)}`}
              style={({ pressed }) => ({ paddingVertical: 8, paddingHorizontal: space.md, borderRadius: radius.pill, backgroundColor: pressed ? color.track : color.surface })}>
              <T v="label" style={{ color: color.line, fontFamily: font.bodyBold }}>+{money(v).replace('$ ', '')}</T>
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

      <View style={{ gap: space.sm }}>
        <T v="label">Tipo</T>
        <Choice options={KINDS[direction].map((k) => ({ value: k.value, label: k.label }))} value={kindInfo.value} onChange={setKind} />
      </View>

      <View style={{ gap: space.sm }}>
        <Field label={kindInfo.field} placeholder={kindInfo.placeholder} value={name} onChangeText={setName} autoCapitalize="words" autoCorrect={false} maxLength={80} returnKeyType="done" />
        {suggestions.length > 0 && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {suggestions.map((s) => (
              <Pressable key={s} onPress={() => setName(s)} style={{ paddingVertical: 6, paddingHorizontal: space.md, borderRadius: radius.pill, backgroundColor: color.surface }} accessibilityRole="button" accessibilityLabel={`Usar ${s}`}>
                <T v="small" style={{ color: color.ink, fontSize: size.sm }}>{s}</T>
              </Pressable>
            ))}
          </View>
        )}
      </View>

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
          tint={color.ink}
        />
        {when === 'otra' && (
          <Field label="Día" placeholder="28/11/2026" value={dateText} onChangeText={setDateText} keyboardType="numbers-and-punctuation" error={errors.date} />
        )}
      </View>

      <Group style={{ paddingVertical: space.md, gap: space.xs }}>
        <T v="small">Se guarda en la planilla como</T>
        <T v="strong">{name || !nameRequired ? description : '—'}</T>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <Bullet category={category} order={order} s={22} />
          <T v="label">{category}</T>
        </View>
      </Group>

      {save.error ? <Notice tone="short" title="No se guardó" body={save.error.message} /> : null}
      {saved && !save.isPending ? <Notice tone="enough" title="Movimiento guardado" body={saved} /> : null}

      <Button label="Guardar movimiento" onPress={submit} loading={save.isPending} disabled={!ready} />
      <View style={{ alignItems: 'center' }}>
        <TextLink label="Importar la cartola del banco" onPress={() => router.push('/importar')} />
      </View>
    </Screen>
  );
}
