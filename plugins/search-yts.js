/*

- Agradecimiento a la comunidad de "WSApp • Developers"
 * https://chat.whatsapp.com/FaQunmlp9BmDRk6lEEc9FJ
- Agradecimiento especial a Carlos (PT) por los codigos de interactiveMessage (botones)
- Agradecimiento a Darlyn1234 por la estructura de uso en este codigo y quoted
 * https://github.com/darlyn1234
- Adaptacion de imagen en tipo lista, codigo y funcionamiento por BrunoSobrino
 * https://github.com/BrunoSobrino

*/
// Fase 3 estilos: carrusel citado con portada por video y botones
// MP3/MP4 (mismos IDs de siempre: usedPrefix+ytmp3/ytmp4 <url>),
// patrón .tiktoksearch. Antes era lista single_select. En Web los
// botones se ven, así que el carrusel también va en Web; iOS,
// dispositivo no detectado o botones desactivados: texto plano con
// los enlaces y cómo bajarlos.
import { searchMusicList } from '../src/libraries/ytmusic.js';
import { sendSearchCarousel } from '../src/libraries/rich-style.js';
import fs from 'fs';

const handler = async (m, { conn, text, usedPrefix: prefijo }) => {
  const idioma = global.db.data.users[m.sender]?.language || global.defaultLenguaje;
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`));
  const traductor = _translate.plugins.buscador_yts;

  if (!text) throw `⚠️ *${traductor.texto1}*`;

  const videos = await searchMusicList(text, 'videos', 10);
  if (!videos || !videos.length) return m.reply(traductor.texto3);

  const cards = videos.map((video) => ({
    title: video.title,
    imageUrl: video.thumbnail,
    body: [
      `*${video.title}*`,
      `👤 ${video.author?.name || 'YouTube'}`,
      `🕒 ${video.timestamp || '-'} · 👁 ${formatViews(video.views)}${video.ago ? ` · 📥 ${video.ago}` : ''}`
    ].join('\n'),
    buttons: [
      [`🎵 ${traductor.texto6[0]}`, `${prefijo}ytmp3 ${video.url}`],
      [`🎬 ${traductor.texto6[1]}`, `${prefijo}ytmp4 ${video.url}`]
    ]
  }));

  const sent = await sendSearchCarousel(conn, m, {
    body: `*< YouTube Search />*\n\n${traductor.texto4[0]}${videos.length}\n📌 ${text}`,
    footer: `*❧ By ${global.wm}*`,
    cards
  }).catch(() => false);
  if (sent) return;

  // Texto plano (iOS/unknown/sin botones o carrusel falló): lista con
  // enlaces y los IDs escritos, igual que antes.
  const teks = videos.map((v) => `\n° *_${v.title}_*\n↳ 🫐 *_${traductor.texto2[0]}_* ${v.url}\n↳ 🕒 *_${traductor.texto2[1]}_* ${v.timestamp}\n↳ 📥 *_${traductor.texto2[2]}_* ${v.ago}\n↳ 👁 *_${traductor.texto2[3]}_* ${formatViews(v.views)}`).join('\n\n◦◦◦◦◦◦◦◦◦◦◦◦◦◦◦◦◦◦◦◦◦◦◦◦◦◦◦◦◦◦\n\n');
  const opciones = `\n\n*${traductor.texto5}:*\n🎵 ${traductor.texto6[0]}: ${prefijo}ytmp3 <url>\n🎬 ${traductor.texto6[1]}: ${prefijo}ytmp4 <url>`;
  if (videos[0]?.thumbnail) {
    await conn.sendFile(m.chat, videos[0].thumbnail, 'error.jpg', (teks.trim() + opciones), m);
  } else {
    await conn.sendMessage(m.chat, { text: teks.trim() + opciones }, { quoted: m });
  }
};

function formatViews(views) {
  const n = Number(views);
  return Number.isFinite(n) && n > 0 ? n.toLocaleString('es-MX') : (views || '-');
}

handler.help = ['ytsearch <texto>'];
handler.tags = ['search'];
handler.command = /^(ytsearch|yts|searchyt|buscaryt|videosearch|audiosearch)$/i;
export default handler;
