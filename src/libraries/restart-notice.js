// Aviso de reinicio editable: al ejecutar .restart se guarda la
// clave COMPLETA del mensaje de aviso en un archivo de sesión que
// sobrevive al reinicio; al volver a conectar, main.js (o el
// sub-bot que mandó el aviso) edita ese mismo mensaje a "reinicio
// terminado" y limpia el registro.
//
// En grupo la clave de edición necesita `participant` (el JID del
// bot que mandó el aviso) en la forma canónica del grupo según su
// `addressing_mode` (LID en grupos `lid`, PN en grupos `pn`): con
// la forma contraria WhatsApp descarta la edición. Baileys2027
// (PR #26) ya devuelve esa clave canónica dentro de `key`
// (`key.participant` + `key.participantAlt` + `key.addressingMode`)
// y reescribe el `protocolMessage.key.participant` al relay; aquí
// se guarda tal cual y, para avisos viejos guardados con la forma
// PN (PR #667), se corrige a LID si el grupo es `lid` (y al revés).
//
// Dos causas más de que la edición no saliera en grupo:
// 1. La sesión single-file persiste con flush diferido (3 s): el
//    aviso de grupo crea/rota la sender-key y, si el proceso muere
//    con el SIGTERM del reset antes del flush, al volver la
//    iteración reutilizada hace que WhatsApp descarte la edición
//    como duplicada. Por eso .restart espera el flush real de la
//    sesión (principal y sub-bots) antes de pedir el reset.
// 2. `sendMessage` no espera el ack del servidor: una edición
//    rechazada llega después como `messages.update` con status
//    ERROR y nadie la escuchaba, así que el registro se limpiaba
//    creyendo que había editado. Ahora se escucha ese evento: el
//    registro solo se limpia con la edición confirmada (status
//    >= SERVER_ACK) o con el mensaje nuevo de respaldo ya enviado;
//    si la edición da ERROR o no se confirma en la ventana de ack,
//    se manda "reinicio terminado" como mensaje nuevo citado y el
//    fallo queda en el panel (Errores), sin logs extra en consola.
//    Ojo: en grupo la confirmación de una edición exitosa llega
//    asociada al id del mensaje ORIGINAL editado, no al del stanza
//    de edición (verificado en panel 2026-12-14: la edición salió
//    y aun así se mandó el respaldo duplicado). Por eso se acepta
//    confirmación por ambos ids y también la llegada del mensaje
//    editado por `messages.upsert`.
import fs from 'fs';
import path from 'path';
import { reportError } from './errorReport.js';

const noticeFile = () => path.join(global.authFile || './src/session', 'restart-notice.json');

// WhatsApp solo deja editar unos minutos tras mandar el mensaje;
// pasado ese plazo la edición se ignora en silencio, así que se va
// directo al mensaje nuevo de respaldo.
const EDIT_WINDOW_MS = 14 * 60 * 1000;
// Un aviso más viejo que esto ya no se persigue (p. ej. el sub-bot
// que lo mandó nunca volvió a conectar): se limpia y listo.
const NOTICE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
// Reintentos de edición al reconectar: justo al abrir la conexión
// el envío a grupo puede fallar de forma transitoria (metadata /
// claves del grupo aún sin cargar). En privado el primer intento
// ya sale y no hay espera. Solo se reintenta si el envío lanza;
// un ack ERROR del servidor es rechazo definitivo y va directo al
// respaldo.
const EDIT_RETRY_DELAYS_MS = [0, 2500, 6000];
// Ventana para que el servidor confirme la edición (ack). Sin
// confirmación en este plazo se asume que no se aplicó y se manda
// el respaldo; el registro no se limpia antes. Amplia a propósito:
// justo al reconectar el ack puede tardar, y un respaldo de más
// (mensaje duplicado) es peor que esperar unos segundos.
const EDIT_ACK_TIMEOUT_MS = 20000;
// Si llega un ERROR pero la edición en realidad sí salió, la
// confirmación puede venir justo detrás: se espera esta gracia
// antes de declarar el rechazo y mandar el respaldo.
const EDIT_ERROR_GRACE_MS = 1500;
// Tope de espera del flush de sesión antes del reset: persistir
// es rápido (un JSON atómico), pero un disco colgado no debe
// atrapar el .restart para siempre.
const FLUSH_TIMEOUT_MS = 5000;
// WAMessageStatus: ERROR = 0, PENDING = 1, SERVER_ACK = 2.
const STATUS_ERROR = 0;
const STATUS_SERVER_ACK = 2;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// JID sin sufijo de dispositivo (`521...:5@s.whatsapp.net` ->
// `521...@s.whatsapp.net`): la forma con la que WhatsApp identifica
// al autor de un mensaje de grupo.
const normalizeJid = (jid) => {
  if (!jid || typeof jid !== 'string') return null;
  const [user, domain] = jid.split('@');
  if (!user || !domain) return null;
  return `${user.split(':')[0]}@${domain}`;
};

const normalizeMode = (mode) => (mode === 'lid' || mode === 'pn' ? mode : null);

const cleanKey = (key, { chat, id, participant, participantAlt, addressingMode } = {}) => {
  const clean = {
    remoteJid: normalizeJid(key?.remoteJid) || chat || null,
    fromMe: key?.fromMe !== false,
    id: key?.id || id || null,
  };
  const part = normalizeJid(key?.participant) || normalizeJid(participant);
  if (part) clean.participant = part;
  const partAlt = normalizeJid(key?.participantAlt) || normalizeJid(participantAlt);
  if (partAlt && partAlt !== clean.participant) clean.participantAlt = partAlt;
  const remoteAlt = normalizeJid(key?.remoteJidAlt);
  if (remoteAlt && remoteAlt !== clean.remoteJid) clean.remoteJidAlt = remoteAlt;
  const mode = normalizeMode(key?.addressingMode) || normalizeMode(addressingMode);
  if (mode) clean.addressingMode = mode;
  return clean.remoteJid && clean.id ? clean : null;
};

// Formas de identidad de un bot (PN y LID), normalizadas y sin
// duplicados. Sirven para saber si el aviso lo mandó ESTE bot o un
// sub-bot: editar con otro bot no funciona (no es el autor).
const identityForms = (forms) => [...new Set((Array.isArray(forms) ? forms : [forms]).map(normalizeJid).filter(Boolean))];

const connForms = (conn) => identityForms([conn?.user?.id, conn?.user?.lid, conn?.user?.jid]);

export function saveRestartNotice({ chat, id, language, key, participant, participantAlt, addressingMode, bot, quoted } = {}) {
  const clean = cleanKey(key, { chat, id, participant, participantAlt, addressingMode });
  if (!clean) return false;
  try {
    const file = noticeFile();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const notice = {
      chat: clean.remoteJid,
      id: clean.id,
      key: clean,
      bot: identityForms(bot),
      language: language || null,
      at: Date.now(),
    };
    if (clean.addressingMode) notice.addressingMode = clean.addressingMode;
    // Cita original (el `.restart` de quien lo pidió), solo lo
    // mínimo para reconstruirla al editar / al mandar el respaldo.
    const quotedKey = cleanKey(quoted?.key, {});
    if (quotedKey && typeof quoted?.text === 'string' && quoted.text) {
      notice.quoted = { key: quotedKey, text: quoted.text.slice(0, 500) };
    }
    fs.writeFileSync(file, JSON.stringify(notice));
    return true;
  } catch {
    return false;
  }
}

export function readRestartNotice() {
  try {
    const data = JSON.parse(fs.readFileSync(noticeFile(), 'utf8'));
    return data?.chat && data?.id ? data : null;
  } catch {
    return null;
  }
}

export function clearRestartNotice() {
  try {
    fs.unlinkSync(noticeFile());
  } catch {}
}

// Flush real de las sesiones antes del reset de .restart: la del
// bot que recibió el comando, la del principal y las de los
// sub-bots conectados (el proceso entero muere con el SIGTERM, así
// que cualquier sender-key sin persistir se pierde). Cada conn
// expone `flushSession` (el `flush` del auth single-file de
// Baileys2027, cableado en main.js/subbot.js); si no está (Baileys
// viejo o sesión multi-archivo heredada) se cae a `credsUpdate`,
// cuyo saveCreds también hace flush en el single-file. Espera
// acotada y nunca lanza: si el flush falla o tarda, el reinicio
// sigue igual (peor sería no reiniciar).
export async function flushRestartSessions(conn, { timeoutMs = FLUSH_TIMEOUT_MS } = {}) {
  const conns = [...new Set([conn, global.conn, ...(Array.isArray(global.conns) ? global.conns : [])].filter(Boolean))];
  const flushes = conns.map(async (c) => {
    const flush = typeof c.flushSession === 'function' ? c.flushSession : c.credsUpdate;
    if (typeof flush !== 'function') return false;
    await flush.call(c);
    return true;
  });
  let timer;
  try {
    const results = await Promise.race([
      Promise.allSettled(flushes),
      new Promise((resolve) => { timer = setTimeout(() => resolve(null), timeoutMs); }),
    ]);
    return Array.isArray(results) && results.some((r) => r.status === 'fulfilled' && r.value);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

const restartDoneText = (language) => {
  try {
    const translate = JSON.parse(fs.readFileSync(`./src/languages/${language || global.defaultLenguaje || 'es'}.json`, 'utf8'));
    return translate.plugins.owner_restart.texto3;
  } catch {
    return '*[ ✅ ] Reinicio terminado.*';
  }
};

// Modo de direccionamiento real del grupo: el guardado con el
// aviso si viene (Baileys nuevo), o el de la metadata del grupo
// para avisos viejos sin modo. Si la metadata falla, null y se
// conserva el participant guardado.
const groupAddressingMode = async (notice, conn) => {
  const saved = normalizeMode(notice.key?.addressingMode) || normalizeMode(notice.addressingMode);
  if (saved) return saved;
  try {
    const metadata = await conn.groupMetadata(notice.chat);
    return normalizeMode(metadata?.addressingMode);
  } catch {
    return null;
  }
};

// Clave de edición reconstruida: la guardada (canónica si el aviso
// salió con Baileys nuevo), completando el participant en grupo si
// el aviso es de antes de estos arreglos, y corrigiendo su forma
// PN/LID a la canónica del grupo: un aviso viejo guardado con
// participant PN en un grupo `lid` se edita con el LID del bot
// (participantAlt queda con la forma PN), y al revés en grupo `pn`.
const buildEditKey = async (notice, conn) => {
  const key = cleanKey(notice.key, { chat: notice.chat, id: notice.id }) || {
    remoteJid: notice.chat,
    fromMe: true,
    id: notice.id,
  };
  const isGroup = typeof key.remoteJid === 'string' && key.remoteJid.endsWith('@g.us');
  if (!isGroup) return key;
  const forms = identityForms([key.participant, key.participantAlt, ...identityForms(notice.bot), ...connForms(conn)]);
  if (!key.participant && forms.length) key.participant = forms[0];
  const mode = await groupAddressingMode(notice, conn);
  if (mode) {
    key.addressingMode = mode;
    const canonical = forms.find((form) => form.endsWith(mode === 'lid' ? '@lid' : '@s.whatsapp.net'));
    if (canonical && canonical !== key.participant) {
      key.participantAlt = key.participant;
      key.participant = canonical;
    }
  }
  if (key.participant && !key.participantAlt) {
    const alt = forms.find((form) => form !== key.participant);
    if (alt) key.participantAlt = alt;
  }
  if (key.participantAlt === key.participant) delete key.participantAlt;
  return key;
};

const buildQuoted = (notice) => {
  const quotedKey = cleanKey(notice.quoted?.key, {});
  if (!quotedKey || typeof notice.quoted?.text !== 'string' || !notice.quoted.text) return null;
  return { key: quotedKey, message: { conversation: notice.quoted.text } };
};

// Manda la edición y espera la confirmación del servidor:
// sendMessage resuelve al relay, no al ack, y una edición
// rechazada (p. ej. sender-key reutilizada) solo se ve como
// status ERROR en `messages.update`. La confirmación puede llegar
// por tres vías y se acepta cualquiera:
// 1. `messages.update` con el id del stanza de edición.
// 2. `messages.update` con el id del mensaje ORIGINAL editado
//    (así llega en grupo; aceptar solo el id de edición hacía
//    vencer la ventana y mandar el respaldo duplicado aunque la
//    edición sí había salido). Solo cuentan entradas recibidas
//    desde que se mandó la edición, para que un ack viejo del
//    aviso original no confirme nada.
// 3. La llegada del mensaje ya editado por `messages.upsert`
//    (protocolMessage de edición o editedMessage sobre el id
//    original).
// Devuelve 'confirmed', 'error' (rechazo del servidor, tras una
// gracia corta por si la confirmación viene detrás) o
// 'unconfirmed' (silencio total en la ventana). El respaldo solo
// sale con 'error'/'unconfirmed', así que una confirmación
// tardía dentro de la ventana lo cancela. Sin `conn.ev` no hay
// forma de escuchar: se acepta el envío como antes. Lanza solo
// si el propio envío lanza.
const sendEditAndWaitAck = async (conn, chat, content, options, noticeId, ackTimeoutMs) => {
  if (typeof conn.ev?.on !== 'function' || typeof conn.ev?.off !== 'function') {
    await conn.sendMessage(chat, content, options);
    return 'confirmed';
  }
  const seen = [];
  let notify = null;
  const wake = () => { if (notify) notify(); };
  const onUpdate = (updates) => {
    for (const entry of Array.isArray(updates) ? updates : [updates]) {
      if (entry?.key?.id) seen.push({ at: Date.now(), entry });
    }
    wake();
  };
  const onUpsert = (payload) => {
    for (const msg of Array.isArray(payload?.messages) ? payload.messages : []) {
      const protocol = msg?.message?.protocolMessage;
      const editedId = protocol?.key?.id || (msg?.message?.editedMessage ? msg?.key?.id : null);
      if (editedId) seen.push({ at: Date.now(), editedId, remoteJid: msg?.key?.remoteJid });
    }
    wake();
  };
  conn.ev.on('messages.update', onUpdate);
  conn.ev.on('messages.upsert', onUpsert);
  try {
    const sentAt = Date.now();
    const sent = await conn.sendMessage(chat, content, options);
    const ids = new Set([sent?.key?.id, noticeId].filter(Boolean));
    const deadline = Date.now() + ackTimeoutMs;
    let errorAt = null;
    for (;;) {
      let confirmed = false;
      for (const item of seen) {
        if (item.at < sentAt) continue;
        if (item.editedId) {
          if (item.editedId === noticeId && (!item.remoteJid || item.remoteJid === chat)) confirmed = true;
          continue;
        }
        const { entry } = item;
        if (!ids.has(entry.key.id)) continue;
        if (entry.key.remoteJid && entry.key.remoteJid !== chat) continue;
        // Update con el contenido ya editado: confirmación directa.
        if (entry.update?.message) confirmed = true;
        if (typeof entry.update?.status !== 'number') continue;
        if (entry.update.status >= STATUS_SERVER_ACK) confirmed = true;
        else if (entry.update.status === STATUS_ERROR && errorAt === null) errorAt = item.at;
      }
      if (confirmed) return 'confirmed';
      const now = Date.now();
      if (errorAt !== null && now >= errorAt + EDIT_ERROR_GRACE_MS) return 'error';
      const limit = errorAt !== null ? Math.min(deadline, errorAt + EDIT_ERROR_GRACE_MS) : deadline;
      const remaining = limit - now;
      if (remaining <= 0) return errorAt !== null ? 'error' : 'unconfirmed';
      await Promise.race([
        new Promise((resolve) => { notify = resolve; }),
        sleep(remaining),
      ]);
      notify = null;
    }
  } finally {
    conn.ev.off('messages.update', onUpdate);
    conn.ev.off('messages.upsert', onUpsert);
  }
};

let editing = false;

// Edita el aviso guardado a "reinicio terminado". Devuelve
// 'edited' (confirmado por ack), 'fallback' (mensaje nuevo) o
// false (sin aviso, aviso de otro bot que aún puede editarlo, o
// fallo total: en ese caso el registro se conserva para reintentar
// en la próxima conexión, hasta que caduca). Nunca lanza: el
// arranque no se rompe por esto.
export async function editRestartNotice(conn, { requireBotMatch = false, ackTimeoutMs = EDIT_ACK_TIMEOUT_MS, retryDelaysMs = EDIT_RETRY_DELAYS_MS } = {}) {
  const notice = readRestartNotice();
  if (!notice) return false;
  const age = Date.now() - (notice.at || 0);
  if (notice.at && age > NOTICE_MAX_AGE_MS) {
    clearRestartNotice();
    return false;
  }
  // ¿El aviso lo mandó este bot? Si fue un sub-bot, el principal
  // no lo toca: lo edita el sub-bot al conectar (requireBotMatch).
  // Los avisos viejos sin identidad guardada solo los consume el
  // principal, como hasta ahora.
  const savedBot = identityForms(notice.bot);
  if (savedBot.length) {
    const forms = connForms(conn);
    if (!forms.length || !savedBot.some((form) => forms.includes(form))) return false;
  } else if (requireBotMatch) {
    return false;
  }
  if (editing) return false;
  editing = true;
  try {
    const text = restartDoneText(notice.language);
    const quoted = buildQuoted(notice);
    const options = quoted ? { quoted } : undefined;
    let lastError = null;
    if (!notice.at || age <= EDIT_WINDOW_MS) {
      const editKey = await buildEditKey(notice, conn);
      for (const delay of retryDelaysMs) {
        if (delay) await sleep(delay);
        try {
          const result = await sendEditAndWaitAck(conn, notice.chat, { text, edit: editKey }, options, notice.id, ackTimeoutMs);
          if (result === 'confirmed') {
            clearRestartNotice();
            return 'edited';
          }
          lastError = new Error(result === 'error'
            ? 'WhatsApp rechazó la edición del aviso (messages.update ERROR)'
            : 'la edición del aviso no se confirmó (sin ack)');
          // Rechazo o silencio del servidor: reintentar la misma
          // edición no la arregla, se va al mensaje nuevo.
          break;
        } catch (e) {
          lastError = e;
        }
      }
    } else {
      lastError = new Error('aviso fuera de la ventana de edición de WhatsApp');
    }
    // Respaldo: mensaje nuevo con el mismo texto (citado si se
    // guardó la cita), para que el grupo/privado sí vea que el
    // reinicio terminó aunque la edición no haya salido. El
    // registro solo se limpia cuando este mensaje ya salió.
    try {
      await conn.sendMessage(notice.chat, { text }, options);
      clearRestartNotice();
      try {
        reportError({
          bot: conn?.user?.id || null,
          plugin: 'owner-restart',
          command: '.restart',
          chat: notice.chat,
          message: `No se pudo editar el aviso de reinicio (${lastError?.message || lastError}); se mandó como mensaje nuevo.`,
          stack: lastError?.stack || null,
        });
      } catch {}
      return 'fallback';
    } catch (e) {
      try {
        reportError({
          bot: conn?.user?.id || null,
          plugin: 'owner-restart',
          command: '.restart',
          chat: notice.chat,
          message: `No se pudo editar ni reenviar el aviso de reinicio: ${e?.message || e}`,
          stack: e?.stack || null,
        });
      } catch {}
      return false;
    }
  } finally {
    editing = false;
  }
}

export default { saveRestartNotice, readRestartNotice, clearRestartNotice, editRestartNotice, flushRestartSessions };
