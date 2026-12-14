// Comando de prueba de la IA de BotzApi (Claude) con personalización + memoria por chat.
// - Personalidad fija en `system` en cada llamada (probado en vivo: Claude la sostiene).
// - Memoria: el historial vive en la BD del bot por chat (chats[m.chat].testiaHistory)
//   y se antepone como contexto en `question` (Claude no tiene memoria de
//   servidor: el `sessionId` se ignora, probado en vivo).
// - Sin API key: https://host.optikl.ink/ai/claude
// - `.testia reset` borra la memoria de ese chat.

import { sendIaAnswer } from '../src/libraries/rich-style.js';

const SYSTEM_PROMPT = 'Eres TheMystic-Bot, un bot de WhatsApp creado por Bruno. Responde siempre como TheMystic-Bot.';
const API_URL = 'https://host.optikl.ink/ai/claude';
const MAX_EXCHANGES = 8; // últimos 8 intercambios = 16 entradas en el historial

let handler = async (m, { conn, text, usedPrefix }) => {
  try {
    if (!text) {
      return m.reply(`[ ❗ ] Uso del comando.\n—◉ ${usedPrefix}testia <pregunta>\n📌 Ejemplo: ${usedPrefix}testia hola, ¿quién eres?\n—◉ ${usedPrefix}testia reset _(borra la memoria de este chat)_`);
    }

    if (!global.db.data.chats) global.db.data.chats = {};
    if (!global.db.data.chats[m.chat]) global.db.data.chats[m.chat] = {};
    let chat = global.db.data.chats[m.chat];
    if (!Array.isArray(chat.testiaHistory)) chat.testiaHistory = [];
    const history = chat.testiaHistory;

    if (text.trim().toLowerCase() === 'reset') {
      chat.testiaHistory = [];
      if (typeof global.db.write === 'function') global.db.write();
      return m.reply('✅ Historial de #testia borrado en este chat. Puedes empezar de nuevo.');
    }

    const historyText = history.map((msg) => `${msg.role === 'assistant' ? 'Asistente' : 'Usuario'}: ${msg.text}`).join('\n');
    const question = historyText ? `Historial:\n${historyText}\nUsuario ahora: ${text}` : text;

    // "Escribiendo..." mientras la IA piensa (como .ia, Fase 2).
    try { conn.sendPresenceUpdate('composing', m.chat); } catch {}
    const res = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question, system: SYSTEM_PROMPT })
    });
    if (!res.ok) throw new Error(`BotzApi HTTP ${res.status}`);
    const j = await res.json();
    const answer = j?.data?.answer?.trim();
    if (!j?.success || !answer) throw new Error('BotzApi: respuesta vacía o sin éxito');

    history.push({ role: 'user', text });
    history.push({ role: 'assistant', text: answer });
    if (history.length > MAX_EXCHANGES * 2) chat.testiaHistory = history.slice(-MAX_EXCHANGES * 2);
    if (typeof global.db.write === 'function') global.db.write();

    // Fase 6 estilos: texto normal con personalidad; AIRich solo si
    // la respuesta trae código o tabla (Android; Web/iOS texto).
    try { conn.sendPresenceUpdate('paused', m.chat); } catch {}
    await sendIaAnswer(conn, m, answer);
  } catch (error) {
    import('../src/libraries/errorReport.js').then(({ reportCaughtError }) => reportCaughtError(typeof m !== 'undefined' ? m : null, typeof conn !== 'undefined' ? conn : null, error)).catch(() => {});
    try { conn.sendPresenceUpdate('paused', m.chat); } catch {}
    console.error('[❌ ERROR testia]', error);
    m.reply('⚠️ No pude contactar con la IA, inténtalo de nuevo en un momento.');
  }
};

handler.help = ['testia <texto>', 'testia reset'];
handler.tags = ['ai'];
// Fase 3: con el interruptor global activado (.limit on), cada uso cuesta 1 💎.
handler.limit = 1;
handler.command = /^(testia)$/i;
export default handler;
