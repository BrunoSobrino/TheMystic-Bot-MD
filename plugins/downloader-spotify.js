import fs from 'fs';
import { searchSpotsaver, resolveSpotsaver, getSpotsaverMp3, isSpotifyInput, MAX_AUDIO_BYTES } from '../src/libraries/spotsaver.js';
import { sendSearchCarousel } from '../src/libraries/rich-style.js';

const formatDuration = (seconds) => {
  const total = Number(seconds) || 0;
  const minutes = Math.floor(total / 60);
  const secs = total % 60;
  return `${minutes}:${String(secs).padStart(2, '0')}`;
};

// ID del botón de descarga (patrón .tiktoksearch: sufijo de formato):
// "<prefijo>spotify <título> - <artista> MP3". El id que trae
// Spotsaver es de Deezer, no de Spotify, así que no sirve para armar
// una URL open.spotify.com; al tocar el botón se busca de nuevo y se
// elige la coincidencia exacta título+artista.
const downloadId = (usedPrefix, song) => `${usedPrefix}spotify ${song.title || ''} - ${song.artist || ''} MP3`;

let handler = async (m, { conn, text, usedPrefix, command }) => {
  const idioma = global.db.data.users[m.sender]?.language || global.defaultLenguaje;
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`));
  const tradutor = _translate.plugins.descargas_spotify;

  if (!text) return m.reply(`${tradutor.texto1} _${usedPrefix + command} Good Feeling - Flo Rida_`);

  try {
    // Reparado: el backend anterior (API Stellar, búsqueda y descarga)
    // está muerto (HTTP 401 "Key no registrada"). Ahora usa Spotsaver
    // (src/libraries/spotsaver.js): búsqueda + MP3, sin depender de
    // Stellar. Si el MP3 falla, se envía la vista previa de 30 s.
    // Nota: el MP3 de Spotsaver a veces entrega OTRA canción (fallo de
    // emparejamiento del servicio); en el panel hay que ESCUCHAR el
    // audio, no basta con que llegue el archivo.
    //
    // Fase 3 estilos: la búsqueda por nombre ya no descarga el primer
    // resultado a ciegas; manda carrusel citado con portada y botón
    // MP3 por canción (patrón .tiktoksearch; en Web los botones se
    // ven, iOS/unknown/sin botones: texto plano con los IDs escritos).
    // Descarga directa cuando el texto es URL/URI de Spotify o trae
    // el sufijo MP3 del botón.
    const wantsDownload = isSpotifyInput(text) || /\bMP3\s*$/i.test(text);
    if (!wantsDownload) {
      const search = await searchSpotsaver(text);
      if (!search.items?.length) return m.reply(tradutor.texto3);
      const songs = search.items.slice(0, 10);
      const cards = songs.map((song) => ({
        title: song.title,
        imageUrl: song.thumbnail,
        body: [
          `*${song.title || '-'}*`,
          `${tradutor.texto2[2]} ${song.artist || '-'}`,
          `${tradutor.texto2[3]} ${song.album || '-'}`,
          `⏱️ ${formatDuration(song.duration)}`
        ].join('\n'),
        buttons: [[`🎵 MP3`, downloadId(usedPrefix, song)]]
      }));
      const sent = await sendSearchCarousel(conn, m, {
        body: `*< Spotify Search />*\n\n📌 ${text}`,
        footer: `*❧ By ${global.wm}*`,
        cards
      }).catch(() => false);
      if (sent) return;
      const lines = [`*< Spotify Search />*`, `📌 ${text}`, ''];
      songs.forEach((song, i) => {
        lines.push(`${i + 1}. *${song.title || '-'}* - ${song.artist || '-'} (${formatDuration(song.duration)})`);
        lines.push(`🎵 ${downloadId(usedPrefix, song)}`);
        lines.push('');
      });
      await conn.sendMessage(m.chat, { text: lines.join('\n').trim() }, { quoted: m });
      return;
    }

    let song;
    if (isSpotifyInput(text)) {
      const resolved = await resolveSpotsaver(text);
      if (!resolved.items?.length) return m.reply(tradutor.texto3);
      song = resolved.items[0];
    } else {
      const query = text.replace(/\bMP3\s*$/i, '').trim();
      const search = await searchSpotsaver(query);
      if (!search.items?.length) return m.reply(tradutor.texto3);
      const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
      song = search.items.find((item) => norm(`${item.title} - ${item.artist}`) === norm(query)) || search.items[0];
    }

    let spotifyi = ` _${tradutor.texto2[0]}_\n\n`;
    spotifyi += ` ${tradutor.texto2[1]} ${song.title || '-'}\n`;
    spotifyi += ` ${tradutor.texto2[2]} ${song.artist || '-'}\n`;
    spotifyi += ` ${tradutor.texto2[3]} ${song.album || '-'}\n`;
    spotifyi += ` ⏱️ ${formatDuration(song.duration)}\n\n`;
    spotifyi += `> ${tradutor.texto2[5]}`;

    await conn.sendMessage(m.chat, {
      text: spotifyi.trim(),
      contextInfo: {
        forwardingScore: 9999999,
        isForwarded: true,
        externalAdReply: {
          showAdAttribution: true,
          containsAutoReply: true,
          renderLargerThumbnail: true,
          title: global.titulowm2,
          mediaType: 1,
          thumbnailUrl: song.thumbnail || '',
          mediaUrl: song.previewUrl || '',
          sourceUrl: song.previewUrl || ''
        }
      }
    }, { quoted: m });

    try {
      const mp3 = await getSpotsaverMp3(song);
      try {
        const head = await fetch(mp3.downloadUrl, { method: 'HEAD', signal: AbortSignal.timeout(15000) }).catch(() => null);
        const size = Number(head?.headers?.get('content-length') || 0);
        if (size > MAX_AUDIO_BYTES) return m.reply(tradutor.texto3);
      } catch {}
      await conn.sendMessage(m.chat, {
        audio: { url: mp3.downloadUrl },
        fileName: mp3.filename || `${song.title}.mp3`,
        mimetype: 'audio/mpeg'
      }, { quoted: m });
    } catch (mp3Err) {
      console.log('❌ Error MP3 en spotsaver, se envía preview:', mp3Err?.message);
      if (song.previewUrl) {
        await conn.sendMessage(m.chat, {
          audio: { url: song.previewUrl },
          fileName: `${song.title || 'preview'}.mp3`,
          mimetype: 'audio/mpeg'
        }, { quoted: m });
      } else {
        throw mp3Err;
      }
    }

  } catch (e) {
    import('../src/libraries/errorReport.js').then(({ reportCaughtError }) => reportCaughtError(typeof m !== 'undefined' ? m : null, typeof conn !== 'undefined' ? conn : null, e)).catch(() => {});
    m.reply(`${tradutor.texto3}`);
  }
};

handler.help = ['spotify <text>'];
handler.tags = ['downloader'];
// Fase 3: con el interruptor global activado (.limit on), cada uso cuesta 1 💎.
handler.limit = 1;
handler.command = ['spotify', 'music'];
export default handler;
