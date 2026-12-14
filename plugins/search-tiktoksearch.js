// Codigo hecho para The Mystic - Bot - MD por https://github.com/BrunoSobrino
// By @BrunoSobrino
// Búsqueda: tikwm por hashtag (challenge/search + challenge/posts,
// verificado en vivo 2026-12-13 en el panel). Las vías que no
// funcionaron se eliminaron: directa XZEERH (403), tikwm feed/search
// (Cloudflare 403) y Vercel Chromium (TikTok exige login desde su IP).
import axios from 'axios';
import fs from 'fs';
import { buttonsEnabled } from '../src/libraries/device-detect.js';
import { downloadTikTok } from '../src/libraries/tiktok-download.js';
const { proto, generateWAMessageFromContent, generateWAMessageContent } = (await import("baileys"));

const MAX_CARDS = 10;

let handler = async (message, { conn, text, usedPrefix }) => {
  const idioma = global.db.data.users[message.sender]?.language || global.defaultLenguaje;
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.search_tiktoksearch
    if (!text) return conn.sendMessage(message.chat, { text: tradutor.texto1 }, { quoted: message });

    try {
        const processingMsg = await conn.sendMessage(message.chat, { text: tradutor.texto2 }, { quoted: message });
        let results = await searchTikTok(text, tradutor);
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
        const known = [tradutor.texto3, tradutor.texto4].includes(error.message);
        await conn.sendMessage(message.chat, {
            text: known ? error.message : `${tradutor.texto8}${tradutor.texto10}`
        }, { quoted: message });
    }
};

// ID de botón pedido por Bruno: usedPrefix + comando tiktok + link + formato,
// p. ej. ".tiktok https://www.tiktok.com/@user/video/123 MP4". Al tocarlo,
// este before lo resuelve y descarga ese link en ese formato (tikwm, la
// misma vía de .tiktok). También atiende el ID escrito como texto.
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
    const { buffer } = await downloadTikTok(link, isAudio);
    if (!buffer) throw new Error(tradutor.texto4);
    if (isAudio) {
      await conn.sendMessage(m.chat, { audio: buffer, mimetype: 'audio/mpeg', fileName: 'tiktok.mp3' }, { quoted: m });
    } else {
      await conn.sendMessage(m.chat, { video: buffer, mimetype: 'video/mp4', fileName: 'tiktok.mp4' }, { quoted: m });
    }
  } catch (error) {
    const known = error.message === tradutor.texto4;
    await conn.sendMessage(m.chat, {
      text: known ? error.message : `${tradutor.texto8}${tradutor.texto10}`
    }, { quoted: m });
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

const TIKWM_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Referer: 'https://www.tikwm.com/',
  Accept: 'application/json'
};

// Búsqueda por hashtag de tikwm. GET /api/challenge/search resuelve la
// consulta al hashtag (con espacios también: "gato gracioso" →
// gatogracioso) y GET /api/challenge/posts trae los videos con portada,
// autor y stats. Verificado en vivo 2026-12-13 en el panel.
// Reintenta porque a veces corta la respuesta.
async function searchTikTok(query, tradutor, maxRetries = 3) {
  let lastError = null;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const search = await axios.get('https://www.tikwm.com/api/challenge/search', {
        params: { keywords: query.replace(/^#/, ''), count: 5 },
        headers: TIKWM_HEADERS,
        timeout: 15000
      });
      const challenge = search.data?.data?.challenge_list?.[0];
      if (!challenge?.id) throw new Error(tradutor.texto3);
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
      if (!mapped.length) throw new Error(tradutor.texto3);
      return mapped;
    } catch (error) {
      lastError = error;
      if (error.message === tradutor.texto3) throw error;
      if (attempt < maxRetries) await new Promise(resolve => setTimeout(resolve, 1000 * attempt));
    }
  }
  throw lastError || new Error(tradutor.texto10);
}
