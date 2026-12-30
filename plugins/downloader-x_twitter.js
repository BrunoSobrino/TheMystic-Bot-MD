import fs from 'fs';
import { reportError } from '../src/libraries/errorReport.js';

// Descargador de X/Twitter sin API key vía FxTwitter (JSON público).
// La ruta anterior (info.tweeload.site + autorización desde pastebin)
// dejó de responder; esta devuelve el tweet con sus medios y las
// variantes MP4 en HD. Idea tomada del análisis de Marimo v3,
// reimplementada limpia.
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120 Safari/537.36';

export const parseTweetUrl = (text) => {
  const match = String(text || '').match(/(?:twitter\.com|x\.com)\/(?:#!\/)?([A-Za-z0-9_]{1,15})\/status(?:es)?\/(\d+)/i)
    || String(text || '').match(/(?:twitter\.com|x\.com)\/i\/web\/status\/(\d+)/i);
  if (!match) return null;
  return match.length === 3 ? { user: match[1], id: match[2] } : { user: null, id: match[1] };
};

// Mejor variante MP4 (mayor bitrate); si no hay variantes, la url directa.
export const bestVideoUrl = (media) => {
  const mp4 = (media?.formats || media?.variants || [])
    .filter((v) => (v.container === 'mp4' || v.content_type === 'video/mp4') && v.url)
    .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
  return mp4[0]?.url || media?.url || null;
};

export const fetchTweet = async ({ user, id }) => {
  const path = user ? `${user}/status/${id}` : `status/${id}`;
  const res = await fetch(`https://api.fxtwitter.com/${path}`, {
    headers: { 'User-Agent': UA },
    signal: AbortSignal.timeout(20000),
  });
  const data = await res.json().catch(() => null);
  if (data?.code !== 200 || !data?.tweet) throw new Error(`FxTwitter code ${data?.code || '?'}`);
  return data.tweet;
};

const handler = async (m, { conn, text, usedPrefix, command }) => {
  const idioma = global.db.data.users[m.sender]?.language || global.defaultLenguaje;
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`));
  const tradutor = _translate.plugins.downloader_x_twitter;

  const parsed = parseTweetUrl(text);
  if (!text) throw `${tradutor.texto1} ${usedPrefix + command} https://x.com/auronplay/status/1586487664274206720`;
  if (!parsed) throw tradutor.texto4;

  try {
    await conn.sendMessage(m.chat, { text: global.wait }, { quoted: m });
    const tweet = await fetchTweet(parsed);
    const media = tweet.media?.all || [];
    const caption = [tweet.author?.name && `@${tweet.author.screen_name}`, tweet.text]
      .filter(Boolean).join('\n') || tradutor.texto2;

    if (!media.length) {
      await conn.sendMessage(m.chat, { text: caption }, { quoted: m });
      return;
    }
    let first = true;
    for (const item of media) {
      const cap = first ? caption : undefined;
      first = false;
      if (item.type === 'video' || item.type === 'gif') {
        const url = bestVideoUrl(item);
        if (url) await conn.sendMessage(m.chat, { video: { url }, caption: cap, gifPlayback: item.type === 'gif' }, { quoted: m });
      } else if (item.url) {
        await conn.sendMessage(m.chat, { image: { url: item.url }, caption: cap }, { quoted: m });
      }
    }
  } catch (error) {
    reportError({
      bot: conn?.user?.id || null,
      plugin: 'downloader-x_twitter.js',
      command,
      user: m.sender,
      chat: m.chat,
      message: `[tw] ${error?.message || error}`,
      stack: error?.stack,
    });
    throw tradutor.texto3;
  }
};
handler.command = /^((x|xdl|dlx|twdl|tw|twt|twitter)(dl)?)$/i;
handler.help = ['x', 'xdl', 'dlx', 'twdl', 'tw', 'twt', 'twitter'];
handler.tags = ['downloader'];
export default handler;
