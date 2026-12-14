import fs from 'fs';
import { chatObscurify } from '../src/libraries/obscurify.js';
import { canonicalUserJid } from '../src/libraries/lid.js';

let handler = async (m, { conn, text, command }) => {

    const datas = global;
    const idioma = datas.db.data.users[m.sender]?.language || global.defaultLenguaje;
    const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`));
    const tradutor = _translate.plugins.herramientas_chatgpt;

  // B19: el historial vive en users[<clave>].chatHistory; la clave es el
  // JID canónico para no partir el historial en dos (LID y PN) cuando el
  // mapeo LID se aprende entre mensajes.
  const senderKey = canonicalUserJid(conn, m.sender);

  try {

    if (command === 'delmemoryia' || command === 'borrarmemoriaai') {
      if (!global.db.data.users) global.db.data.users = {};
      if (!global.db.data.users[senderKey]) global.db.data.users[senderKey] = {};
      global.db.data.users[senderKey].chatHistory = [];
      if (typeof global.db.write === 'function') global.db.write();
      return m.reply(tradutor.texto5);
    }

    if (!text) return m.reply(tradutor.texto1[0]);

    // Reparado: el backend anterior (POST a api.manaxu.my.id, HTTP 500)
    // está muerto. Ahora usa Obscurify AI en modo invitado
    // (src/libraries/obscurify.js), sin API key. El historial de chat
    // (últimos 10 mensajes en la DB) se conserva y se antepone como
    // contexto en el propio prompt. Se eliminó el "system prompt"
    // jailbreak que se descargaba de GitHub (era parte del backend
    // muerto) y la clave `key-manaxu-free`.
    const result = await obscurifySession(text, senderKey, tradutor.texto6);
    m.reply(result);
  } catch (error) {
    import('../src/libraries/errorReport.js').then(({ reportCaughtError }) => reportCaughtError(typeof m !== 'undefined' ? m : null, typeof conn !== 'undefined' ? conn : null, error)).catch(() => {});
    console.error('[❌ ERROR GENERAL]', error);
    m.reply(tradutor?.texto4);
  }
};

handler.help = ['exploit', 'delmemoryia'];
handler.tags = ['ai'];
// Fase 3: con el interruptor global activado (.limit on), cada uso cuesta 1 💎.
handler.limit = 1;
// 2026-12-14: .ia2 deja de ser alias de exploit: ahora es la IA actual
// (tools-chatgpt.js). Exploit conserva xexploit/exploit y su memoria.
handler.command = /^(xexploit|exploit|delmemoryia|borrarmemoriaai)$/i;
export default handler;

function getUserHistory(sender) {
  if (!global.db.data.users) global.db.data.users = {};
  if (!global.db.data.users[sender]) {
    global.db.data.users[sender] = {};
  }
  if (!global.db.data.users[sender].chatHistory) {
    global.db.data.users[sender].chatHistory = [];
  }
  return global.db.data.users[sender].chatHistory;
}

function saveUserMessage(sender, role, content) {
  if (!content || typeof content !== 'string') return;
  if (!global.db.data.users) global.db.data.users = {};
  if (!global.db.data.users[sender]) global.db.data.users[sender] = {};
  if (!global.db.data.users[sender].chatHistory) global.db.data.users[sender].chatHistory = [];

  global.db.data.users[sender].chatHistory.push({ role, content });

  if (global.db.data.users[sender].chatHistory.length > 10) {
    global.db.data.users[sender].chatHistory = global.db.data.users[sender].chatHistory.slice(-10);
  }

  if (typeof global.db.write === 'function') global.db.write();
}

async function obscurifySession(prompt, sender, fallbackError = '⚠️ Ocurrió un error al contactar con la API.') {
  saveUserMessage(sender, 'user', prompt);
  const messages = getUserHistory(sender);
  // Obscurify solo acepta un prompt de texto: el historial se antepone
  // como contexto (sin el mensaje actual, que va al final).
  const history = messages.slice(0, -1).map((msg) => `${msg.role === 'assistant' ? 'Asistente' : 'Usuario'}: ${msg.content}`).join('\n');
  const fullPrompt = history ? `Conversación anterior:\n${history}\n\nUsuario: ${prompt}` : prompt;

  try {
    const { content } = await chatObscurify(fullPrompt);
    saveUserMessage(sender, 'assistant', content);
    return content;
  } catch (err) {
    console.error('❌ API Error:', err.message);
    return fallbackError;
  }
}
