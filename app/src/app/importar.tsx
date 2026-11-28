import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { MovementRow } from '@/components/movement-row';
import { Button, Group, Loading, Notice, Rule, Screen, T } from '@/components/ui';
import { api, type ImportResult } from '@/lib/api';
import { money, shortDate } from '@/lib/format';
import { useDashboard, useImportCommit } from '@/lib/queries';
import { space } from '@/lib/theme';

export default function ImportScreen() {
  const order = useDashboard().data?.categories ?? [];
  const commit = useImportCommit();
  const [file, setFile] = useState<{ name: string; b64: string } | null>(null);
  const [preview, setPreview] = useState<ImportResult | null>(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<number | null>(null);

  const pick = async () => {
    setError(null);
    setPreview(null);
    setAdded(null);
    const res = await DocumentPicker.getDocumentAsync({
      copyToCacheDirectory: true,
      type: ['application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/octet-stream'],
    });
    if (res.canceled) return;
    const asset = res.assets[0];
    setReading(true);
    try {
      const b64 = await new File(asset.uri).base64();
      setFile({ name: asset.name, b64 });
      setPreview(await api.importPreview(b64));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setReading(false);
    }
  };

  const confirm = async () => {
    if (!file) return;
    try {
      const r = await commit.mutateAsync(file.b64);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setAdded(r.added);
      setPreview(null);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const fresh = preview?.fresh ?? [];
  const net = fresh.reduce((s, m) => s + (m.ingreso ?? 0) - (m.egreso ?? 0), 0);

  return (
    <Screen contentStyle={{ paddingTop: space.lg }}>
      <T v="body">
        Descarga la cartola histórica desde el sitio del Banco de Chile (archivo .xls) y elígela aquí. Solo se agregan los movimientos que todavía no
        están en la planilla.
      </T>

      {!preview && added === null && <Button label={reading ? 'Leyendo la cartola' : 'Elegir archivo'} onPress={pick} loading={reading} />}
      {reading && <Loading label="Comparando con la planilla" />}
      {error ? <Notice tone="short" title="No se pudo importar" body={error} /> : null}

      {added !== null && (
        <View style={{ gap: space.lg }}>
          <Notice tone="enough" title={added ? `Se agregaron ${added} movimientos` : 'No había nada nuevo'} body="La planilla ya los ordenó por fecha y recalculó el saldo." />
          <Button label="Volver" onPress={() => router.back()} />
          <Button label="Importar otra cartola" kind="quiet" onPress={pick} />
        </View>
      )}

      {preview && (
        <View style={{ gap: space.lg }}>
          <View style={{ gap: 2 }}>
            <T v="section">{file?.name}</T>
            <T v="label">
              Emitida el {shortDate(preview.emittedAt)}: {preview.total} movimientos, {preview.duplicates} ya estaban en la planilla.
            </T>
          </View>
          {fresh.length === 0 ? (
            <Notice tone="info" title="Todo esto ya está en tu planilla" body="No hay movimientos nuevos para agregar." />
          ) : (
            <>
              <T v="strong">
                {fresh.length} nuevos, efecto en el saldo {money(net, { sign: true })}
              </T>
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
          <Button label="Elegir otro archivo" kind="quiet" onPress={pick} />
        </View>
      )}
    </Screen>
  );
}
