/**
 * Caja: lee los avisos del banco en tu Gmail y los manda a la API.
 *
 * Instalación (una vez):
 *   1. Abre https://script.google.com con tu cuenta de Gmail y crea un proyecto nuevo.
 *   2. Pega este archivo completo en Código.gs.
 *   3. Proyecto > Configuración > Propiedades del script, agrega:
 *        CAJA_API_URL  https://TU-API.vercel.app/api
 *        CAJA_API_KEY  la misma APP_API_KEY de Vercel
 *   4. Elige la función "instalar" arriba y presiona Ejecutar. Google te pedirá permiso para leer tu Gmail.
 *
 * Desde ahí, cada 5 minutos revisa los correos nuevos y cada mañana pide el resumen del día.
 * Las cartolas en PDF que mandan el Banco de Chile y BancoEstado se importan solas.
 *
 * Para traer las cartolas antiguas (una vez): elige "importarCartolasAntiguas" y presiona Ejecutar.
 */

const QUERY = '(from:bancochile.cl OR from:bancoestado.cl)';
const OVERLAP_MS = 15 * 60 * 1000; // vuelve a mirar 15 minutos hacia atrás por si Gmail indexó tarde
const FIRST_RUN_DAYS = 3; // la primera vez trae los últimos 3 días

function config_() {
  const p = PropertiesService.getScriptProperties();
  const url = p.getProperty('CAJA_API_URL');
  const key = p.getProperty('CAJA_API_KEY');
  if (!url || !key) throw new Error('Faltan CAJA_API_URL o CAJA_API_KEY en las propiedades del script.');
  return { url: url.replace(/\/$/, ''), key, props: p };
}

function call_(path, payload) {
  const { url, key } = config_();
  const res = UrlFetchApp.fetch(url + path, {
    method: 'post',
    contentType: 'application/json',
    headers: { 'x-api-key': key },
    payload: JSON.stringify(payload || {}),
    muteHttpExceptions: true,
  });
  const code = res.getResponseCode();
  const text = res.getContentText();
  if (code >= 300) throw new Error('La API respondió ' + code + ': ' + text);
  return JSON.parse(text);
}

/** Revisa los correos nuevos del banco. Corre sola cada 5 minutos. */
function revisarCorreos() {
  revisar_(null);
}

/** Vuelve a leer los avisos de los últimos 30 días (no duplica nada). Sirve para completar traspasos antiguos. */
function revisarUltimos30Dias() {
  revisar_(Date.now() - 30 * 86400000);
}

function revisar_(desdeForzado) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return; // ya hay una revisión corriendo
  try {
    const { props } = config_();
    const now = Date.now();
    const last = Number(props.getProperty('CAJA_DESDE')) || now - FIRST_RUN_DAYS * 86400000;
    const since = desdeForzado || last - OVERLAP_MS;
    const after = Math.floor(since / 1000);

    const emails = [];
    const cartolas = [];
    const threads = GmailApp.search(QUERY + ' after:' + after, 0, 300);
    threads.forEach(function (t) {
      t.getMessages().forEach(function (m) {
        if (m.getDate().getTime() < since) return;
        if (esCartola_(m)) {
          cartolas.push(m);
          return;
        }
        const plain = m.getPlainBody();
        emails.push({
          id: m.getId(),
          from: m.getFrom(),
          subject: m.getSubject(),
          date: m.getDate().toISOString(),
          // los avisos del Banco de Chile solo vienen en HTML
          body: plain && plain.trim() ? plain : '',
          html: plain && plain.trim() ? undefined : m.getBody(),
        });
      });
    });

    // el mismo correo puede llegar en dos revisiones por el traslape: avisar de un correo raro solo una vez
    const cache = CacheService.getScriptCache();
    const seen = cache.getAll(emails.map(function (e) { return 'u:' + e.id; }));
    const alreadySeen = emails.filter(function (e) { return seen['u:' + e.id]; }).map(function (e) { return e.id; });

    for (let i = 0; i < emails.length; i += 50) {
      const r = call_('/ingest/email', { emails: emails.slice(i, i + 50), alreadySeen: alreadySeen });
      console.log('Recibidos ' + r.received + ', nuevos ' + r.added + ', enlazados ' + r.linked + ', ya estaban ' + r.existing + ', ignorados ' + r.ignored + ', sin leer ' + r.unrecognized);
    }
    const marks = {};
    emails.forEach(function (e) { marks['u:' + e.id] = '1'; });
    if (emails.length) cache.putAll(marks, 21600);
    cartolas.forEach(function (m) { importarCartola_(m, 'email'); });
    props.setProperty('CAJA_DESDE', String(now));
  } finally {
    lock.releaseLock();
  }
}

function esCartola_(m) {
  return /cartola/i.test(m.getSubject()) && pdfDe_(m) !== null;
}

function pdfDe_(m) {
  const pdf = m.getAttachments().filter(function (a) { return /\.pdf$/i.test(a.getName()) || a.getContentType() === 'application/pdf'; });
  return pdf.length ? pdf[0] : null;
}

/** Manda la cartola a la API. Importar dos veces la misma no duplica nada. */
function importarCartola_(m, source) {
  const pdf = pdfDe_(m);
  try {
    const r = call_('/import', { fileBase64: Utilities.base64Encode(pdf.getBytes()), commit: true, source: source || 'email' });
    console.log('Cartola ' + r.account + ' ' + (r.period ? r.period.from + ' a ' + r.period.to : '') + ': nuevos ' + r.added + ', confirmados ' + r.confirmed.length + (r.check ? ', cuadra: ' + r.check.ok : ''));
  } catch (e) {
    console.error('No pude importar "' + m.getSubject() + '" del ' + m.getDate() + ': ' + e.message);
  }
}

/** Importa las cartolas desde septiembre, de la más antigua a la más nueva. Ejecútala una vez. */
function importarCartolasAntiguas() {
  const desde = '2026/09/01';
  const mensajes = [];
  GmailApp.search(QUERY + ' subject:cartola has:attachment after:' + desde, 0, 100).forEach(function (t) {
    t.getMessages().forEach(function (m) { if (esCartola_(m)) mensajes.push(m); });
  });
  mensajes.sort(function (a, b) { return a.getDate() - b.getDate(); });
  console.log('Encontré ' + mensajes.length + ' cartolas.');
  // 'historial' no manda un Telegram por cada una
  mensajes.forEach(function (m) { importarCartola_(m, 'historial'); });
}

/** Manda el resumen de la mañana por Telegram. Corre sola a las 8. */
function resumenDiario() {
  call_('/digest');
}

/** Crea los dos disparadores. Ejecútala una vez. */
function instalar() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('revisarCorreos').timeBased().everyMinutes(5).create();
  ScriptApp.newTrigger('resumenDiario').timeBased().atHour(8).nearMinute(5).everyDays(1).inTimezone('America/Santiago').create();
  revisarCorreos();
  console.log('Listo: reviso tus correos cada 5 minutos y te mando el resumen a las 8.');
}

/** Para probar sin esperar: trae los correos de los últimos días otra vez (no duplica nada). */
function revisarDesdeCero() {
  PropertiesService.getScriptProperties().deleteProperty('CAJA_DESDE');
  revisarCorreos();
}
