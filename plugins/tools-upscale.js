import fs from 'fs';
import { enhanzoEnhance } from '../src/libraries/enhanzo.js';
import { reportCaughtError } from '../src/libraries/errorReport.js';

const handler = async (m, { conn, usedPrefix, command, text }) => {
  const idioma = global.db.data.users[m.sender]?.language || global.defaultLenguaje;
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`));
  const tradutor = _translate.plugins.herramientas_hd;

  const q = m.quoted ? m.quoted : m;
  const mime = (q.msg || q).mimetype || q.mediaType || '';

  if (!mime) throw `${tradutor.texto1} ${usedPrefix + command}*`;
  if (!/image\/(jpe?g|png|webp)/.test(mime)) throw `${tradutor.texto2[0]} (${mime}) ${tradutor.texto2[1]}`;

  // Escala opcional 1-4 (.hd 4); enhance/remini mejoran con face enhance.
  const arg = String(text || '').trim();
  let scale = command === 'upscale' ? 4 : 2;
  if (arg) {
    const value = Number(arg);
    if (!Number.isInteger(value) || value < 1 || value > 4) {
      throw tradutor.texto5.replace('{prefix}', usedPrefix).replace('{command}', command);
    }
    scale = value;
  }

  await m.reply(tradutor.texto3);
  try {
    const img = await q.download();
    const result = await enhanzoEnhance(img, { scale, faceEnhance: true, mimetype: mime });
    await conn.sendMessage(m.chat, { image: result }, { quoted: m });
  } catch (e) {
    reportCaughtError(m, conn, e);
    throw tradutor.texto4;
  }
};

handler.help = ['remini', 'hd', 'enhance', 'upscale'];
handler.tags = ['tools'];
handler.command = ['remini', 'hd', 'enhance', 'upscale'];
export default handler;
