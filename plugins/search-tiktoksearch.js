// Codigo hecho para The Mystic - Bot - MD por https://github.com/BrunoSobrino
// By @BrunoSobrino
// Búsqueda: snippet scrape-tiktoksearch de XZEERH (autor Razeerh) adaptado en
// src/libraries/tiktok-search.js, con tikwm de respaldo si TikTok limita la IP.
import axios from 'axios';
import fs from 'fs';
import { buttonsEnabled } from '../src/libraries/device-detect.js';
import { tiktokSearch as tiktokSearchDirect } from '../src/libraries/tiktok-search.js';
import { resolveMedia, pickFormat, downloadToBuffer, MAX_AUDIO_BYTES, MAX_VIDEO_BYTES } from '../src/libraries/omdown.js';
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

// Vía principal: búsqueda directa al provider de TikTok (snippet XZEERH).
// Si TikTok limita la IP (respuesta vacía por risk-control) o faltan las
// dependencias, respaldo tikwm, que era la vía anterior.
async function searchTikTok(query, tradutor) {
  try {
    const [meta, payload] = await tiktokSearchDirect(query, { maxPages: 2 });
    const data = payload?.data || [];
    if (meta?.status === 200 && data.length) {
      return data
        .filter((v) => v.url)
        .map((v) => ({
          description: (v.description || tradutor.texto5).slice(0, 200),
          url: v.url,
          cover: v.video?.cover || '',
          author: v.author?.username || '',
          likeCount: v.stats?.likeCount || 0,
          playCount: v.stats?.playCount || 0,
          duration: v.video?.duration || 0
        }));
    }
  } catch {}
  return tiktokSearchTikwm(query, tradutor);
}

async function tiktokSearchTikwm(query, tradutor, maxRetries = 3) {
    let retries = 0;
    let lastError = null;
    while (retries < maxRetries) {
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
            const videos = response.data?.data?.videos || [];
            if (videos.length === 0) {
                retries++;
                lastError = tradutor.texto9;
                await new Promise(resolve => setTimeout(resolve, 1000 * retries));
                continue;
            }
            return videos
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
        } catch (error) {
            retries++;
            lastError = error.message;
            await new Promise(resolve => setTimeout(resolve, 1000 * retries));
        }
    }
    throw new Error(lastError || tradutor.texto10);
}
