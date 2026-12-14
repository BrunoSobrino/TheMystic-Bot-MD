// Codigo hecho para The Mystic - Bot - MD por https://github.com/BrunoSobrino
// By @BrunoSobrino
// Búsqueda: 1º tikwm por hashtag (challenge/search + challenge/posts,
// verificado en vivo 2026-12-13: feed/search da Cloudflare 403 pero
// challenge responde con videos completos), 2º tikwm feed/search,
// 3º endpoint Vercel con Chromium real
// (mystic-cf-test /api/tiktok-search) solo como respaldo final. La vía
// directa anterior (snippet XZEERH wreq/abogus) se eliminó: TikTok
// devolvía 403 desde la IP del panel. Y Vercel no va primero: en vivo
// (2026-12-13) TikTok exigió login desde la IP de Vercel en 5/5 intentos
// (plain/stealth/rebrowser; HTTP 200, título "Log in | TikTok", 0
// resultados, ~28-30 s cada uno); como vía 1 metería esa espera siempre
// antes de tikwm. Queda de respaldo final (timeout 20 s) para que el
// debug pueda mostrar su bloqueo exacto en el panel una vez.
import axios from 'axios';
import fs from 'fs';
import { buttonsEnabled } from '../src/libraries/device-detect.js';
import { resolveMedia, pickFormat, downloadToBuffer, MAX_AUDIO_BYTES, MAX_VIDEO_BYTES } from '../src/libraries/omdown.js';
const { proto, generateWAMessageFromContent, generateWAMessageContent } = (await import("baileys"));

const MAX_CARDS = 10;
// Debug en el chat (pedido para diagnosticar el 403 en el panel): manda
// mensajes cortos con la vía intentada, status HTTP, ms, resultados y el
// error exacto de cada vía. Para apagarlo, poner false. Nunca incluye
// tokens ni cookies.
const DEBUG_TIKTOKSEARCH = true;
const VERCEL_TIKTOK_SEARCH_URL = 'https://mystic-cf-test.vercel.app/api/tiktok-search';
const VERCEL_TIMEOUT_MS = 20000;

let handler = async (message, { conn, text, usedPrefix }) => {
  const idioma = global.db.data.users[message.sender]?.language || global.defaultLenguaje;
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.search_tiktoksearch
    if (!text) return conn.sendMessage(message.chat, { text: tradutor.texto1 }, { quoted: message });

    try {
        const processingMsg = await conn.sendMessage(message.chat, { text: tradutor.texto2 }, { quoted: message });
        const debug = async (line) => {
            if (!DEBUG_TIKTOKSEARCH) return;
            try { await conn.sendMessage(message.chat, { text: line }, { quoted: message }); } catch {}
        };
        let results = await searchTikTok(text, tradutor, debug);
        if (!results.length) throw new Error(tradutor.texto3);
        let selectedResults = results.slice(0, MAX_CARDS);

        // Botones desactivados (interruptor global): texto plano con los
        // enlaces y los IDs escritos (el before los atiende igual).
        if (!buttonsEnabled()) {
            const lines = [`${tradutor.texto7}${text}`, ''];
            selectedResults.forEach((r, i) => {
                lines.push(`${i + 1}. ${r.description || tradutor.texto6}`);
                lines.push(r.url);
                lines.push(`🎬 ${buttonId(usedPrefix, r.url, 'MP4')}`);
                lines.push(`🎵 ${buttonId(usedPrefix, r.url, 'MP3')}`);
                lines.push('');
            });
            await conn.sendMessage(message.chat, { delete: processingMsg.key });
            await conn.sendMessage(message.chat, { text: lines.join('\n').trim() }, { quoted: message });
            return;
        }

        const cards = [];
        for (const result of selectedResults) {
            const card = await createCard(result, conn, usedPrefix, tradutor).catch(() => null);
            if (card) cards.push(card);
        }
        if (!cards.length) throw new Error(tradutor.texto4);

        const responseMessage = generateWAMessageFromContent(message.chat, {
            viewOnceMessage: {
                message: {
                    messageContextInfo: {
                        deviceListMetadata: {},
                        deviceListMetadataVersion: 2
                    },
                    interactiveMessage: proto.Message.InteractiveMessage.fromObject({
                        body: proto.Message.InteractiveMessage.Body.create({
                            text: `${tradutor.texto7}${text}`
                        }),
                        footer: proto.Message.InteractiveMessage.Footer.create({ text: `*❧ By ${global.wm}*`.trim() }),
                        header: proto.Message.InteractiveMessage.Header.create({ hasMediaAttachment: false }),
                        carouselMessage: proto.Message.InteractiveMessage.CarouselMessage.fromObject({
                            cards
                        }),
                        // Cita asegurada: además del quoted de
                        // generateWAMessageFromContent, el contextInfo va
                        // dentro del interactiveMessage para que el cliente
                        // dibuje la cita sobre el carrusel.
                        contextInfo: {
                            stanzaId: message.key.id,
                            participant: message.sender,
                            quotedMessage: message.message
                        }
                    })
                }
            }
        }, { quoted: message, userJid: conn.user.id });

        await conn.sendMessage(message.chat, { delete: processingMsg.key });
        await conn.relayMessage(message.chat, responseMessage.message, { messageId: responseMessage.key.id });

    } catch (error) {
        await conn.sendMessage(message.chat, {
            text: `${tradutor.texto8}${error.message}`
        }, { quoted: message });
    }
};

// ID de botón pedido por Bruno: usedPrefix + comando tiktok + link + formato,
// p. ej. ".tiktok https://www.tiktok.com/@user/video/123 MP4". Al tocarlo,
// este before lo resuelve y descarga ese link en ese formato con omdown
// (la misma vía de .tiktok). También atiende el ID escrito como texto.
handler.before = async function (m, { conn }) {
  let selectedId = m?.msg?.selectedButtonId;
  if (!selectedId) {
    try {
      selectedId = JSON.parse(m?.msg?.nativeFlowResponseMessage?.paramsJson || '{}')?.id;
    } catch {}
  }
  if (!selectedId && typeof m?.text === 'string') selectedId = m.text.trim();
  const match = typeof selectedId === 'string'
    ? selectedId.match(/^\S?tiktok\s+(https?:\/\/\S+)\s+(MP4|MP3)$/i)
    : null;
  if (!match) return false;
  const [, link, format] = match;
  const isAudio = format.toUpperCase() === 'MP3';
  const idioma = global.db.data.users[m.sender]?.language || global.defaultLenguaje;
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`));
  const tradutor = _translate.plugins.search_tiktoksearch;
  try {
    const resolved = await resolveMedia(link);
    const picked = pickFormat(resolved.data, isAudio ? 'audio' : 'video');
    if (!picked) throw new Error(tradutor.texto4);
    const buffer = await downloadToBuffer(resolved, picked, isAudio ? MAX_AUDIO_BYTES : MAX_VIDEO_BYTES);
    if (isAudio) {
      await conn.sendMessage(m.chat, { audio: buffer, mimetype: 'audio/mpeg', fileName: 'tiktok.mp3' }, { quoted: m });
    } else {
      await conn.sendMessage(m.chat, { video: buffer, mimetype: 'video/mp4', fileName: 'tiktok.mp4' }, { quoted: m });
    }
  } catch (error) {
    await conn.sendMessage(m.chat, { text: `${tradutor.texto8}${error.message}` }, { quoted: m });
  }
  return true;
};

handler.help = ['tiktoksearch <txt>'];
handler.tags = ['search'];
handler.command = /^(tiktoksearch|tiktoks)$/i;
export default handler;

function buttonId(usedPrefix, url, format) {
  return `${usedPrefix}tiktok ${url} ${format}`;
}

async function createCard(result, conn, usedPrefix, tradutor) {
  let imageMessage = null;
  if (result.cover) {
    const media = await generateWAMessageContent(
      { image: { url: result.cover } },
      { upload: conn.waUploadToServer }
    ).catch(() => null);
    imageMessage = media?.imageMessage || null;
  }
  const bodyLines = [result.description || tradutor.texto6];
  if (result.author) bodyLines.push(`👤 @${result.author}`);
  const stats = [];
  if (result.likeCount) stats.push(`❤️ ${formatCount(result.likeCount)}`);
  if (result.playCount) stats.push(`▶️ ${formatCount(result.playCount)}`);
  if (result.duration) stats.push(`⏱️ ${result.duration}s`);
  if (stats.length) bodyLines.push(stats.join(' · '));
  return {
    body: proto.Message.InteractiveMessage.Body.fromObject({ text: bodyLines.join('\n').slice(0, 300) }),
    footer: proto.Message.InteractiveMessage.Footer.fromObject({ text: `*❧ By ${global.wm}*`.trim() }),
    header: proto.Message.InteractiveMessage.Header.fromObject({
      title: (result.description || tradutor.texto6).slice(0, 60),
      hasMediaAttachment: !!imageMessage,
      ...(imageMessage ? { imageMessage } : {})
    }),
    nativeFlowMessage: proto.Message.InteractiveMessage.NativeFlowMessage.fromObject({
      buttons: [
        {
          name: 'quick_reply',
          buttonParamsJson: JSON.stringify({
            display_text: `🎬 ${tradutor.texto11 || 'Video MP4'}`,
            id: buttonId(usedPrefix, result.url, 'MP4')
          })
        },
        {
          name: 'quick_reply',
          buttonParamsJson: JSON.stringify({
            display_text: `🎵 ${tradutor.texto12 || 'Audio MP3'}`,
            id: buttonId(usedPrefix, result.url, 'MP3')
          })
        }
      ]
    })
  };
}

function formatCount(n) {
  return Number(n).toLocaleString('es-MX');
}

// Orden de vías: 1º tikwm por hashtag (challenge), 2º tikwm feed/search,
// 3º Vercel Chromium solo si las anteriores fallan (respaldo final; en
// vivo TikTok le exige login desde la IP de Vercel). Cada vía reporta su
// resultado por debug (si está activo) y el error exacto si falla.
async function searchTikTok(query, tradutor, debug = async () => {}) {
  const errors = [];
  for (const [name, fn] of [
    ['hashtag', tiktokSearchChallenge],
    ['tikwm', tiktokSearchTikwm],
    ['Vercel', tiktokSearchVercel]
  ]) {
    try {
      return await fn(query, tradutor, debug);
    } catch (error) {
      errors.push(`${name}: ${error.message}`);
    }
  }
  throw new Error(errors.join(' | '));
}

const TIKWM_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Referer: 'https://www.tikwm.com/',
  Accept: 'application/json'
};

// Vía 1: búsqueda por hashtag de tikwm. GET /api/challenge/search
// resuelve la consulta al hashtag (con espacios también: "gato gracioso"
// → gatogracioso) y GET /api/challenge/posts trae los videos con
// portada, autor y stats. Verificado en vivo 2026-12-13 desde VM:
// feed/search responde Cloudflare 403, pero challenge/search y
// challenge/posts responden 200 con resultados (sacamostro, gato,
// bad bunny). Reintenta porque a veces corta la respuesta.
async function tiktokSearchChallenge(query, tradutor, debug = async () => {}, maxRetries = 3) {
  await debug(`🔎 [tiktoksearch] Vía 1/3: tikwm hashtag…`);
  let lastError = null;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    const started = Date.now();
    try {
      const search = await axios.get('https://www.tikwm.com/api/challenge/search', {
        params: { keywords: query.replace(/^#/, ''), count: 5 },
        headers: TIKWM_HEADERS,
        timeout: 15000
      });
      const challenge = search.data?.data?.challenge_list?.[0];
      if (!challenge?.id) throw new Error(`sin hashtag para "${query}"`);
      const posts = await axios.get('https://www.tikwm.com/api/challenge/posts', {
        params: { challenge_id: challenge.id, count: 30, cursor: 0 },
        headers: TIKWM_HEADERS,
        timeout: 20000
      });
      const videos = posts.data?.data?.videos || [];
      const mapped = videos
        .filter((v) => v.author?.unique_id && v.video_id)
        .map((v) => ({
          description: v.title ? v.title.slice(0, 200) : tradutor.texto5,
          url: `https://www.tiktok.com/@${v.author.unique_id}/video/${v.video_id}`,
          cover: v.cover || v.origin_cover || '',
          author: v.author.unique_id,
          likeCount: v.digg_count || 0,
          playCount: v.play_count || 0,
          duration: v.duration || 0
        }));
      if (!mapped.length) throw new Error(tradutor.texto9);
      await debug(`✅ [tiktoksearch] hashtag #${challenge.cha_name}: HTTP ${posts.status} en ${Date.now() - started} ms · resultados: ${mapped.length}`);
      return mapped;
    } catch (error) {
      lastError = error.message;
      const status = error?.response?.status ? `HTTP ${error.response.status}` : 'sin respuesta HTTP';
      await debug(`⚠️ [tiktoksearch] hashtag intento ${attempt}/${maxRetries}: ${status} en ${Date.now() - started} ms · error: ${lastError}`);
      if (attempt < maxRetries) await new Promise(resolve => setTimeout(resolve, 1000 * attempt));
    }
  }
  throw new Error(lastError || tradutor.texto10);
}

// GET https://mystic-cf-test.vercel.app/api/tiktok-search?q=<query>
// → { ok, ms, mode, navStatus, title, count,
//     results: [{ id, desc, author, cover, link, stats }], error }
// Respaldo final, solo si tikwm falló. Timeout de 20 s (en vivo tardaba
// ~28-30 s hasta el login wall). Si TikTok exige login, el debug lo dice
// claro: "login wall" + el título que devolvió el endpoint.
async function tiktokSearchVercel(query, tradutor, debug) {
  const started = Date.now();
  await debug(`🔎 [tiktoksearch] Vía 3/3 (respaldo final): Vercel Chromium…`);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), VERCEL_TIMEOUT_MS);
  let response;
  try {
    response = await fetch(`${VERCEL_TIKTOK_SEARCH_URL}?q=${encodeURIComponent(query)}`, {
      signal: controller.signal,
      headers: { accept: 'application/json' }
    });
  } catch (error) {
    const ms = Date.now() - started;
    const detail = error?.name === 'AbortError'
      ? `timeout tras ${VERCEL_TIMEOUT_MS} ms sin respuesta del endpoint`
      : (error?.message || String(error));
    await debug(`⚠️ [tiktoksearch] Vercel: sin respuesta HTTP en ${ms} ms · error: ${detail}`);
    throw new Error(detail);
  } finally {
    clearTimeout(timer);
  }
  const ms = Date.now() - started;
  let payload = null;
  try { payload = await response.json(); } catch {}
  const results = Array.isArray(payload?.results) ? payload.results : [];
  const extra = [
    payload?.mode ? `mode=${payload.mode}` : null,
    payload?.navStatus != null ? `navStatus=${payload.navStatus}` : null,
    payload?.title ? `título="${payload.title}"` : null,
    payload?.ms != null ? `endpoint ${payload.ms} ms` : null
  ].filter(Boolean).join(' · ');
  if (!response.ok || payload?.ok === false || !results.length) {
    const loginWall = !results.length
      && /log ?in|iniciar sesión/i.test(String(payload?.title || payload?.error || ''));
    const detail = loginWall
      ? `login wall: TikTok exige login desde la IP de Vercel${payload?.title ? ` (título "${payload.title}")` : ''}`
      : (payload?.error
        || (!response.ok ? `HTTP ${response.status} (endpoint no disponible o sin desplegar)` : 'sin resultados'));
    await debug(`⚠️ [tiktoksearch] Vercel: HTTP ${response.status} en ${ms} ms${extra ? ` · ${extra}` : ''} · resultados: ${results.length} · error: ${detail}`);
    throw new Error(`HTTP ${response.status}: ${detail}`);
  }
  const mapped = results
    .map((v) => mapVercelResult(v, tradutor))
    .filter((v) => v.url);
  await debug(`✅ [tiktoksearch] Vercel: HTTP ${response.status} en ${ms} ms${extra ? ` · ${extra}` : ''} · resultados: ${mapped.length}`);
  if (!mapped.length) throw new Error('resultados sin link válido');
  return mapped;
}

function mapVercelResult(v, tradutor) {
  const author = typeof v?.author === 'string'
    ? v.author.replace(/^@/, '')
    : (v?.author?.username || v?.author?.unique_id || v?.author?.nickname || '');
  const stats = (v?.stats && typeof v.stats === 'object') ? v.stats : {};
  return {
    description: String(v?.desc || v?.description || tradutor.texto5).slice(0, 200),
    url: v?.link || v?.url || (author && v?.id ? `https://www.tiktok.com/@${author}/video/${v.id}` : ''),
    cover: v?.cover || '',
    author,
    likeCount: stats.likeCount ?? stats.digg_count ?? stats.likes ?? v?.likeCount ?? 0,
    playCount: stats.playCount ?? stats.play_count ?? stats.plays ?? v?.playCount ?? 0,
    duration: stats.duration ?? v?.duration ?? 0
  };
}

async function tiktokSearchTikwm(query, tradutor, debug = async () => {}, maxRetries = 3) {
    let retries = 0;
    let lastError = null;
    await debug(`🔎 [tiktoksearch] Vía 2/3: tikwm feed/search…`);
    while (retries < maxRetries) {
        const started = Date.now();
        try {
            const response = await axios.post("https://tikwm.com/api/feed/search",
                new URLSearchParams({
                    keywords: query,
                    count: '30',
                    cursor: '0',
                    HD: '1'
                }), {
                headers: {
                    "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
                    Cookie: "current_language=en",
                    "User-Agent": "Mozilla/5.0 (Linux Android 10 K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/116.0.0.0 Mobile Safari/537.36",
                },
                timeout: 10000
            });
            const ms = Date.now() - started;
            const videos = response.data?.data?.videos || [];
            if (videos.length === 0) {
                retries++;
                lastError = tradutor.texto9;
                await debug(`⚠️ [tiktoksearch] tikwm intento ${retries}/${maxRetries}: HTTP ${response.status} en ${ms} ms · resultados: 0 · error: ${lastError}`);
                await new Promise(resolve => setTimeout(resolve, 1000 * retries));
                continue;
            }
            const mapped = videos
              .filter((v) => v.play || v.wmplay || v.hdplay)
              .map((v) => ({
                description: v.title ? v.title.slice(0, 200) : tradutor.texto5,
                url: v.author?.unique_id && v.video_id
                  ? `https://www.tiktok.com/@${v.author.unique_id}/video/${v.video_id}`
                  : (v.play || v.wmplay || v.hdplay),
                cover: v.cover || v.origin_cover || '',
                author: v.author?.unique_id || '',
                likeCount: v.digg_count || 0,
                playCount: v.play_count || 0,
                duration: v.duration || 0
              }));
            await debug(`✅ [tiktoksearch] tikwm: HTTP ${response.status} en ${ms} ms · resultados: ${mapped.length}`);
            return mapped;
        } catch (error) {
            retries++;
            lastError = error.message;
            const status = error?.response?.status ? `HTTP ${error.response.status}` : 'sin respuesta HTTP';
            await debug(`⚠️ [tiktoksearch] tikwm intento ${retries}/${maxRetries}: ${status} en ${Date.now() - started} ms · error: ${lastError}`);
            await new Promise(resolve => setTimeout(resolve, 1000 * retries));
        }
    }
    throw new Error(lastError || tradutor.texto10);
}
