import fs from 'fs';
import { resolveMedia, pickFormat, downloadToBuffer, MAX_VIDEO_BYTES } from '../src/libraries/omdown.js';

const handler = async (m, {conn, text, args, usedPrefix, command}) => {
  const datas = global
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.descargas_tiktok

  if (!text) throw `${tradutor.texto1} _${usedPrefix + command} https://vt.tiktok.com/ZSSm2fhLX/_`;
  if (!/(?:https:?\/{2})?(?:w{3}|vm|vt|t)?\.?tiktok.com\/([^\s&]+)/gi.test(text)) throw `${tradutor.texto2} _${usedPrefix + command} https://vt.tiktok.com/ZSSm2fhLX/_`;

  try {
      // Reparado: el backend anterior (POST a instatiktok.com/api) daba
      // timeout. Ahora usa omdown (src/libraries/omdown.js), que
      // devuelve el video sin marca de agua.
      await m.reply(tradutor.texto3);
      const resolved = await resolveMedia(args[0]);
      const { data } = resolved;
      const format = pickFormat(data, 'video');
      if (!format) {
        // Presentación de fotos (TikTok slideshow sin video): se mandan
        // las imágenes una por una, con tope de 10.
        const slides = Array.isArray(data.slides) ? data.slides : [];
        if (!slides.length) throw new Error('No se pudo obtener enlace de descarga');
        const caption = `*${String(data.title || 'TikTok').replace(/[\n\r]+/g, ' ').trim().slice(0, 120)}*`;
        for (const slide of slides.slice(0, 10)) {
          const slideUrl = slide.url || slide.previewUrl || slide.thumbnailUrl;
          if (!slideUrl) continue;
          try {
            await conn.sendMessage(m.chat, { image: { url: slideUrl }, caption }, { quoted: m });
          } catch {}
        }
        return;
      }
      const buffer = await downloadToBuffer(resolved, format, MAX_VIDEO_BYTES);
      const cap = `${tradutor.texto8[0]} _${usedPrefix}tomp3_ ${tradutor.texto8[1]}`;
      await conn.sendMessage(m.chat, {video: buffer, caption: cap, fileName: 'tiktok.mp4', mimetype: 'video/mp4'}, {quoted: m});
    } catch {
      throw `${tradutor.texto9}`;
    }
};
handler.command = /^(tiktok|ttdl|tiktokdl|tiktoknowm|tt|ttnowm|tiktokaudio)$/i;
handler.help = ['tiktok', 'ttdl', 'tiktokdl', 'tiktoknowm', 'tt', 'ttnowm', 'tiktokaudio'];
handler.tags = ['downloader'];
// Fase 3: con el interruptor global activado (.limit on), cada uso cuesta 1 💎.
handler.limit = 1;
export default handler;
