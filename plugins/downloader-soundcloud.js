import fs from 'fs';
import { reportError } from '../src/libraries/errorReport.js';

// SoundCloud sin API key: se descubre el client_id público que la propia
// web carga en sus assets JS y se usa api-v2 para buscar/resolver.
// El audio hoy solo viene en HLS AAC (fMP4): se descargan los segmentos
// y se concatenan (init + segmentos = .m4a válido), sin depender de
// la API Delirius anterior. Idea del análisis de
// Marimo v3, reimplementada limpia.
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120 Safari/537.36';
const MAX_DURATION_MS = 15 * 60 * 1000;
const MAX_BYTES = 40 * 1024 * 1024;

let cachedClientId = null;
let cachedAt = 0;

const getText = async (url) => {
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(25000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${new URL(url).hostname}`);
  return res.text();
};
const getJson = async (url) => JSON.parse(await getText(url));

export const discoverClientId = async () => {
  if (cachedClientId && Date.now() - cachedAt < 6 * 60 * 60 * 1000) return cachedClientId;
  const html = await getText('https://soundcloud.com/');
  const assets = [...html.matchAll(/https:\/\/a-v2\.sndcdn\.com\/assets\/[^"]+\.js/g)].map((x) => x[0]).reverse();
  for (const asset of assets.slice(0, 12)) {
    try {
      const js = await getText(asset);
      const match = js.match(/client_id:"([a-zA-Z0-9]{20,})"/);
      if (match) {
        cachedClientId = match[1];
        cachedAt = Date.now();
        return cachedClientId;
      }
    } catch {}
  }
  throw new Error('client_id no encontrado en assets de SoundCloud');
};

export const searchTrack = async (query) => {
  const clientId = await discoverClientId();
  if (/soundcloud\.com\//i.test(query)) {
    const track = await getJson(`https://api-v2.soundcloud.com/resolve?url=${encodeURIComponent(query.trim())}&client_id=${clientId}`);
    if (track?.kind !== 'track') throw new Error('El enlace no es una pista de SoundCloud');
    return { track, clientId };
  }
  const data = await getJson(`https://api-v2.soundcloud.com/search/tracks?q=${encodeURIComponent(query)}&client_id=${clientId}&limit=1`);
  const track = data?.collection?.[0];
  if (!track) throw new Error('Sin resultados en SoundCloud');
  return { track, clientId };
};

export const downloadTrackAudio = async (track, clientId) => {
  if (track.duration > MAX_DURATION_MS) throw new Error('Pista demasiado larga');
  const transcoding = (track.media?.transcodings || [])
    .find((t) => t.format?.protocol === 'progressive')
    || (track.media?.transcodings || []).find((t) => t.format?.mime_type?.includes('mp4'));
  if (!transcoding) throw new Error('Sin transcoding descargable');
  const auth = track.track_authorization ? `&track_authorization=${track.track_authorization}` : '';
  const { url } = await getJson(`${transcoding.url}?client_id=${clientId}${auth}`);
  if (!url) throw new Error('Sin URL de stream');
  if (transcoding.format.protocol === 'progressive') {
    const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(60000) });
    if (!res.ok) throw new Error(`HTTP ${res.status} stream`);
    const buffer = Buffer.from(await res.arrayBuffer());
    if (buffer.length > MAX_BYTES) throw new Error('Audio demasiado grande');
    return { buffer, ext: 'mp3', mimetype: 'audio/mpeg' };
  }
  const playlist = await getText(url);
  const segments = [
    ...[...playlist.matchAll(/URI="([^"]+)"/g)].map((x) => x[1]),
    ...playlist.split('\n').filter((l) => l.startsWith('http')),
  ];
  if (!segments.length) throw new Error('Playlist HLS vacía');
  const parts = [];
  let total = 0;
  for (const segment of segments) {
    const res = await fetch(segment, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`HTTP ${res.status} segmento`);
    const part = Buffer.from(await res.arrayBuffer());
    total += part.length;
    if (total > MAX_BYTES) throw new Error('Audio demasiado grande');
    parts.push(part);
  }
  return { buffer: Buffer.concat(parts), ext: 'm4a', mimetype: 'audio/mp4' };
};

const handler = async (m, { conn, text, command }) => {
  const idioma = global.db.data.users[m.sender]?.language || global.defaultLenguaje;
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`));
  const tradutor = _translate.plugins.downloader_soundcloud;
  if (!text) throw `${tradutor.texto1}`;

  try {
    const { track, clientId } = await searchTrack(text);
    const caption = `${tradutor.texto4[0]}\n\n${tradutor.texto4[1]} ${track.title || '-'}\n${tradutor.texto4[2]} ${track.user?.username || '-'}\n${tradutor.texto4[3]} ${track.id || '-'}\n${tradutor.texto4[4]} ${track.user?.followers_count ?? '-'}\n${tradutor.texto4[5]} ${track.likes_count ?? '-'}\n${tradutor.texto4[6]} ${track.created_at ? new Date(track.created_at).toLocaleDateString() : '-'}\n${tradutor.texto4[7]} ${track.permalink_url || '-'}`;
    const artwork = (track.artwork_url || track.user?.avatar_url || '').replace('t500x500', 't1080x1080').replace('-large', '-t500x500');
    if (artwork) await conn.sendFile(m.chat, artwork, '', caption, m);
    else await conn.sendMessage(m.chat, { text: caption }, { quoted: m });

    const audio = await downloadTrackAudio(track, clientId);
    await conn.sendMessage(m.chat, {
      audio: audio.buffer,
      fileName: `${track.title}.${audio.ext}`,
      mimetype: audio.mimetype,
    }, { quoted: m });
  } catch (error) {
    reportError({
      bot: conn?.user?.id || null,
      plugin: 'downloader-soundcloud.js',
      command,
      user: m.sender,
      chat: m.chat,
      message: `[soundcloud] ${error?.message || error}`,
      stack: error?.stack,
    });
    throw `${tradutor.texto3}`;
  }
};
handler.command = /^(soundcloud|cover|sc|scdl)$/i;
handler.help = ['soundcloud', 'cover', 'sc', 'scdl'];
handler.tags = ['downloader'];
export default handler;
