import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Button, Choice, Field, Group, Notice, PageTitle, Rule, Screen, Section, T, TextLink, Toggle } from '@/components/ui';
import { router } from 'expo-router';
import { ACCOUNTS, api, clearConnection, loadConnection, loadName, saveConnection, saveName, type Settings } from '@/lib/api';
import { money } from '@/lib/format';
import { setPrefs, usePrefs } from '@/lib/prefs';
import { useDashboard, useSaveSettings } from '@/lib/queries';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { space } from '@/lib/theme';

export default function SettingsScreen() {
  const qc = useQueryClient();
  const [url, setUrl] = useState('');
  const [key, setKey] = useState('');
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    loadConnection().then((c) => {
      if (c) {
        setUrl(c.url);
        setKey(c.key);
      }
    });
  }, []);

  const connect = async () => {
    setTesting(true);
    setResult(null);
    try {
      const conn = { url: url.trim().replace(/\/+$/, ''), key: key.trim() };
      const d = await api.test(conn);
      await saveConnection(conn);
      setResult({ ok: true, text: `Conectado. Saldo ${money(d.saldo)}, último movimiento ${d.lastMovement ?? 'sin datos'}.` });
      qc.invalidateQueries();
    } catch (e) {
      setResult({ ok: false, text: (e as Error).message });
    } finally {
      setTesting(false);
    }
  };

  const disconnect = async () => {
    await clearConnection();
    setUrl('');
    setKey('');
    setResult({ ok: true, text: 'Se borró la URL y la clave de este dispositivo.' });
    qc.resetQueries();
  };

  return (
    <Screen>
      <PageTitle>Ajustes</PageTitle>

      <Appearance />

      <Preferences />

      <Section title="Conexión con la planilla">
        <T v="label">Pega la URL de tu API en Vercel y la clave que pusiste en APP_API_KEY. En el teléfono la clave queda cifrada; en la web se guarda en este navegador.</T>
        <Field label="URL de la API" placeholder="https://caja-api.vercel.app" value={url} onChangeText={setUrl} autoCapitalize="none" autoCorrect={false} keyboardType="url" />
        <Field label="Clave" placeholder="La clave de APP_API_KEY" value={key} onChangeText={setKey} autoCapitalize="none" autoCorrect={false} secureTextEntry />
        {result ? <Notice tone={result.ok ? 'enough' : 'short'} title={result.ok ? 'Listo' : 'No se pudo conectar'} body={result.text} /> : null}
        <Button label="Guardar y probar conexión" onPress={connect} loading={testing} disabled={!url.trim() || !key.trim()} />
        {url || key ? <TextLink label="Desconectar este dispositivo" onPress={() => void disconnect()} /> : null}
      </Section>

      <Automatic />

      <Section title="Gastos fijos" action={<TextLink label="Abrir" onPress={() => router.push('/fijos')} />}>
        <T v="label">Arriendo, planes y suscripciones. Lo que vence antes del próximo sueldo se descuenta de tu diario.</T>
      </Section>

      <Budget />

      <Transfers />

      <Me />
    </Screen>
  );
}

function Appearance() {
  const prefs = usePrefs();
  return (
    <Section title="Apariencia">
      <Group style={{ paddingVertical: space.lg, gap: space.md }}>
        <T v="label">Tema</T>
        <Choice
          options={[
            { value: 'system', label: 'Como el sistema' },
            { value: 'light', label: 'Claro' },
            { value: 'dark', label: 'Oscuro' },
          ]}
          value={prefs.theme}
          onChange={(theme) => setPrefs({ theme })}
        />
        <T v="label">Color destacado</T>
        <Choice
          options={[
            { value: 'aqua', label: 'Verde agua' },
            { value: 'violeta', label: 'Violeta' },
          ]}
          value={prefs.accent}
          onChange={(accent) => setPrefs({ accent })}
        />
      </Group>
    </Section>
  );
}

function Preferences() {
  const prefs = usePrefs();
  return (
    <Section title="Preferencias">
      <Group>
        <Toggle label="Ocultar montos" hint="Para mirar la app con gente al lado." value={prefs.hideAmounts} onChange={(hideAmounts) => setPrefs({ hideAmounts })} />
        <Rule />
        <Toggle label="Animaciones" value={prefs.motion} onChange={(motion) => setPrefs({ motion })} />
        <Rule />
        <Toggle label="Vibración al guardar" hint="Solo en el teléfono." value={prefs.haptics} onChange={(haptics) => setPrefs({ haptics })} />
      </Group>
      <T v="label">Cuenta que viene elegida al anotar o importar</T>
      <Choice options={ACCOUNTS.map((a) => ({ value: a, label: a }))} value={prefs.account} onChange={(account) => setPrefs({ account })} />
    </Section>
  );
}

function Automatic() {
  return (
    <Section title="Lo que entra solo" action={<TextLink label="Por confirmar" onPress={() => router.push('/por-confirmar')} />}>
      <Group style={{ paddingVertical: space.md, gap: space.md }}>
        <T v="label">Los avisos por correo del Banco de Chile y BancoEstado se anotan solos, como provisorios, si tienes instalado el Apps Script.</T>
        <T v="label">Las cartolas del Banco de Chile y BancoEstado que llegan a tu correo se importan solas: confirman lo provisorio, emparejan los traspasos y te avisan si el saldo cuadra con el banco. Tenpo entra solo con la cartola que importes tú.</T>
        <T v="label">Si configuraste el bot de Telegram, avisa cada gasto y manda un resumen a las 8. Responde /hoy, /gasto y /pendientes.</T>
      </Group>
    </Section>
  );
}

function Transfers() {
  const qc = useQueryClient();
  const pair = useMutation({ mutationFn: api.pair, onSuccess: () => qc.invalidateQueries() });
  return (
    <Section title="Traspasos entre mis cuentas">
      <T v="label">Busca en la planilla salidas y entradas que calzan entre tus cuentas, para que no cuenten como gasto ni ingreso. Ya se hace solo al anotar, importar o llegar un correo. Modifica la planilla.</T>
      {pair.error ? <Notice tone="short" title="No se pudo emparejar" body={pair.error.message} /> : null}
      {pair.data ? <Notice tone="enough" title={pair.data.paired ? `Traspasos emparejados: ${pair.data.paired}` : 'No había traspasos por emparejar'} /> : null}
      <Button label="Emparejar traspasos" kind="quiet" onPress={() => pair.mutate()} loading={pair.isPending} />
    </Section>
  );
}

function Budget() {
  const q = useDashboard();
  if (!q.data) return null;
  const s = q.data.settings;
  // La key reinicia el formulario cuando la planilla devuelve otros valores.
  return <BudgetForm key={`${s.cushion}-${s.cut}-${s.antThreshold}-${s.postPaydayDays}`} initial={s} />;
}

function BudgetForm({ initial }: { initial: Settings }) {
  const save = useSaveSettings();
  const [form, setForm] = useState({
    cushion: String(initial.cushion),
    cut: String(Math.round(initial.cut * 100)),
    ant: String(initial.antThreshold),
    days: String(initial.postPaydayDays),
  });
  const [done, setDone] = useState(false);

  const n = (t: string) => Number(t.replace(/\D/g, ''));
  const cut = n(form.cut);
  const days = n(form.days);
  const errors = {
    cut: form.cut && cut > 90 ? 'Máximo 90%.' : null,
    days: form.days && (days < 1 || days > 15) ? 'Entre 1 y 15 días.' : null,
  };

  const submit = async () => {
    setDone(false);
    await save.mutateAsync({ cushion: n(form.cushion), cut: cut / 100, antThreshold: n(form.ant) || 5000, postPaydayDays: days || 3 });
    setDone(true);
  };

  const set = (k: keyof typeof form) => (t: string) => setForm((f) => ({ ...f, [k]: t.replace(/\D/g, '') }));

  return (
    <Section title="Presupuesto">
      <T v="label">Estos valores son los mismos de la pestaña Resumen de la planilla. Si los cambias aquí, cambian allá.</T>
      <Field label="Colchón que quieres guardar ($)" value={form.cushion} onChangeText={set('cushion')} keyboardType="number-pad" hint="Se descuenta antes de calcular cuánto puedes gastar al día." />
      <Field label="Recorte para la proyección (%)" value={form.cut} onChangeText={set('cut')} keyboardType="number-pad" error={errors.cut} />
      <View style={{ flexDirection: 'row', gap: space.md }}>
        <View style={{ flex: 1 }}>
          <Field label="Gasto hormiga bajo ($)" value={form.ant} onChangeText={set('ant')} keyboardType="number-pad" />
        </View>
        <View style={{ flex: 1 }}>
          <Field label="Días post sueldo" value={form.days} onChangeText={set('days')} keyboardType="number-pad" error={errors.days} />
        </View>
      </View>
      {save.error ? <Notice tone="short" title="No se guardó" body={save.error.message} /> : null}
      {done && !save.isPending ? <Notice tone="enough" title="Presupuesto guardado" body="La planilla ya recalculó todo." /> : null}
      <Button label="Guardar presupuesto" onPress={submit} loading={save.isPending} disabled={!!errors.cut || !!errors.days} />
    </Section>
  );
}

function Me() {
  const [name, setName] = useState('');
  const [done, setDone] = useState(false);
  useEffect(() => {
    loadName().then(setName);
  }, []);
  return (
    <Section title="Tú">
      <Field
        label="¿Cómo te llamo?"
        placeholder="Tu nombre"
        value={name}
        onChangeText={(t) => {
          setName(t);
          setDone(false);
        }}
        maxLength={30}
        hint="Solo se guarda en este teléfono, para saludarte en Hoy."
      />
      {done ? <Notice tone="enough" title="Listo" /> : null}
      <Button
        label="Guardar nombre"
        kind="quiet"
        onPress={async () => {
          await saveName(name);
          setDone(true);
        }}
      />
    </Section>
  );
}
