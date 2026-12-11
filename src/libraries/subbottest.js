// src/libraries/subbottest.js
// Vía de prueba de sub-bot (.code2) — INDEPENDIENTE del camino
// productivo de sub-bots (src/libraries/subbot.js).
//
// Para qué sirve: probar, en un solo número y sin tocar los sub-bots
// productivos (Carbon, el sub-bot de prueba viejo, el panel), los
// parches de la investigación de causas del 401 (REPORTE.md en
// subbot-401-causas): tupla de navegador corregida, código MYSTIC
// pedido una sola vez por intento, flip Web→Android con guarda,
// sesión de un solo archivo .json, instrumentación y retrasos de
// cliente real. Si la sesión de prueba sobrevive, los parches se
// pueden llevar después al camino productivo; si cae, la evidencia
// (logs + Errores + copia de sesión) queda para el diagnóstico.
//
// Diferencias con el camino productivo (deliberadas):
// - Sesión de UN SOLO archivo: ./jadibts-test/<número>.json
//   (auth de un solo archivo de Baileys2027, el mismo del bot
//   principal, vía src/libraries/auth-state.js). NO usa
//   ./jadibts/<número>/ ni su creds.json, y NO la escanea
//   initializeSubBots ni la limpia el autocleartmp de main.js
//   (ese find solo toca ./jadibts). NUNCA se auto-conecta al
//   arrancar: no hay initializeTestSubBots; la prueba solo vive
//   cuando alguien corre .code2.
// - El socket de prueba NO entra en global.conns: vive solo en el
//   registro local testSubBots. El panel no lo lista, findSubBot /
//   listSubBots / disconnectSubBot / deleteSubBot productivos no lo
//   ven, y .code2 tampoco toca los sockets productivos.
// - Sin clave de panel: la config del panel (incluida la clave del
//   sub-usuario) vive en ./jadibts/<número>/config.json, así que
//   generarla para el número de prueba crearía carpeta productiva
//   (interferencia). La vía de prueba NO genera ni manda clave: al
//   conectar, el bot principal manda al dueño UN solo aviso de
//   estado, con 15 s de retraso (P-F: nada instantáneo al conectar).
//   Un cliente real no manda ningún mensaje al conectar; el aviso
//   es solo para que Bruno sepa que la prueba está viva.
// - Sin enfriamiento productivo: un 401 de la prueba NO escribe en
//   src/session/subbot-restrictions.json (no debe bloquear re-vínculos
//   productivos) ni bloquea un nuevo .code2. Solo se registra en el
//   log local de 401 de prueba y el aviso advierte si ya van 2 en
//   30 min (la decisión de esperar es de Bruno).
// - Sin flag de parado en la sesión: la sesión .json solo la toca
//   el token de auth (P-D). .stop2 marca stopped en memoria y cierra
//   el socket; el archivo se conserva para reconectar sin código nuevo.
// - Solo código de emparejamiento (sin QR): .code2 es code-only.
// - Modo Web (opcional, `.code2 <número> web`): la sesión se queda
//   en Web todo el rato, sin el flip a Android. Un cliente real de
//   WhatsApp Web nunca cambia de plataforma; el flip es la única
//   variable que se aísla en esta prueba (la cuenta marcada cae con
//   "conflict device_removed" a los pocos segundos de conectar).
//   Contrapartida: en Web no se ve el view-once.
//
// Estrategias para parecerse a un cliente real (ver REPORTE.md de la
// prueba para las aplicadas y las rechazadas):
// - markOnlineOnConnect: false (como el principal; el productivo lo
//   tiene en true) y generateHighQualityLinkPreview: false.
// - La clave/aviso no sale al instante: 15 s después del primer open.
// - El código se pide una sola vez por intento y se reutiliza vigente.
// - Sin reintentos en bucle: 3 reintentos de conexión como máximo y
//   3 reinicios de vínculo como máximo, luego se para.
// - La tupla es Android + Chrome actual solo cuando la sesión ya
//   está registrada; para vincular se usa Web (WhatsApp Business).
//
// El código MYSTIC nunca se escribe en logs ni en Errores.
// La copia de sesión que se guarda antes de purgar en un 401 vive en
// ./jadibts-test/backups/ (gitignorado) y NUNCA se sube a ningún PR.

import * as Baileys from 'baileys';
import { DisconnectReason, jidNormalizedUser, makeCacheableSignalKeyStore } from 'baileys';
import NodeCache from 'node-cache';
import P from 'pino';
import fs from 'fs';
import path from 'path';
import { makeWASocket } from './simple.js';
import { fetchLatestWaVersion } from './wa-version.js';
import store from './store.js';
import { reportError } from './errorReport.js';
import { loadAuthState } from './auth-state.js';
// Gate 401 del #606 (ya fusionado en master): se reutiliza, no se
// duplica. Solo se importan los helpers puros del gate y normalizeMxNumber.
import { streamErrorDetail, HARD_LOGOUT_RE, STABILITY_RESET_MS, formatSubBotAge, findSubBot, normalizeMxNumber } from './subbot.js';

// --- Constantes de la prueba -------------------------------------------------

// Carpeta propia de la prueba (gitignorada). No es ./jadibts: ni el
// arranque automático ni el autocleartmp ni el panel la tocan.
export const TEST_SESSION_DIR = './jadibts-test';
export const TEST_BACKUP_DIR = './jadibts-test/backups';

// Chrome actual en Android (estable, verificado 2026-12-11).
// OJO: en Baileys2027 la versión (browser[2]) NO se transmite a los
// servidores de WhatsApp (no está en el ClientPayload, ni en
// DeviceProps, ni en companion_hello, ni en el QR): lo que el servidor
// ve es browser[0] ('Android') y browser[1] ('Chrome'). Corregirla es
// higiene + diagnóstico (sale en los logs y en Errores), no un cambio
// de huella de red. Se documenta así en el PR para no vender humo.
export const TEST_CHROME_VERSION = '159.0.8154.58';

// El código de emparejamiento vale 60 s (igual que P2 del #604).
export const TEST_CODE_WINDOW_MS = 60 * 1000;
// Aviso de estado al dueño tras el primer open (P-F, como el welcome
// del principal que espera 15 s para no parecer automatizado).
export const TEST_OWNER_NOTE_DELAY_MS = 15 * 1000;
// Máximos antes de rendirse (sin bucles).
const MAX_LINK_RESTARTS = 3;
const MAX_RECONNECTS = 3;
// Ventana para contar 401 repetidos de la prueba (solo aviso, sin bloqueo).
const TEST_REPEATED_401_WINDOW_MS = 30 * 60 * 1000;
const TEST_REPEATED_401_MIN = 2;

// --- Registro local (el socket de prueba NO entra en global.conns) -----------

// número -> handle { number, conn, cancel(), finished, stopped }
const testSubBots = new Map();
// número -> handle del intento de vínculo en curso (para P-B: no pedir
// un segundo código mientras el primero sigue vigente).
const pendingTestBots = new Map();
// número -> [timestamps de 401 purgados] (solo para el aviso; no bloquea).
const test401Log = new Map();

// Busca el sub-bot de prueba conectado por su número (solo si el
// socket sigue vivo). El panel y el camino productivo no lo ven.
export function findTestSubBot(number) {
  const clean = normalizeTestNumber(number);
  if (!clean) return null;
  const handle = testSubBots.get(clean);
  if (!handle || !handle.conn || handle.conn.ws?.readyState !== 1) return null;
  return handle;
}

// ¿Cuántos 401 purgados lleva este número de prueba en 30 min?
export function getTest401Count(number) {
  const clean = normalizeTestNumber(number);
  if (!clean) return 0;
  const now = Date.now();
  const log = (test401Log.get(clean) || []).filter((t) => now - t < TEST_REPEATED_401_WINDOW_MS);
  return log.length;
}

function normalizeTestNumber(number) {
  return String(number || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
}

// Archivo único de sesión de la prueba (un .json por número).
export function testSessionFile(number) {
  return `${TEST_SESSION_DIR}/${normalizeTestNumber(number)}.json`;
}

// Edad de la sesión de prueba en ms (Date.now() - mtime del .json).
function testSessionAgeMs(number) {
  try {
    return Date.now() - fs.statSync(testSessionFile(number)).mtimeMs;
  } catch {
    return null;
  }
}

// Presencia de claves en creds (para el diagnóstico del 401): solo
// sí/no, nunca valores. La copia completa queda en backups/.
function testKeyPresence(creds) {
  const c = creds || {};
  return `me: ${c.me ? 'sí' : 'no'} · registered: ${c.registered ? 'sí' : 'no'} · pairingCode: ${c.pairingCode ? 'sí' : 'no'} · advSecretKey: ${c.advSecretKey ? 'sí' : 'no'}`;
}

// Log de instrumentación (P-E): consola del panel + prefijo fijo para
// encontrarlo. Nunca incluye el código de emparejamiento.
function testLog(number, ...args) {
  console.log(`[🧪 code2] ${number}`, ...args);
}

// Aviso al dueño por WhatsApp + entrada en Errores del panel (misma
// forma que notifySubBotEvent del camino productivo, pero con plugin
// y marca propios). Nunca rompe el flujo: todo en try/catch.
function notifyTestEvent({ number, title, detail, kind, statusCode, whatsapp = true }) {
  const text = `🧪 *Prueba .code2 — sub-bot ${number}*\n${title}${detail ? `\n${detail}` : ''}`;
  if (whatsapp) {
    try {
      const ownerNumber = global.owner?.[0]?.[0];
      const mainConn = global.conn;
      if (ownerNumber && mainConn?.user) {
        mainConn.sendMessage(ownerNumber + '@s.whatsapp.net', { text }).catch(() => {});
      }
    } catch {}
  }
  try {
    reportError({
      bot: String(number),
      plugin: 'subbottest.js',
      command: `prueba .code2 ${number}`,
      user: null,
      chat: null,
      message: `${title}${detail ? ` ${detail}` : ''}`.trim(),
      stack: kind ? `kind=${kind} statusCode=${statusCode ?? '?'}` : null,
    });
  } catch {}
}

// Registra un 401 purgado de la prueba. Devuelve el conteo en 30 min.
// NO escribe en subbot-restrictions.json: la prueba no bloquea nada.
function recordTest401(number) {
  const now = Date.now();
  const log = (test401Log.get(number) || []).filter((t) => now - t < TEST_REPEATED_401_WINDOW_MS);
  log.push(now);
  test401Log.set(number, log);
  return log.length;
}

// Copia la sesión .json a backups/ antes de borrarla en un 401
// (P-E). Se llama DESPUÉS de saveCreds (flush), así la copia tiene
// las creds al día. Devuelve la ruta de la copia o null si no se pudo.
// La carpeta es gitignorada y la copia NUNCA se sube a ningún PR.
function backupTestSession(number) {
  try {
    fs.mkdirSync(TEST_BACKUP_DIR, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const dest = `${TEST_BACKUP_DIR}/${number}-${stamp}.json`;
    fs.copyFileSync(testSessionFile(number), dest);
    return dest;
  } catch {
    return null;
  }
}

// --- Conexión de prueba ------------------------------------------------------

// Conecta el sub-bot de prueba con código MYSTIC. `emit` recibe los
// eventos que el plugin traduce a mensajes (igual que connectSubBot):
// { type: 'code', code }, { type: 'code-requested' },
// { type: 'connected', webOnly },
// { type: 'closed', kind, statusCode, retries, count }.
// `webOnly` (opcional): la sesión se queda en Web todo el rato, sin
// el flip a Android — para probar si el flip es lo que marca la
// cuenta. Se guarda en el handle del intento, así sobrevive a los
// re-inicios de start() (405) y a los reinicios de creloadHandler.
// kinds: 'already-connected' (la prueba ya está conectada),
// 'productive-connected' (ese número ya es sub-bot productivo),
// 'code-already-sent' (el código sigue vigente, < 60 s),
// 'logged-out' / 'logged-out-repeated' (401 purgado; repeated = 2+ en
// 30 min, solo aviso, sin bloqueo), 'link-timeout' (no se vinculó en
// 3 intentos), 'retries-exhausted', 'bad-session', 'bad-405',
// 'replaced', 'stopped', 'closed', 'lost', 'timeout', 'unknown'.
export async function connectTestSubBot({ number, emit: emitOpt, webOnly = false }) {
  const uniqid = normalizeTestNumber(number);
  const emit = async (ev) => {
    try {
      await emitOpt?.(ev);
    } catch {}
  };
  if (!uniqid) {
    await emit({ type: 'closed', kind: 'link-timeout', statusCode: null });
    return null;
  }

  // P1 (adaptado): no crear un segundo socket si la prueba ya está
  // conectada, ni chocar con un sub-bot productivo del mismo número.
  const liveTest = findTestSubBot(uniqid);
  if (liveTest) {
    await emit({ type: 'closed', kind: 'already-connected' });
    return liveTest;
  }
  const liveProductive = findSubBot(uniqid);
  if (liveProductive && liveProductive.ws?.readyState === 1) {
    await emit({ type: 'closed', kind: 'productive-connected' });
    return null;
  }

  // P-B: si ya hay un intento de vínculo en curso y su código sigue
  // vigente (< 60 s), no se pide otro: el usuario ya lo tiene.
  const pending = pendingTestBots.get(uniqid);
  if (pending && !pending.finished) {
    if (pending.codeAt && Date.now() - pending.codeAt < TEST_CODE_WINDOW_MS) {
      await emit({ type: 'closed', kind: 'code-already-sent' });
      return pending;
    }
    pending.cancel();
  }

  const handle = {
    number: uniqid,
    conn: null,
    cancelled: false,
    finished: false,
    stopped: false,
    // Modo Web: vive en el handle (el intento pendiente), no en una
    // variable suelta, para que pickTestBrowser lo vea igual tras
    // cada re-inicio de start() y cada creloadHandler.
    webOnly: !!webOnly,
    code: null,
    codeAt: 0,
    cancel() {
      this.cancelled = true;
      this.finished = true;
      try {
        this.conn?.ws?.close();
      } catch {}
    },
  };
  pendingTestBots.set(uniqid, handle);

  const finishPending = () => {
    handle.finished = true;
    if (pendingTestBots.get(uniqid) === handle) pendingTestBots.delete(uniqid);
  };

  async function start() {
    fs.mkdirSync(TEST_SESSION_DIR, { recursive: true });
    // Sesión de un solo archivo (como el principal): el token de auth
    // (useSingleFileAuthState) es el único que escribe el .json, con
    // escritura atómica (tmp + rename). Este archivo nunca se
    // reescribe a mano (P-D): ni fstop ni nada dentro.
    const auth = await loadAuthState(Baileys, testSessionFile(uniqid));
    const { state, saveCreds } = auth;
    const hadRegisteredCreds = !!(state.creds && state.creds.me);

    let version = [2, 3000, 1015901307];
    try {
      const fresh = await fetchLatestWaVersion();
      if (fresh && Array.isArray(fresh)) version = fresh;
    } catch {}

    // P-A + H3: tupla corregida, pero el flip a Android solo con
    // sesión registrada y persistida. Sin registrar (vínculo nuevo)
    // se usa Web, que es lo que pide WhatsApp Business para
    // registrar; al recargar con creds.me ya guardado se pasa a
    // Android para no perder el view-once. En modo Web (webOnly)
    // NO hay flip: la sesión se queda en Web aunque ya esté
    // registrada, porque un cliente real de Web nunca cambia de
    // plataforma y el flip es la variable que se está probando.
    const pickTestBrowser = () => {
      if (handle.webOnly) return ['Ubuntu', 'Chrome', TEST_CHROME_VERSION];
      const registered = !!(state.creds && state.creds.me && state.creds.registered);
      if (registered) return ['Android', 'Chrome', TEST_CHROME_VERSION];
      return ['Ubuntu', 'Chrome', TEST_CHROME_VERSION];
    };

    const msgRetryCounterCache = new NodeCache();
    const userDevicesCache = new NodeCache();
    const connectionOptions = {
      auth: {
        creds: state.creds,
        keys: makeCacheableSignalKeyStore(state.keys, P({ level: 'fatal' })),
      },
      // P-F: como el principal. El productivo lo tiene en true y manda
      // la clave del panel al instante; aquí nada de presencia al
      // conectar ni de mensajes inmediatos.
      markOnlineOnConnect: false,
      generateHighQualityLinkPreview: false,
      syncFullHistory: false,
      getMessage: async (key) => {
        try {
          const jid = jidNormalizedUser(key.remoteJid);
          const msg = await store.loadMessage(jid, key.id);
          return msg?.message || '';
        } catch {
          return '';
        }
      },
      msgRetryCounterCache,
      msgRetryCounterMap: new Map(),
      userDevicesCache,
      defaultQueryTimeoutMs: undefined,
      keepAliveIntervalMs: 55000,
      maxIdleTimeMs: 60000,
      version,
      browser: pickTestBrowser(),
      logger: P({ level: 'silent' }),
      printQRInTerminal: false,
    };

    // El intento pudo cancelarse mientras se buscaba la versión (otro
    // .code2 para el mismo número): no se crea el socket.
    if (handle.cancelled) {
      finishPending();
      return handle;
    }
    // start() se re-invoca tras un 405 con versión fresca: el intento
    // vuelve a ser el pendiente, para que un .code2 durante el nuevo
    // vínculo no cree un segundo intento (P-B). Solo si no hay otro
    // (un intento más nuevo ya registrado no se pisa).
    if (!pendingTestBots.has(uniqid)) pendingTestBots.set(uniqid, handle);

    let conn = makeWASocket(connectionOptions);
    handle.conn = conn;
    conn.isInit = false;
    conn.uptime = Date.now();
    let isInit = true;
    let handlerModule = global.handler;

    // Estado del gate 401 (#606, misma estructura que el productivo).
    let consecutive401 = 0;
    let hasEverOpened = false;
    let stabilityTimer = null;
    const clearStabilityTimer = () => {
      if (stabilityTimer) {
        clearTimeout(stabilityTimer);
        stabilityTimer = null;
      }
    };
    const armStabilityTimer = () => {
      clearStabilityTimer();
      stabilityTimer = setTimeout(() => {
        consecutive401 = 0;
      }, STABILITY_RESET_MS);
    };
    let retried405 = false;
    let linkRestarts = 0;
    let reconnects = 0;
    let openNoteSent = false;

    // P-E: tupla + timestamp + estado de registro en cada socket nuevo.
    testLog(uniqid, `socket nuevo browser=${connectionOptions.browser.join('/')} registered=${!!(state.creds && state.creds.registered)} me=${!!(state.creds && state.creds.me)}`);

    // Pide el código MYSTIC UNA sola vez por intento (P-B). Si ya hay
    // uno vigente (< 60 s) se re-registra EL MISMO en el socket actual
    // (la librería, PR #16 de Baileys2027, lo ata al socket nuevo) sin
    // mandar otro mensaje: el usuario ya lo tiene. Solo se pide uno
    // nuevo si expiró o si el intento se canceló.
    async function ensurePairingCode() {
      if (state.creds && state.creds.registered) return null;
      // Número mexicano normalizado (idempotente, helper de subbot.js):
      // solo se agrega el `1` si viene sin él; si ya viene como `521`
      // + 10 dígitos no se toca (antes se duplicaba y el pairing pedía
      // el código para otro número).
      let senderNumber = normalizeMxNumber(uniqid);
      const now = Date.now();
      if (handle.code && now - handle.codeAt < TEST_CODE_WINDOW_MS) {
        // Reutilizar: mismo código, sin re-emitir (P-B).
        try {
          await conn.requestPairingCode(senderNumber, handle.code);
        } catch (e) {
          testLog(uniqid, `no se pudo re-registrar el código vigente: ${e?.message || e}`);
        }
        testLog(uniqid, 'código reutilizado en socket (vigente < 60 s, sin re-emitir)');
        return handle.code;
      }
      // Código personalizado: 'MYSTIC' + 2 dígitos aleatorios.
      const pairingCode = 'MYSTIC' + String(Math.floor(Math.random() * 100)).padStart(2, '0');
      const code = await conn.requestPairingCode(senderNumber, pairingCode);
      handle.code = code;
      handle.codeAt = Date.now();
      // Sin sleep de 5 s (el productivo lo tenía): el usuario tarda
      // más que eso en leer y teclear el código de todos modos.
      testLog(uniqid, 'código pedido (nuevo)');
      await emit({ type: 'code-requested' });
      await emit({ type: 'code', code });
      return code;
    }

    async function creloadHandler(restartConn) {
      try {
        const Handler = await import('../../handler.js?update=' + Date.now()).catch(console.error);
        if (Handler && Object.keys(Handler).length) handlerModule = Handler;
      } catch (e) {
        console.error(e);
      }
      if (!handlerModule) throw new Error('No se pudo cargar handler.js para el sub-bot de prueba');
      if (restartConn) {
        try {
          conn.ws.close();
        } catch {}
        conn.ev.removeAllListeners();
        try {
          const fresh = await fetchLatestWaVersion();
          if (fresh && Array.isArray(fresh)) {
            if (fresh.join('.') !== (connectionOptions.version || []).join('.')) {
              connectionOptions.version = fresh;
              version = fresh;
            }
          }
        } catch {}
        // H3: el flip a Android se re-evalúa en cada socket nuevo con
        // las creds ya persistidas (creds.me + registered).
        connectionOptions.browser = pickTestBrowser();
        conn = makeWASocket(connectionOptions);
        handle.conn = conn;
        conn.isInit = false;
        conn.uptime = Date.now();
        isInit = true;
        if (conn.user) reconnects++;
        testLog(uniqid, `socket nuevo browser=${connectionOptions.browser.join('/')} registered=${!!(state.creds && state.creds.registered)} me=${!!(state.creds && state.creds.me)}`);
      }
      if (!isInit) {
        store.bind(conn);
        conn.ev.off('messages.upsert', conn.handler);
        conn.ev.off('group-participants.update', conn.participantsUpdate);
        conn.ev.off('groups.update', conn.groupsUpdate);
        conn.ev.off('message.delete', conn.onDelete);
        conn.ev.off('call', conn.onCall);
        conn.ev.off('connection.update', conn.connectionUpdate);
        conn.ev.off('creds.update', conn.credsUpdate);
      }
      conn.handler = handlerModule.handler.bind(conn);
      conn.participantsUpdate = handlerModule.participantsUpdate.bind(conn);
      conn.groupsUpdate = handlerModule.groupsUpdate.bind(conn);
      conn.onDelete = handlerModule.deleteUpdate.bind(conn);
      conn.onCall = handlerModule.callUpdate.bind(conn);
      conn.connectionUpdate = connectionUpdate.bind(conn);
      conn.credsUpdate = saveCreds.bind(conn, true);
      conn.ev.on('messages.upsert', conn.handler);
      conn.ev.on('group-participants.update', conn.participantsUpdate);
      conn.ev.on('groups.update', conn.groupsUpdate);
      conn.ev.on('message.delete', conn.onDelete);
      conn.ev.on('call', conn.onCall);
      conn.ev.on('connection.update', conn.connectionUpdate);
      conn.ev.on('creds.update', conn.credsUpdate);
      conn.subreloadHandler = creloadHandler;
      isInit = false;
      return true;
    }

    async function connectionUpdate(update) {
      if (handle.cancelled) return;
      const { connection, lastDisconnect, isNewLogin, qr } = update;
      if (isNewLogin) conn.isInit = false;

      // Code-only: cada evento qr es una oportunidad de (re)pedir el
      // código, pero P-B manda pedirlo UNA vez por intento. El qr
      // repetido solo re-registra el mismo código vigente.
      if (qr) {
        try {
          await ensurePairingCode();
        } catch (e) {
          testLog(uniqid, `error al pedir el código: ${e?.message || e}`);
        }
      }

      if (connection === 'close') {
        clearStabilityTimer();
        const statusCode = lastDisconnect?.error?.output?.statusCode || lastDisconnect?.error?.output?.payload?.statusCode;
        // Límite de reintentos de conexión (3): sin bucles infinitos.
        if (conn.user && reconnects >= MAX_RECONNECTS) {
          notifyTestEvent({ number: uniqid, title: '⚠️ Desconectado', detail: 'Se agotaron los reintentos de conexión.', kind: 'retries-exhausted', statusCode });
          await emit({ type: 'closed', kind: 'retries-exhausted', statusCode, retries: reconnects });
          testSubBots.delete(uniqid);
          finishPending();
          return;
        }
        // Fase de vínculo: aún no hay conn.user y el socket se cerró
        // antes de vincular. Se reintenta en silencio hasta 3 veces;
        // el código se reutiliza vigente (P-B), no se pide otro.
        if (!conn.user && !conn.fstop && (statusCode === DisconnectReason.timedOut || statusCode === DisconnectReason.connectionClosed || statusCode === DisconnectReason.connectionLost)) {
          linkRestarts++;
          if (linkRestarts >= MAX_LINK_RESTARTS) {
            testLog(uniqid, `vínculo agotado tras ${linkRestarts} reinicios`);
            await emit({ type: 'closed', kind: 'link-timeout', statusCode });
            try {
              conn.ws.close();
            } catch {}
            testSubBots.delete(uniqid);
            finishPending();
            return;
          }
          await creloadHandler(true).catch(console.error);
          return;
        }
        if (statusCode == 405 || statusCode == 404) {
          // Un 405 puede ser solo la versión vieja de WhatsApp Web:
          // se reintenta UNA vez con la versión fresca, SIN borrar
          // la sesión. Si vuelve a dar 405 con la versión fresca,
          // es sesión mala: se guarda copia, se borra el .json y se
          // vuelve a vincular desde cero (código nuevo).
          if (!retried405) {
            retried405 = true;
            await creloadHandler(true).catch(console.error);
            return;
          }
          try {
            await saveCreds();
          } catch {}
          const backup = backupTestSession(uniqid);
          try {
            fs.unlinkSync(testSessionFile(uniqid));
          } catch {}
          notifyTestEvent({ number: uniqid, title: '⚠️ Desconectado', detail: `Sesión inválida (405 con versión fresca). Se guardó copia de la sesión${backup ? ` en ${path.basename(backup)}` : ''} y se borró el archivo, hay que volver a vincular con .code2.`, kind: 'bad-405', statusCode });
          handle.code = null;
          handle.codeAt = 0;
          testSubBots.delete(uniqid);
          finishPending();
          return start();
        }
        if (statusCode === DisconnectReason.badSession) {
          try {
            await saveCreds();
          } catch {}
          const backup = backupTestSession(uniqid);
          try {
            fs.unlinkSync(testSessionFile(uniqid));
          } catch {}
          notifyTestEvent({ number: uniqid, title: '⚠️ Desconectado', detail: `Sesión inválida (bad-session). Se guardó copia de la sesión${backup ? ` en ${path.basename(backup)}` : ''} y se borró el archivo, hay que volver a vincular con .code2.`, kind: 'bad-session', statusCode });
          await emit({ type: 'closed', kind: 'bad-session', statusCode });
          testSubBots.delete(uniqid);
          finishPending();
          return;
        } else if (statusCode === DisconnectReason.loggedOut) {
          // Gate 401 (#606, reutilizado): mismo orden que el
          // productivo — detalle explícito, contador consecutivo,
          // reset solo tras 30 s estables, y reintento solo si la
          // sesión llegó a abrir o tiene identidad guardada.
          const detail401 = streamErrorDetail(lastDisconnect?.error);
          const hardLogout = HARD_LOGOUT_RE.test(detail401);
          consecutive401++;
          if (!hardLogout && (hasEverOpened || hadRegisteredCreds) && consecutive401 < 2) {
            await creloadHandler(true).catch(console.error);
            return;
          }
          // Purga: primero flush de creds, luego copia de la sesión
          // (P-E) y borrado del .json. Sin la copia, el 401 se lleva
          // la única evidencia de qué tenía la sesión. La edad se lee
          // ANTES del flush: saveCreds reescribe el .json y su mtime
          // pasaría a ser "ahora".
          const sessionAgeMs = testSessionAgeMs(uniqid);
          const keys = testKeyPresence(state.creds);
          try {
            await saveCreds();
          } catch {}
          const backup = backupTestSession(uniqid);
          const diag = ` [sesión: ${formatSubBotAge(sessionAgeMs)} · browser: ${connectionOptions.browser.join('/')} · claves: ${keys}]${detail401 ? ` · detalle 401: ${detail401.slice(0, 200)}` : ''}`;
          const newSessionNote = sessionAgeMs != null && sessionAgeMs < 3600000
            ? ' La sesión tenía menos de 1 hora: WhatsApp está revocando sesiones nuevas en esta cuenta.'
            : '';
          const count401 = recordTest401(uniqid);
          try {
            fs.unlinkSync(testSessionFile(uniqid));
          } catch {}
          if (count401 >= TEST_REPEATED_401_MIN) {
            notifyTestEvent({ number: uniqid, title: '⚠️ Desconectado', detail: `Este número de prueba se cerró ${count401} veces con 401 en 30 min. La cuenta puede estar marcada por WhatsApp: mejor dejarla reposar antes de volver a probar. Se guardó copia de la sesión${backup ? ` en ${path.basename(backup)}` : ''} y se borró el archivo.${newSessionNote}${diag}`, kind: 'logged-out-repeated', statusCode });
            await emit({ type: 'closed', kind: 'logged-out-repeated', statusCode, count: count401 });
          } else {
            notifyTestEvent({ number: uniqid, title: '⚠️ Desconectado', detail: `Sesión cerrada desde el teléfono (logged-out). Se guardó copia de la sesión${backup ? ` en ${path.basename(backup)}` : ''} y se borró el archivo, hay que volver a vincular con .code2.${newSessionNote}${diag}`, kind: 'logged-out', statusCode });
            await emit({ type: 'closed', kind: 'logged-out', statusCode, count: count401 });
          }
          testSubBots.delete(uniqid);
          finishPending();
        } else if (statusCode === DisconnectReason.connectionReplaced) {
          notifyTestEvent({ number: uniqid, title: '⚠️ Desconectado', detail: 'Conexión reemplazada por otra sesión.', kind: 'replaced', statusCode });
          await emit({ type: 'closed', kind: 'replaced', statusCode });
          testSubBots.delete(uniqid);
          finishPending();
        } else if (statusCode === DisconnectReason.restartRequired) {
          await creloadHandler(true).catch(console.error);
        } else if (statusCode === DisconnectReason.connectionClosed) {
          if (conn.fstop) {
            notifyTestEvent({ number: uniqid, title: '⏸️ Detenido', detail: 'Se detuvo con .stop2. La sesión .json se conserva: usa .code2 para reconectarlo sin código nuevo.', kind: 'stopped', statusCode, whatsapp: false });
            await emit({ type: 'closed', kind: 'stopped', statusCode });
            testSubBots.delete(uniqid);
            finishPending();
          } else {
            await emit({ type: 'closed', kind: 'closed', statusCode });
            await creloadHandler(true).catch(console.error);
          }
        } else if (statusCode === DisconnectReason.connectionLost || statusCode === DisconnectReason.timedOut) {
          await emit({ type: 'closed', kind: statusCode === DisconnectReason.timedOut ? 'timeout' : 'lost', statusCode });
          await creloadHandler(true).catch(console.error);
        } else {
          // Códigos no contemplados (p. ej. 503 del servidor): son
          // transitorios, se reintenta la conexión. El límite de 3
          // reintentos (arriba) evita el bucle si no se recupera.
          notifyTestEvent({ number: uniqid, title: '⚠️ Desconectado', detail: 'Motivo desconocido.', kind: 'unknown', statusCode });
          await emit({ type: 'closed', kind: 'unknown', statusCode, connection });
          await creloadHandler(true).catch(console.error);
        }
        return;
      }

      if (global.db.data == null && typeof loadDatabase === 'function') loadDatabase();
      if (connection === 'open') {
        // El 405 posterior es un caso nuevo y merece su propio
        // reintento con versión fresca. El 401 NO se resetea aquí
        // (gate #606): solo tras 30 s estables con el mismo socket.
        retried405 = false;
        hasEverOpened = true;
        armStabilityTimer();
        conn.isInit = true;
        testSubBots.set(uniqid, handle);
        finishPending();
        await emit({ type: 'connected', webOnly: handle.webOnly });
        testLog(uniqid, `conectado browser=${connectionOptions.browser.join('/')} sesión=${formatSubBotAge(testSessionAgeMs(uniqid))}`);
        // P-F: UN solo aviso de estado al dueño, 15 s después del
        // primer open del intento (como el welcome del principal).
        // No es la clave del panel (la vía de prueba no la usa) y no
        // es un mensaje instantáneo al conectar: un cliente real no
        // manda nada al conectar.
        if (!openNoteSent) {
          openNoteSent = true;
          setTimeout(() => {
            if (handle.cancelled || handle.stopped || conn.fstop) return;
            try {
              const ownerNumber = global.owner?.[0]?.[0];
              if (ownerNumber && global.conn?.user) {
                const text = `🧪 *Prueba .code2 — sub-bot ${uniqid} conectado*\nSesión de un solo archivo, tupla ${connectionOptions.browser.join('/')}${handle.webOnly ? ' (modo Web, sin flip a Android)' : ''}. No se mandó clave de panel (la vía de prueba no la usa). Deja el número quieto 30-60 min antes de probar comandos: si cae solo, es la sesión; si cae al usarlo, es el uso.`;
                global.conn.sendMessage(ownerNumber + '@s.whatsapp.net', { text }).catch(() => {});
              }
            } catch {}
          }, TEST_OWNER_NOTE_DELAY_MS);
        }
        reconnects = 0;
        await creloadHandler(false).catch(console.error);
      }
    }

    await creloadHandler(false);
    return handle;
  }

  return start();
}

// Detiene el sub-bot de prueba (.stop2): cierra el socket y lo saca
// del registro, SIN borrar la sesión .json (así .code2 reconecta sin
// código nuevo). No toca jadibts/ ni global.conns. Devuelve true si
// había un sub-bot de prueba que detener.
export function disconnectTestSubBot(number) {
  const clean = normalizeTestNumber(number);
  if (!clean) return false;
  const handle = testSubBots.get(clean) || pendingTestBots.get(clean);
  if (!handle) return false;
  handle.stopped = true;
  handle.finished = true;
  if (pendingTestBots.get(clean) === handle) pendingTestBots.delete(clean);
  testSubBots.delete(clean);
  try {
    if (handle.conn) {
      handle.conn.fstop = true;
      handle.conn.ws?.close();
      handle.conn.ev?.removeAllListeners();
    }
  } catch {}
  try {
    reportError({
      bot: String(clean),
      plugin: 'subbottest.js',
      command: `prueba .code2 ${clean}`,
      user: null,
      chat: null,
      message: '⏸️ Detenido con .stop2. La sesión .json se conserva.',
      stack: 'kind=stopped',
    });
  } catch {}
  return true;
}
