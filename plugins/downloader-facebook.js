import fs from 'fs';
import { resolveMedia, pickFormat, downloadToBuffer, MAX_VIDEO_BYTES } from '../src/libraries/omdown.js';

let handler = async (m, { args, conn, text, usedPrefix, command }) => {
    const idioma = global.db.data.users[m.sender].language || global.defaultLenguaje;
    const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`));
    const tradutor = _translate.plugins.descargas_facebook;

  if (!text) throw `_*${tradutor.texto1[0]}*_\n\n*${tradutor.texto1[1]}*\n\n*${tradutor.texto1[2]}* ${usedPrefix + command} https://www.facebook.com/share/v/1E5R3gRuHk/`;

    try {
        // Reparado: el backend anterior (POST a instatiktok.com/api) no
        // conectaba. Ahora usa omdown (src/libraries/omdown.js), que
        // soporta Facebook.
        const resolved = await resolveMedia(text);
        const { data } = resolved;
        const format = pickFormat(data, 'video');

        if (!format) {
            // Sin video: presentación de fotos (slideshow), se mandan
            // las imágenes una por una, como ya hacía el plugin.
            const slides = Array.isArray(data.slides) ? data.slides : [];
            if (!slides.length) return await conn.sendMessage(m.chat, { text: '*[ ❌ ] No se encontraron enlaces de descarga.*' }, { quoted: m });
            for (const slide of slides.slice(0, 10)) {
                const media = slide.url || slide.previewUrl || slide.thumbnailUrl;
                if (!media) continue;
                try {
                    await conn.sendMessage(m.chat, { image: { url: media }, caption: `*[📥] Facebook Downloader*\n${media}` }, { quoted: m });
                } catch (err) {
                    console.log(`Error enviando ${media}:`, err.message);
                }
            }
            return;
        }

        const buffer = await downloadToBuffer(resolved, format, MAX_VIDEO_BYTES);
        const caption = `*📥 Descarga de facebook exitosa!*`;
        try {
            await conn.sendMessage(m.chat, { video: buffer, caption: caption, fileName: 'facebook.mp4', mimetype: 'video/mp4' }, { quoted: m });
        } catch (err) {
            return await conn.sendMessage(m.chat, { text: `*[❌] Error al enviar el archivo:* ${err.message}` }, { quoted: m });
        }

    } catch (error) {
        console.log('Error en downloader:', error);
        return await conn.sendMessage(m.chat, { text: `*[❌] Ocurrió un error:*\n${error.message || error}` }, { quoted: m });
    }
};

handler.command = /^(facebook|fb|facebookdl|fbdl|facebook2|fb2|facebookdl2|fbdl2|facebook3|fb3|facebookdl3|fbdl3|facebook4|fb4|facebookdl4|fbdl4|facebook5|fb5|facebookdl5|fbdl5)$/i;
handler.tags = ['downloader'];
// Fase 3: con el interruptor global activado (.limit on), cada uso cuesta 1 💎.
handler.limit = 1;
handler.help = ['facebook'];
export default handler;
