import fs from 'fs';
import { img2img } from '../src/libraries/nanobanana.js';
import { reportError } from '../src/libraries/errorReport.js';

const handler = async (m, { conn, text, usedPrefix, command }) => {
  const idioma = global.db.data.users[m.sender]?.language || global.defaultLenguaje;
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.ia_nanobanana

  const q = m.quoted ? m.quoted : m;
  const mime = (q.msg || q).mimetype || q.mediaType || '';

  if (!/image/g.test(mime)) throw tradutor.texto1;
  if (!text) throw tradutor.texto2;

  const data = await q.download?.();

  try {
    const resultBuffer = await img2img(data, text);
    await conn.sendMessage(m.chat, { image: resultBuffer, caption: tradutor.texto3 }, { quoted: m });
  } catch (error) {
    // Detalle al panel Errores, sin consola; en chat, error claro.
    try {
      reportError({
        bot: conn?.user?.id || null,
        plugin: 'ia-nanobanana.js',
        command,
        user: m.sender,
        chat: m.chat,
        message: `[nanobanana] ${error?.message || error}`,
        stack: error?.stack || null,
      });
    } catch {}
    throw error?.code === 'NANOBANANA_LIMIT' ? (tradutor.texto5 || tradutor.texto4) : tradutor.texto4;
  }
};

handler.help = ['nanobanana <prompt>'];
handler.tags = ['ai'];
// Fase 3: con el interruptor global activado (.limit on), cada uso cuesta 1 💎.
handler.limit = 1;
handler.command = ['nanobanana'];
export default handler;
