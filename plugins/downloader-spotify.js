import fs from 'fs';
import { searchSpotsaver, getSpotsaverMp3, MAX_AUDIO_BYTES } from '../src/libraries/spotsaver.js';

const formatDuration = (seconds) => {
  const total = Number(seconds) || 0;
  const minutes = Math.floor(total / 60);
  const secs = total % 60;
  return `${minutes}:${String(secs).padStart(2, '0')}`;
};

let handler = async (m, { conn, text, usedPrefix, command }) => {
  const datas = global;
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje;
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
    const search = await searchSpotsaver(text);
    if (!search.items?.length) return m.reply(tradutor.texto2);
    const song = search.items[0];

    let spotifyi = ` _${tradutor.texto2[0]}_\n\n`;
    spotifyi += ` ${tradutor.texto2[1]} ${song.title || '-'}\n`;
    spotifyi += ` ${tradutor.texto2[2]} ${song.artist || '-'}\n`;
    spotifyi += ` ${tradutor.texto2[3]} ${song.album || '-'}\n`;
    spotifyi += ` ${tradutor.texto2[4]} ${formatDuration(song.duration)}\n\n`;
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
