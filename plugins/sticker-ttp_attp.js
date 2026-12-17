import fs from 'node:fs';
import { createAnimatedTextSticker, createTextSticker } from '../src/libraries/text-sticker.js';
import { reportError } from '../src/libraries/errorReport.js';

const handler = async (m, { conn, text, usedPrefix, command }) => {
  const idioma = global.db.data.users[m.sender]?.language || global.defaultLenguaje;
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`));
  const tradutor = _translate.plugins.sticker_ttp_attp;
  if (!text) return conn.reply(m.chat, `${tradutor.texto1} ${usedPrefix + command} Mystic-Bot*`, m);

  try {
    // Generación 100% local (sharp/SVG y ffmpeg para attp): la API de
    // Delirius devuelve 404 y ya no se depende de ningún servicio externo.
    let sticker = command === 'attp'
      ? await createAnimatedTextSticker(text)
      : await createTextSticker(text, { color: command === 'ttp2' ? '#e02424' : '#111111' });

    try {
      const { addExif } = await import('../src/libraries/sticker.js');
      sticker = await addExif(sticker, global.packname, global.author, [''], {});
    } catch {
      // Sin EXIF el sticker igual se envía.
    }
    await conn.sendFile(m.chat, sticker, 'sticker.webp', '', m, { asSticker: true });
  } catch (error) {
    reportError({ plugin: 'sticker-ttp_attp.js', command, user: m.sender, chat: m.chat, message: error?.message || String(error), stack: error?.stack });
    await conn.reply(m.chat, tradutor.texto2 || tradutor.texto1, m);
  }
};
handler.command = handler.help = ['ttp', 'ttp2', 'attp'];
handler.tags = ['sticker'];
export default handler;
