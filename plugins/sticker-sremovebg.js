import fs from 'fs';
import { enhanzoRemoveBg } from '../src/libraries/enhanzo.js';
import { sticker } from '../src/libraries/sticker.js';
import { reportCaughtError } from '../src/libraries/errorReport.js';

const handler = async (m, { conn, command, usedPrefix }) => {
  const idioma = global.db.data.users[m.sender]?.language || global.defaultLenguaje;
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`));
  const tradutor = _translate.plugins.sticker_sremovebg;

  const q = m.quoted ? m.quoted : m;
  const mime = (q.msg || q).mimetype || q.mediaType || '';
  if (!/image\/(jpe?g|png|webp)/.test(mime)) {
    throw tradutor.texto2.replace('{prefix}', usedPrefix).replace('{command}', command);
  }

  await m.reply(tradutor.texto3);
  try {
    const img = await q.download();
    const result = await enhanzoRemoveBg(img, { mimetype: mime });
    if (/^sremovebg$/i.test(command)) {
      const stickerr = await sticker(result, false, global.packname, global.author);
      await conn.sendFile(m.chat, stickerr, 'sticker.webp', '', m, { asSticker: true });
    } else {
      // PNG con alpha como documento para conservar la transparencia.
      await conn.sendMessage(m.chat, {
        document: result,
        mimetype: 'image/png',
        fileName: 'sin-fondo.png'
      }, { quoted: m });
    }
  } catch (e) {
    reportCaughtError(m, conn, e);
    throw tradutor.texto1;
  }
};

handler.command = /^(sremovebg|removebg|nobg)$/i;
handler.help = ['sremovebg', 'removebg', 'nobg'];
handler.tags = ['sticker'];
export default handler;
