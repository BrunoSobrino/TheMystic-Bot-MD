// Aviso de reinicio editable: al ejecutar .restart se guarda la
// clave COMPLETA del mensaje de aviso en un archivo de sesión que
// sobrevive al reinicio; al volver a conectar, main.js (o el
// sub-bot que mandó el aviso) edita ese mismo mensaje a "reinicio
// terminado" y limpia el registro.
//
// En grupo la clave de edición necesita `participant` (el JID del
// bot que mandó el aviso): sin él WhatsApp ignora la edición en
// silencio (sendMessage resuelve igual, pero el mensaje no cambia).
// En privado no hay participant y por eso ahí sí editaba. Ojo:
// Baileys devuelve el participant FUERA de `key`
// (aviso.participant, no aviso.key.participant), así que hay que
// guardarlo aparte junto con las formas PN/LID del bot y la cita
// original, para reconstruir la edición tal como salió el aviso.
//
// Si la edición falla de verdad (error al enviar, o el aviso ya
// pasó la ventana de edición de WhatsApp), se manda el texto como
// mensaje nuevo citado y el fallo queda en el panel (Errores), sin
// logs extra en consola.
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
// ya sale y no hay espera.
const EDIT_RETRY_DELAYS_MS = [0, 2500, 6000];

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

const cleanKey = (key, { chat, id, participant } = {}) => {
  const clean = {
    remoteJid: normalizeJid(key?.remoteJid) || chat || null,
    fromMe: key?.fromMe !== false,
    id: key?.id || id || null,
  };
  const part = normalizeJid(key?.participant) || normalizeJid(participant);
  if (part) clean.participant = part;
  const partAlt = normalizeJid(key?.participantAlt);
  if (partAlt && partAlt !== clean.participant) clean.participantAlt = partAlt;
  const remoteAlt = normalizeJid(key?.remoteJidAlt);
  if (remoteAlt && remoteAlt !== clean.remoteJid) clean.remoteJidAlt = remoteAlt;
  return clean.remoteJid && clean.id ? clean : null;
};

// Formas de identidad de un bot (PN y LID), normalizadas y sin
// duplicados. Sirven para saber si el aviso lo mandó ESTE bot o un
// sub-bot: editar con otro bot no funciona (no es el autor).
const identityForms = (forms) => [...new Set((Array.isArray(forms) ? forms : [forms]).map(normalizeJid).filter(Boolean))];

const connForms = (conn) => identityForms([conn?.user?.id, conn?.user?.lid, conn?.user?.jid]);

export function saveRestartNotice({ chat, id, language, key, participant, bot, quoted } = {}) {
  const clean = cleanKey(key, { chat, id, participant });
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

const restartDoneText = (language) => {
  try {
    const translate = JSON.parse(fs.readFileSync(`./src/languages/${language || global.defaultLenguaje || 'es'}.json`, 'utf8'));
    return translate.plugins.owner_restart.texto3;
  } catch {
    return '*[ ✅ ] Reinicio terminado.*';
  }
};

// Clave de edición reconstruida: la guardada, completando el
// participant en grupo si el aviso es de antes de este arreglo (o
// Baileys no lo devolvió) con la identidad actual del bot, y la
// forma alterna PN/LID si se conoce.
const buildEditKey = (notice, conn) => {
  const key = cleanKey(notice.key, { chat: notice.chat, id: notice.id }) || {
    remoteJid: notice.chat,
    fromMe: true,
    id: notice.id,
  };
  const isGroup = typeof key.remoteJid === 'string' && key.remoteJid.endsWith('@g.us');
  const forms = connForms(conn);
  if (isGroup && !key.participant && forms.length) key.participant = forms[0];
  if (key.participant && !key.participantAlt) {
    const alt = forms.find((form) => form !== key.participant);
    if (alt) key.participantAlt = alt;
  }
  return key;
};

const buildQuoted = (notice) => {
  const quotedKey = cleanKey(notice.quoted?.key, {});
  if (!quotedKey || typeof notice.quoted?.text !== 'string' || !notice.quoted.text) return null;
  return { key: quotedKey, message: { conversation: notice.quoted.text } };
};

let editing = false;

// Edita el aviso guardado a "reinicio terminado". Devuelve
// 'edited', 'fallback' (mensaje nuevo) o false (sin aviso, aviso
// de otro bot que aún puede editarlo, o fallo total: en ese caso
// el registro se conserva para reintentar en la próxima conexión,
// hasta que caduca). Nunca lanza: el arranque no se rompe por esto.
export async function editRestartNotice(conn, { requireBotMatch = false } = {}) {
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
      const editKey = buildEditKey(notice, conn);
      for (const delay of EDIT_RETRY_DELAYS_MS) {
        if (delay) await sleep(delay);
        try {
          await conn.sendMessage(notice.chat, { text, edit: editKey }, options);
          clearRestartNotice();
          return 'edited';
        } catch (e) {
          lastError = e;
        }
      }
    } else {
      lastError = new Error('aviso fuera de la ventana de edición de WhatsApp');
    }
    // Respaldo: mensaje nuevo con el mismo texto (citado si se
    // guardó la cita), para que el grupo/privado sí vea que el
    // reinicio terminó aunque la edición no haya salido.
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

export default { saveRestartNotice, readRestartNotice, clearRestartNotice, editRestartNotice };
