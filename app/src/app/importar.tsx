import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { MovementRow } from '@/components/movement-row';
import { Button, Choice, Group, Loading, Notice, Rule, Screen, T } from '@/components/ui';
import { ACCOUNTS, api, type ImportResult } from '@/lib/api';
import { money, shortDate } from '@/lib/format';
import { buzz, getPrefs } from '@/lib/prefs';
import { useDashboard, useImportCommit } from '@/lib/queries';
import { color, space } from '@/lib/theme';

const HELP: Record<string, string> = {
  'Banco de Chile': 'Descarga la cartola histórica desde el sitio del Banco de Chile (archivo .xls).',
  BancoEstado: 'Descarga los movimientos de tu CuentaRUT desde el sitio de BancoEstado en Excel o CSV.',
  Tenpo: 'Exporta tus movimientos desde la app o el sitio de Tenpo en Excel o CSV.',
};

export default function ImportScreen() {
  const order = useDashboard().data?.categories ?? [];
  const commit = useImportCommit();
  const [account, setAccount] = useState(() => getPrefs().account);
  const [file, setFile] = useState<{ name: string; b64: string } | null>(null);
  const [preview, setPreview] = useState<ImportResult | null>(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<ImportResult | null>(null);

  const pick = async () => {
    setError(null);
    setPreview(null);
    setDone(null);
    const res = await DocumentPicker.getDocumentAsync({
      copyToCacheDirectory: true,
      type: [
        'application/vnd.ms-excel',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'text/csv',
        'text/comma-separated-values',
        'application/octet-stream',
      ],
    });
    if (res.canceled) return;
    const asset = res.assets[0];
    setReading(true);
    try {
      const b64 = await new File(asset.uri).base64();
      setFile({ name: asset.name, b64 });
      setPreview(await api.importPreview(b64, account));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setReading(false);
    }
  };

  const confirm = async () => {
    if (!file) return;
    try {
      const r = await commit.mutateAsync({ b64: file.b64, account });
      buzz(true);
      setDone(r);
      setPreview(null);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const fresh = preview?.fresh ?? [];
  const pairs = fresh.filter((m) => m.betweenAccounts).length;
  const net = fresh.filter((m) => !m.betweenAccounts).reduce((s, m) => s + (m.ingreso ?? 0) - (m.egreso ?? 0), 0);

  return (
    <Screen contentStyle={{ paddingTop: space.lg }}>
      {!preview && !done && (
        <>
          <View style={{ gap: space.sm }}>
            <T v="label">¿De qué cuenta es la cartola?</T>
            <Choice options={ACCOUNTS.map((a) => ({ value: a, label: a }))} value={account} onChange={setAccount} />
          </View>
          <T v="body">
            {HELP[account]} Solo se agregan los movimientos que todavía no están, y los traspasos entre tus cuentas que calcen por fecha y monto no se cuentan como gasto ni ingreso.
          </T>
          <Button label={reading ? 'Leyendo la cartola' : 'Elegir archivo'} onPress={pick} loading={reading} />
        </>
      )}
      {reading && <Loading label="Comparando con la planilla" />}
      {error ? <Notice tone="short" title="No se pudo importar" body={error} /> : null}

      {done && (
        <View style={{ gap: space.lg }}>
          <Notice
            tone="enough"
            title={done.added ? `Se agregaron ${done.added} movimientos de ${done.account}` : 'No había nada nuevo'}
            body={
              done.paired
                ? `${done.paired} ${done.paired === 1 ? 'traspaso quedó emparejado' : 'traspasos quedaron emparejados'} entre tus cuentas. La planilla ya ordenó todo y recalculó el saldo.`
                : 'La planilla ya los ordenó por fecha y recalculó el saldo.'
            }
          />
          <Button label="Volver" onPress={() => router.back()} />
          <Button label="Importar otra cartola" kind="quiet" onPress={() => setDone(null)} />
        </View>
      )}

      {preview && (
        <View style={{ gap: space.lg }}>
          <View style={{ gap: 2 }}>
            <T v="section">{file?.name}</T>
            <T v="label">
              {preview.account}
              {preview.emittedAt ? `, emitida el ${shortDate(preview.emittedAt)}` : ''}: {preview.total} movimientos, {preview.duplicates} ya estaban en la planilla.
            </T>
          </View>
          {fresh.length === 0 ? (
            <Notice tone="info" title="Todo esto ya está en tu planilla" body="No hay movimientos nuevos para agregar." />
          ) : (
            <>
              <T v="strong">
                {fresh.length} nuevos, efecto en tus gastos e ingresos {money(net, { sign: true })}
              </T>
              {pairs > 0 && (
                <View style={{ backgroundColor: color.violetSoft, borderRadius: 6, borderWidth: 2, borderColor: color.edge, padding: space.md }}>
                  <T v="label" style={{ color: color.ink }}>
                    {pairs} {pairs === 1 ? 'calza' : 'calzan'} con traspasos desde tus otras cuentas y {pairs === 1 ? 'quedará' : 'quedarán'} como &quot;entre mis cuentas&quot;.
                  </T>
                </View>
              )}
              <Group>
                {fresh.map((m, i) => (
                  <View key={i}>
                    {i > 0 && <Rule />}
                    <MovementRow m={m} order={order} />
                  </View>
                ))}
              </Group>
              <Button label={`Agregar ${fresh.length} movimientos`} onPress={confirm} loading={commit.isPending} />
            </>
          )}
          <Button label="Elegir otro archivo" kind="quiet" onPress={() => setPreview(null)} />
        </View>
      )}
    </Screen>
  );
}
