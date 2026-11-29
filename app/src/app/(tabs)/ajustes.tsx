import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Button, Choice, Field, Group, Notice, PageTitle, Rule, Screen, Section, T, TextLink, Toggle } from '@/components/ui';
import { router } from 'expo-router';
import { ACCOUNTS, api, clearConnection, type EmailRun, type GmailAction, loadConnection, loadName, saveConnection, saveName, type Settings } from '@/lib/api';
import { money } from '@/lib/format';
import { setPrefs, usePrefs } from '@/lib/prefs';
import { useDashboard, useSaveSettings } from '@/lib/queries';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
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
  const qc = useQueryClient();
  const status = useQuery({
    queryKey: ['gmail'],
    queryFn: api.gmailStatus,
    staleTime: 30_000,
    retry: false,
    // mientras importa cartolas en segundo plano, se mira el avance cada 3 segundos
    refetchInterval: (q) => (q.state.data?.job ? 3000 : false),
  });
  const run = useMutation({
    mutationFn: (v: { action: GmailAction; desde?: string; account?: string }) => api.gmail(v.action, v.desde, v.account),
    onSuccess: () => qc.invalidateQueries(),
  });
  // cuando termina un trabajo en segundo plano, la planilla cambió: se recarga todo
  const jobKind = status.data?.job?.kind ?? null;
  const [lastJob, setLastJob] = useState<string | null>(null);
  if (jobKind !== lastJob) {
    if (lastJob && !jobKind) qc.invalidateQueries();
    setLastJob(jobKind);
  }
  // rehacer borra filas: pide un segundo toque
  const [sure, setSure] = useState(false);
  const busy = run.isPending ? run.variables?.action : null;
  const s = status.data;
  const installed = !!s?.triggers.includes('revisarCorreos');

  return (
    <Section title="Lo que entra solo" action={<TextLink label="Por confirmar" onPress={() => router.push('/por-confirmar')} />}>
      <Group style={{ paddingVertical: space.md, gap: space.md }}>
        <T v="label">Los avisos por correo del Banco de Chile y BancoEstado se anotan solos como provisorios, y las cartolas que llegan al correo se importan solas: confirman lo provisorio, emparejan los traspasos y te avisan si el saldo cuadra con el banco. Tenpo entra solo con la cartola que importes tú.</T>
        <T v="label">Si configuraste el bot de Telegram, avisa cada gasto y manda un resumen a las 8. Responde /hoy, /gasto y /pendientes.</T>
      </Group>

      {status.isError ? (
        <Notice tone="info" title="El script de Gmail no responde" body={status.error.message} />
      ) : s ? (
        <T v="label">
          {installed ? 'Revisa tus correos cada 5 minutos.' : 'El script no tiene la revisión automática instalada: ejecuta "instalar" una vez en script.google.com.'}
          {s.lastCheck ? ` Última revisión ${ago(s.lastCheck)}.` : ''}
          {s.revisar?.at && s.revisar.emails?.added ? ` La última vez que llegó algo (${ago(s.revisar.at)}) anotó ${s.revisar.emails.added}.` : ''}
        </T>
      ) : null}

      {run.error ? <Notice tone="short" title="No se pudo" body={run.error.message} /> : null}
      {s?.job ? (
        <Notice
          tone="info"
          title={s.job.kind === 'rehacer' ? 'Rehaciendo BancoEstado' : 'Importando cartolas'}
          body={
            s.job.step === 'rebuild'
              ? 'Borrando lo que vino de cartolas…'
              : `Van ${s.job.done}${s.job.total ? ` de ${s.job.total}` : ''} cartolas. Puedes salir de la app: sigue sola.`
          }
        />
      ) : run.data?.started || run.data?.busy ? (
        s?.cartolas ? <RunResult r={s.cartolas} /> : null
      ) : run.data ? (
        <RunResult r={run.data} />
      ) : null}

      <Button label="Revisar correos ahora" kind="quiet" onPress={() => run.mutate({ action: 'revisar' })} loading={busy === 'revisar'} />
      <Button
        label="Releer los últimos 30 días"
        kind="quiet"
        onPress={() => run.mutate({ action: 'revisar30' })}
        loading={busy === 'revisar30'}
      />
      <T v="small">Completa traspasos o avisos que se hayan saltado. No duplica nada.</T>
      <Button
        label="Traer cartolas desde septiembre"
        kind="quiet"
        onPress={() => run.mutate({ action: 'cartolas', desde: '2026/09/01' })}
        loading={busy === 'cartolas'}
      />
      <T v="small">Busca en tu correo todas las cartolas del Chile y BancoEstado y las importa de la más antigua a la más nueva. Puede tardar un par de minutos.</T>
      <Button
        label={sure ? 'Sí, rehacer BancoEstado' : 'Rehacer BancoEstado desde las cartolas'}
        kind="quiet"
        onPress={() => {
          if (!sure) return setSure(true);
          setSure(false);
          run.mutate({ action: 'rehacer', account: 'BancoEstado' });
        }}
        loading={busy === 'rehacer'}
      />
      <T v="small">
        {sure
          ? 'Borra las filas de BancoEstado que vinieron de cartolas y las vuelve a importar todas desde tu correo. Lo provisorio y lo que llegó por aviso se mantiene. Toca otra vez para seguir.'
          : 'Si BancoEstado no cuadra con el banco, lo arma de nuevo desde cero con todas sus cartolas.'}
      </T>
    </Section>
  );
}

function RunResult({ r }: { r: EmailRun }) {
  if (r.busy) return <Notice tone="info" title="Ya hay algo corriendo" body="Espera a que termine e intenta de nuevo." />;
  const e = r.emails;
  const st = r.statements ?? [];
  const bad = st.filter((x) => !x.ok || (x.check && !x.check.ok));
  const lines = [
    r.rebuild ? `Borré ${r.rebuild.removed} filas de ${r.rebuild.account} y las importé de nuevo.` : '',
    r.error ? `Se detuvo: ${r.error}` : '',
    e ? `${e.received} correos: ${e.added} nuevos, ${e.linked} enlazados, ${e.existing} ya estaban.` : '',
    st.length ? `${st.length} ${st.length === 1 ? 'cartola' : 'cartolas'}: ${st.filter((x) => x.check?.ok).length} cuadran con el banco.` : '',
    r.paired ? `${r.paired} traspasos entre tus cuentas emparejados.` : '',
    ...bad.map((x) =>
      x.ok
        ? `${x.account} ${x.period ? `${x.period.from.slice(8)}/${x.period.from.slice(5, 7)} al ${x.period.to.slice(8)}/${x.period.to.slice(5, 7)}` : ''}: no cuadra por ${money(Math.abs((x.check?.sheet ?? 0) - (x.check?.bank ?? 0)))}.`
        : `${x.subject}: ${x.error}`,
    ),
  ].filter(Boolean);
  return (
    <Notice
      tone={bad.length || r.error ? 'short' : 'enough'}
      title={r.error ? 'No terminó' : bad.length ? 'Listo, pero hay cosas que revisar' : 'Listo'}
      body={lines.join('\n') || 'No había nada nuevo.'}
    />
  );
}

/** "hace 3 min", "hace 2 h" */
function ago(ms: number) {
  const min = Math.max(0, Math.round((Date.now() - ms) / 60_000));
  if (min < 1) return 'recién';
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  return h < 24 ? `hace ${h} h` : `hace ${Math.round(h / 24)} días`;
}

function Transfers() {
  const qc = useQueryClient();
  const pair = useMutation({ mutationFn: api.pair, onSuccess: () => qc.invalidateQueries() });
  return (
    <Section title="Traspasos entre mis cuentas">
      <T v="label">Busca en la planilla salidas y entradas que calzan entre tus cuentas, para que no cuenten como gasto ni ingreso. Ya se hace solo al anotar, importar o llegar un correo. Modifica la planilla.</T>
      {pair.error ? <Notice tone="short" title="No se pudo emparejar" body={pair.error.message} /> : null}
      {pair.data ? (
        <Notice
          tone="enough"
          title={pair.data.paired || pair.data.savings ? `Traspasos emparejados: ${pair.data.paired}` : 'No había traspasos por emparejar'}
          body={pair.data.savings ? `Además ${pair.data.savings} con tu cuenta de ahorro quedaron como "entre mis cuentas".` : undefined}
        />
      ) : null}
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
      <BudgetBase />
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

/** Desde el último sueldo (no depende de la historia completa) o con el saldo total de la planilla. */
function BudgetBase() {
  const prefs = usePrefs();
  return (
    <View style={{ gap: space.sm }}>
      <T v="strong">Cuánto puedes gastar se calcula</T>
      <Choice
        options={[
          { value: 'ciclo', label: 'Desde el sueldo' },
          { value: 'saldo', label: 'Con el saldo total' },
        ]}
        value={prefs.budgetBase}
        onChange={(v) => setPrefs({ budgetBase: v as 'ciclo' | 'saldo' })}
      />
      <T v="small">
        {prefs.budgetBase === 'ciclo'
          ? 'Lo que entró desde el último día de pago menos lo que salió, sin contar traspasos entre tus cuentas. No le afecta si falta una cartola antigua. El colchón es lo que quieres que te sobre de este sueldo.'
          : 'El saldo de todas tus cuentas en la planilla. Necesita que la historia esté completa y cuadrada con el banco.'}
      </T>
    </View>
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
