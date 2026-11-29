import { Platform, Share } from 'react-native';
import type { Movement } from './api';

// Las comillas escapan separadores; el apóstrofo evita que una planilla ejecute un texto como fórmula.
const cell = (v: string) => `"${(/^[=+\-@]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`;

export function toCsv(movements: Movement[]) {
  const rows = movements.map((m) =>
    [cell(m.date), cell(m.description), String(m.ingreso ?? ''), String(m.egreso ?? ''), cell(m.account ?? ''), cell(m.category), cell(m.status === 'provisional' ? 'Provisorio' : 'Confirmado')].join(';'),
  );
  return ['Fecha;Descripción;Ingreso;Egreso;Cuenta;Categoría;Estado', ...rows].join('\n');
}

/** En la web descarga el archivo; en el teléfono abre "Compartir" con el texto CSV. */
export async function exportCsv(name: string, movements: Movement[]) {
  const csv = toCsv(movements);
  if (Platform.OS !== 'web') {
    await Share.share({ title: name, message: csv });
    return;
  }
  const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}
