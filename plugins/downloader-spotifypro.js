// TheMystic-Bot-MD@BrunoSobrino - descargas-spotifypro.js
// Creditos de los tags a @darlyn1234 y diseño a @ALBERTO9883
// Este plugins descarga por texto, album, track o playlist de spotify.
//
// Reparado: antes los metadatos venían de la API oficial de Spotify y
// el audio de la API Stellar; Stellar está muerta (404 en la descarga)
// y por eso el comando no enviaba audio. Ahora TODO viene de Spotsaver
// (src/libraries/spotsaver.js): metadatos y MP3, sin depender de
// Stellar ni de la API de Spotify. Si el MP3 de un tema falla, en
// track/búsqueda se envía la vista previa de 30 s; en álbum/playlist
// ese tema se salta, como antes.
// Limitaciones de Spotsaver (verificadas en vivo): no devuelve el
// nombre del álbum del track ni la fecha de publicación (esos campos
// salen como "-"); el MP3 a veces entrega OTRA canción (fallo de
// emparejamiento del servicio: en el panel hay que ESCUCHAR el audio);
// la conversión de cada MP3 es lenta/inestable, así que un álbum o
// una playlist con muchos temas puede tardar bastante.
import fs from 'fs';
import { searchSpotsaver, resolveSpotsaver, getSpotsaverMp3, MAX_AUDIO_BYTES } from '../src/libraries/spotsaver.js';

function formatDuration(seconds) {
  const total = Number(seconds) || 0;
  const minutes = Math.floor(total / 60);
  const secs = total % 60;
  return `${minutes}:${String(secs).padStart(2, '0')}`;
}

function artistNames(artists) {
  if (typeof artists === 'string') return artists;
  return (artists || []).map((a) => a.name).join(', ');
}

function coverImage(images) {
  if (typeof images === 'string') return images;
  return images?.[0]?.url || '';
}

function infoReply(conn, m, text, image, url) {
  return conn.sendMessage(m.chat, {
    text: text.trim(),
    contextInfo: {
      forwardingScore: 9999999,
      isForwarded: true,
      externalAdReply: {
        showAdAttribution: true,
        containsAutoReply: true,
        renderLargerThumbnail: true,
        title: global.titulowm2,
        mediaType: 1,
        thumbnailUrl: image,
        mediaUrl: url,
        sourceUrl: url
      }
    }
  }, { quoted: m });
}

// Envía el MP3 de un track; si la conversión falla, la vista previa
// de 30 s. Devuelve true si se envió algo.
async function sendTrackAudio(conn, m, track) {
  try {
    const mp3 = await getSpotsaverMp3(track);
    try {
      const head = await fetch(mp3.downloadUrl, { method: 'HEAD', signal: AbortSignal.timeout(15000) }).catch(() => null);
      const size = Number(head?.headers?.get('content-length') || 0);
      if (size > MAX_AUDIO_BYTES) return false;
    } catch {}
    await conn.sendMessage(m.chat, { audio: { url: mp3.downloadUrl }, fileName: mp3.filename || `${track.title}.mp3`, mimetype: 'audio/mpeg' }, { quoted: m });
    return true;
  } catch (mp3Err) {
    console.log('❌ Error MP3 en spotsaver, se envía preview:', mp3Err?.message);
    if (track.previewUrl) {
      await conn.sendMessage(m.chat, { audio: { url: track.previewUrl }, fileName: `${track.title || 'preview'}.mp3`, mimetype: 'audio/mpeg' }, { quoted: m });
      return true;
    }
    return false;
  }
}

const handler = async (m, { conn, text }) => {
  const datas = global;
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje;
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`));
  const tradutor = _translate.plugins.descargas_spotifypro;

  if (!text) throw `${tradutor.texto1}`;
  const isSpotifyUrl = text.match(/^(https:\/\/open\.spotify\.com\/(album|track|playlist)\/[a-zA-Z0-9]+)/i);
  if (!isSpotifyUrl && !text) throw `${tradutor.texto2}`;
  try {
    if (isSpotifyUrl) {
      const resolved = await resolveSpotsaver(isSpotifyUrl[0]);
      const tracks = resolved.items || [];
      const meta = resolved.meta || {};
      if (isSpotifyUrl[2] === 'album') {
        let spotifyi = `${tradutor.texto3[0]}\n\n`;
        spotifyi += `\t${tradutor.texto3[1]} ${meta.title || '-'}\n`;
        spotifyi += `\t${tradutor.texto3[2]} ${artistNames(meta.artist) || '-'}\n`;
        spotifyi += `\t${tradutor.texto3[3]} ${meta.year || '-'}\n`;
        spotifyi += `\t${tradutor.texto3[4]} ${meta.total || tracks.length}\n\n`;
        spotifyi += `${tradutor.texto3[5]}`;
        await infoReply(conn, m, spotifyi, coverImage(meta.thumbnail), isSpotifyUrl[0]);
        for (const track of tracks) {
          try {
            const mp3 = await getSpotsaverMp3(track);
            await conn.sendMessage(m.chat, { audio: { url: mp3.downloadUrl }, fileName: mp3.filename || `${track.name || track.title}.mp3`, mimetype: 'audio/mpeg' }, { quoted: m });
          } catch { continue; }
        }
      } else if (isSpotifyUrl[2] === 'track') {
        const track = tracks[0];
        if (!track) return m.reply(tradutor.texto7);
        let spotifyi = `${tradutor.texto4[0]}\n\n`;
        spotifyi += `\t${tradutor.texto4[1]} ${track.title || '-'}\n`;
        spotifyi += `\t${tradutor.texto4[2]} ${artistNames(track.artist) || '-'}\n`;
        spotifyi += `\t${tradutor.texto4[3]} ${formatDuration(track.duration)}\n`;
        spotifyi += `\t${tradutor.texto4[4]} ${track.album || '-'}\n`;
        spotifyi += `\t${tradutor.texto4[5]} ${meta.year || '-'}\n\n`;
        spotifyi += `${tradutor.texto4[6]}`;
        await infoReply(conn, m, spotifyi, coverImage(track.thumbnail), isSpotifyUrl[0]);
        const sent = await sendTrackAudio(conn, m, track);
        if (!sent) return m.reply(tradutor.texto7);
      } else if (isSpotifyUrl[2] === 'playlist') {
        let spotifyi = `${tradutor.texto5[0]}\n\n`;
        spotifyi += `\t${tradutor.texto5[1]} ${meta.title || '-'}\n`;
        spotifyi += `\t${tradutor.texto5[2]} ${meta.total || tracks.length}\n\n`;
        spotifyi += `${tradutor.texto5[3]}`;
        await infoReply(conn, m, spotifyi, coverImage(meta.thumbnail), isSpotifyUrl[0]);
        let target = m.chat;
        if (m.isGroup && tracks.length > 20) {
          target = m.sender;
        }
        for (const track of tracks) {
          try {
            const mp3 = await getSpotsaverMp3(track);
            await conn.sendMessage(target, { audio: { url: mp3.downloadUrl }, fileName: mp3.filename || `${track.name || track.title}.mp3`, mimetype: 'audio/mpeg' }, { quoted: m });
          } catch { continue; }
        }
      }
    } else {
      const search = await searchSpotsaver(text);
      const track = search.items?.[0];
      if (!track) return m.reply(tradutor.texto7);
      let spotifyi = `${tradutor.texto6[0]}\n\n`;
      spotifyi += `\t${tradutor.texto6[1]} ${track.title || '-'}\n`;
      spotifyi += `\t${tradutor.texto6[2]} ${artistNames(track.artist) || '-'}\n`;
      spotifyi += `\t${tradutor.texto6[3]} ${formatDuration(track.duration)}\n`;
      spotifyi += `\t${tradutor.texto6[4]} ${track.album || '-'}\n`;
      spotifyi += `\t${tradutor.texto6[5]} ${'-'}\n\n`;
      spotifyi += `${tradutor.texto6[6]}`;
      await infoReply(conn, m, spotifyi, coverImage(track.thumbnail), track.previewUrl || '');
      const sent = await sendTrackAudio(conn, m, track);
      if (!sent) return m.reply(tradutor.texto7);
    }
  } catch (error) {
    console.error(error);
    throw tradutor.texto7;
  }
};
handler.command = /^(spotifydl|spotifypro)$/i;
handler.help = ['spotifydl', 'spotifypro'];
handler.tags = ['downloader'];
export default handler;
