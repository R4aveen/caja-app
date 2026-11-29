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
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return; // ya hay una revisión corriendo
  try {
    const { props } = config_();
    const now = Date.now();
    const last = Number(props.getProperty('CAJA_DESDE')) || now - FIRST_RUN_DAYS * 86400000;
    const since = last - OVERLAP_MS;
    const after = Math.floor(since / 1000);

    const emails = [];
    const threads = GmailApp.search(QUERY + ' after:' + after, 0, 100);
    threads.forEach(function (t) {
      t.getMessages().forEach(function (m) {
        if (m.getDate().getTime() < since) return;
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
    props.setProperty('CAJA_DESDE', String(now));
  } finally {
    lock.releaseLock();
  }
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
