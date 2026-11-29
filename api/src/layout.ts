// Dónde vive cada dato en la planilla "Calculo gastos prima".
// Si mueves algo en la planilla, actualiza este archivo.

export const CAJA = {
  title: 'Caja',
  firstRow: 8, // primera fila de movimientos
  lastFormattedRow: 507, // hasta aquí llega el formato de la tabla
  // A fecha | B descripción | C ingreso | D egreso | E cuenta | F entre mis cuentas (+ entra, - sale)
  // G estado (Provisorio / Confirmado) | H id (número de operación o correo) | I saldo (fórmula)
  rows: "'Caja'!A8:H",
  dataColumns: 8, // A..H se escriben y ordenan; I es fórmula
  formatColumns: 9,
};

export const STATUS = { provisional: 'Provisorio', confirmed: 'Confirmado' } as const;
/** Días que puede tardar el banco en asentar un movimiento en la cartola. */
export const RECONCILE_DAYS = 3;
/** Después de esto, un provisorio que no aparece en la cartola se avisa. */
export const STALE_DAYS = 5;

export const ACCOUNTS = ['Banco de Chile', 'BancoEstado', 'Tenpo'] as const;
export const DEFAULT_ACCOUNT = 'Banco de Chile';
export const INTERNAL_CATEGORY = 'Entre mis cuentas';

export const STATS = {
  budget: "'Estadísticas'!G5:G15", // próximo sueldo .. margen diario, gastos fijos pendientes
  cycles: "'Estadísticas'!A30:K35",
  projectionInputs: "'Estadísticas'!B38:B41",
  projection: "'Estadísticas'!A44:G50",
  categoryNames: "'Estadísticas'!A55:A62",
  categoryRules: "'Estadísticas'!I55:I62",
};

export const SETTINGS = {
  range: "'Resumen'!E12:E15", // colchón, recorte, umbral hormiga, días post sueldo
};

export const FIXED = {
  title: 'Gastos fijos',
  totals: "'Gastos fijos'!B4:B5", // total mensual, pendiente antes del sueldo
  rows: "'Gastos fijos'!A8:H47", // nombre, monto, día, texto que busca, activo, próximo pago, pagado, pendiente
  inputs: "'Gastos fijos'!A8:E47",
  maxRows: 40,
};

/** Préstamos, compartidos y devoluciones: id del movimiento | tipo | persona | mi parte | nota */
export const TAGS = { title: 'Etiquetas', range: "'Etiquetas'!A2:E", firstRow: 2 };

/** Ids de líneas de cartola PDF (BancoEstado: Nº de documento; Banco de Chile: período y posición). */
export const STATEMENT_REF = /^(be|bch):/;

/** Una fila por cartola PDF importada: cuenta | desde | hasta | saldo inicial | saldo final | formato | importada */
export const STATEMENTS = { title: 'Cartolas', range: "'Cartolas'!A2:G", firstRow: 2 };
