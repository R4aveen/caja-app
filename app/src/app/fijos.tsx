import { useState } from 'react';
import { Pressable, Switch, View } from 'react-native';
import { Button, Card, Field, Group, Loading, Notice, Rule, Screen, T, TextLink, webThumb } from '@/components/ui';
import type { FixedExpense } from '@/lib/api';
import { digits, money, shortDate } from '@/lib/format';
import { useDashboard, useSaveFixed } from '@/lib/queries';
import { color, font, space } from '@/lib/theme';

const EMPTY = { name: '', amount: '', day: '', match: '' };

export default function FixedScreen() {
  const q = useDashboard();
  if (!q.data) return <Screen contentStyle={{ paddingTop: space.lg }}><Loading /></Screen>;
  const items = q.data.fixed?.items ?? [];
  // La key reinicia el editor cuando la planilla devuelve una lista distinta.
  return <Editor key={JSON.stringify(items)} initial={items} monthly={q.data.fixed?.monthly ?? 0} pending={q.data.fixed?.pending ?? 0} />;
}

function Editor({ initial, monthly, pending }: { initial: FixedExpense[]; monthly: number; pending: number }) {
  const save = useSaveFixed();
  const [items, setItems] = useState<FixedExpense[]>(initial);
  const [draft, setDraft] = useState(EMPTY);
  const [editing, setEditing] = useState<number | null>(null);
  const [saved, setSaved] = useState(false);
  const dirty = JSON.stringify(items.map(strip)) !== JSON.stringify(initial.map(strip));

  const amount = Number(draft.amount.replace(/\D/g, ''));
  const day = Number(draft.day.replace(/\D/g, ''));
  const errors = {
    day: draft.day && (day < 1 || day > 31) ? 'Del 1 al 31.' : null,
  };
  const ready = draft.name.trim() && amount > 0 && day >= 1 && day <= 31;

  const commitDraft = () => {
    if (!ready) return;
    const next: FixedExpense = { name: draft.name.trim(), amount, day, match: draft.match.trim(), active: true };
    setItems((list) => (editing === null ? [...list, next] : list.map((f, i) => (i === editing ? { ...f, ...next, active: f.active } : f))));
    setDraft(EMPTY);
    setEditing(null);
    setSaved(false);
  };

  const edit = (i: number) => {
    const f = items[i];
    setEditing(i);
    setDraft({ name: f.name, amount: String(f.amount), day: String(f.day), match: f.match });
  };

  const submit = async () => {
    setSaved(false);
    await save.mutateAsync(items.map(strip));
    setSaved(true);
  };

  return (
    <Screen contentStyle={{ paddingTop: space.lg }}>
      <View style={{ flexDirection: 'row', gap: space.md }}>
        <Total label="Al mes" value={money(monthly)} />
        <Total label="Pendiente antes del sueldo" value={money(pending)} tint={pending ? color.short : color.enough} />
      </View>
      <T v="label">
        Lo pendiente se descuenta de lo que puedes gastar al día. Cuando aparece en tus movimientos algo con el &quot;texto que busca&quot;, el gasto se marca pagado solo.
      </T>

      {items.length > 0 && (
        <Group>
          {items.map((f, i) => (
            <View key={f.name + i}>
              {i > 0 && <Rule />}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, opacity: f.active ? 1 : 0.5 }}>
                <View style={{ width: 40, height: 40, borderRadius: 6, borderWidth: 1.5, borderColor: color.edge, backgroundColor: f.paid ? color.enoughSoft : color.violetSoft, alignItems: 'center', justifyContent: 'center' }}>
                  <T style={{ fontFamily: font.display, fontSize: 18, color: f.paid ? color.enough : color.ink }}>{f.paid ? '✓' : f.day}</T>
                </View>
                <Pressable style={{ flex: 1, gap: 2 }} onPress={() => edit(i)} accessibilityRole="button" accessibilityLabel={`Editar ${f.name}`}>
                  <T v="body" numberOfLines={1}>{f.name}</T>
                  <T v="small" numberOfLines={1}>
                    {f.paid ? 'Pagado este ciclo' : f.nextDate ? `Vence el ${shortDate(f.nextDate)}` : `Día ${f.day} de cada mes`}
                    {f.match ? `, busca "${f.match}"` : ''}
                  </T>
                </Pressable>
                <T v="strong" style={{ fontVariant: ['tabular-nums'] }}>{money(f.amount)}</T>
                <Switch
                  value={f.active}
                  onValueChange={(v) => setItems((list) => list.map((x, j) => (j === i ? { ...x, active: v } : x)))}
                  trackColor={{ true: color.line, false: color.sunken }}
                  thumbColor={color.knob}
                  {...webThumb()}
                  accessibilityLabel={`${f.name} activo`}
                />
              </View>
            </View>
          ))}
        </Group>
      )}

      <Card style={{ gap: space.md, padding: space.lg }}>
        <T v="section">{editing === null ? 'Agregar gasto fijo' : `Editar ${items[editing]?.name}`}</T>
        <Field label="Nombre" placeholder="Plan celular" value={draft.name} onChangeText={(t) => setDraft((d) => ({ ...d, name: t }))} maxLength={60} />
        <View style={{ flexDirection: 'row', gap: space.md }}>
          <View style={{ flex: 3 }}>
            <Field label="Monto" placeholder="20.000" keyboardType="number-pad" value={draft.amount ? digits(amount) : ''} onChangeText={(t) => setDraft((d) => ({ ...d, amount: t.replace(/\D/g, '') }))} />
          </View>
          <View style={{ flex: 2 }}>
            <Field label="Día de pago" placeholder="5" keyboardType="number-pad" value={draft.day} onChangeText={(t) => setDraft((d) => ({ ...d, day: t.replace(/\D/g, '').slice(0, 2) }))} error={errors.day} />
          </View>
        </View>
        <Field
          label="Texto que busca (opcional)"
          placeholder="entel"
          autoCapitalize="none"
          value={draft.match}
          onChangeText={(t) => setDraft((d) => ({ ...d, match: t }))}
          hint="Una palabra que aparezca en el movimiento del banco cuando lo pagas."
        />
        <View style={{ flexDirection: 'row', gap: space.lg, alignItems: 'center' }}>
          <View style={{ flex: 1 }}>
            <Button label={editing === null ? 'Agregar a la lista' : 'Listo'} kind="quiet" onPress={commitDraft} disabled={!ready} />
          </View>
          {editing !== null && (
            <TextLink
              label="Quitar"
              onPress={() => {
                setItems((list) => list.filter((_, j) => j !== editing));
                setEditing(null);
                setDraft(EMPTY);
              }}
            />
          )}
        </View>
      </Card>

      {save.error ? <Notice tone="short" title="No se guardó" body={save.error.message} /> : null}
      {saved && !save.isPending ? <Notice tone="enough" title="Gastos fijos guardados" body="Tu máximo diario ya se recalculó." /> : null}
      <Button label="Guardar en la planilla" onPress={submit} loading={save.isPending} disabled={!dirty} />
    </Screen>
  );
}

const strip = (f: FixedExpense): FixedExpense => ({ name: f.name, amount: f.amount, day: f.day, match: f.match, active: f.active });

function Total({ label, value, tint = color.ink }: { label: string; value: string; tint?: string }) {
  return (
    <View style={{ flex: 1 }}>
      <Card style={{ padding: space.md, gap: 2 }}>
        <T v="small">{label}</T>
        <T v="figure" style={{ color: tint, fontSize: 22 }} adjustsFontSizeToFit numberOfLines={1}>{value}</T>
      </Card>
    </View>
  );
}
