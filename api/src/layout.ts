// Dónde vive cada dato en la planilla "Calculo gastos prima".
// Si mueves algo en la planilla, actualiza este archivo.

export const CAJA = {
  title: 'Caja',
  firstRow: 8, // primera fila de movimientos
  lastFormattedRow: 507, // hasta aquí llega el formato de la tabla
  rows: "'Caja'!A8:D",
};

export const STATS = {
  budget: "'Estadísticas'!G5:G14", // próximo sueldo .. margen diario
  cycles: "'Estadísticas'!A30:K35",
  projectionInputs: "'Estadísticas'!B38:B41",
  projection: "'Estadísticas'!A44:G50",
  categoryNames: "'Estadísticas'!A55:A62",
  categoryRules: "'Estadísticas'!I55:I62",
};

export const SETTINGS = {
  range: "'Resumen'!E12:E15", // colchón, recorte, umbral hormiga, días post sueldo
};
