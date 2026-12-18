import fs from 'fs';
import ytSearch from 'yt-search';
import { recognize } from '../src/libraries/shazam.js';
import { reportError } from '../src/libraries/errorReport.js';

// .whatmusic con motor Shazam propio (src/libraries/shazam.js, adaptado del
// gist de ayashiiiyo): fingerprint local, sin node-shazam ni archivos temporales.
const MAX_BYTES = 25 * 1024 * 1024;

const handler = async (m, { conn }) => {
  const idioma = global.db.data.users[m.sender]?.language || global.defaultLenguaje;
  const traductor = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`)).plugins.herramientas_whatmusic;

  const q = m.quoted || m;
  const mime = (q.msg || q).mimetype || '';
  if (!/audio|video/.test(mime)) throw traductor.texto4;

  const media = await q.download();
  if (!media?.length) return m.reply(traductor.texto5);
  if (media.length > MAX_BYTES) return m.reply(traductor.texto1);

  let track;
  try {
    const result = await recognize(media, { country: 'MX', language: 'es-MX' });
    track = result.matches?.[0]?.track;
  } catch (e) {
    reportError({ plugin: 'tools-whatmusic.js', command: '.whatmusic', user: m.sender, chat: m.chat, message: String(e?.message || e) });
    return m.reply(traductor.texto5);
  }
  if (!track?.title) return m.reply(traductor.texto5);

  const title = track.title;
  const artist = track.artist || track.subtitle || traductor.texto2;
  const lines = [
    traductor.texto3[0],
    '',
    `${traductor.texto3[1]} ${title}`,
    `${traductor.texto3[2]} ${artist}`,
    `${traductor.texto3[3]} ${track.album || traductor.texto2}`,
    `${traductor.texto3[4]} ${track.genre || traductor.texto2}`,
    `${traductor.texto3[5]} ${track.released || traductor.texto2}`
  ];

  try {
    const searchResult = await ytSearch(`${title} - ${artist}`);
    const video = searchResult?.videos?.[0];
    if (video?.url) lines.push('', `• ▶️ YouTube: ${video.url}`);
  } catch {}

  const texto = lines.join('\n');
  if (track.artwork) {
    try {
      const res = await fetch(track.artwork, { signal: AbortSignal.timeout(15000) });
      if (res.ok) {
        const imagen = Buffer.from(await res.arrayBuffer());
        return conn.sendMessage(m.chat, { image: imagen, caption: texto }, { quoted: m });
      }
    } catch {}
  }
  return conn.sendMessage(m.chat, { text: texto }, { quoted: m });
};

handler.command = /^(quemusica|quemusicaes|whatmusic|shazam)$/i;
handler.help = ['quemusica', 'quemusicaes', 'whatmusic', 'shazam'];
handler.tags = ['tools'];
export default handler;
