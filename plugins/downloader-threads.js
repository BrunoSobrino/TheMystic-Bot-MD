import fs from 'fs';
import { reportError } from '../src/libraries/errorReport.js';

// Threads: la página pública no entrega el JSON de medios sin sesión
// (probado 2026-12-30: sin video_versions ni og:video), así que se
// mantiene la API Delirius, que sí responde. Lo que cambia: validación
// de enlace, timeout y errores visibles (antes se tragaban con un
// console.log y el usuario no recibía nada).
const handler = async (m, { conn, args, command }) => {
  const idioma = global.db.data.users[m.sender]?.language || global.defaultLenguaje;
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`));
  const tradutor = _translate.plugins.downloader_threads;

  const url = (args[0] || '').trim();
  if (!url) throw tradutor.texto1;
  if (!/^https?:\/\/(www\.)?threads\.(net|com)\//i.test(url)) throw tradutor.texto1;

  try {
    const res = await fetch(
      `${global.BASE_API_DELIRIUS}/download/threads?url=${encodeURIComponent(url)}`,
      { signal: AbortSignal.timeout(30000) },
    );
    const data = await res.json().catch(() => null);
    const media = data?.data?.media || [];
    if (!data?.status || !media.length) {
      await conn.sendMessage(m.chat, { text: tradutor.texto3 + url }, { quoted: m });
      return;
    }
    const tdata = data.data;
    const txt = `${tradutor.texto2[0]}${tdata.username || '-'}${tradutor.texto2[1]}${tdata.description || '-'}${tradutor.texto2[2]}${tdata.likes ?? tdata.like ?? '-'}${tradutor.texto2[3]}${(tdata.is_verified ?? tdata.verified) ? '√' : '×'}${tradutor.texto2[4]}${media.length}${tradutor.texto2[5]}${url}${tradutor.texto2[6]}`;
    await conn.sendMessage(m.chat, { text: txt }, { quoted: m });
    for (const item of media) {
      if (item.type === 'image' && item.url) {
        await conn.sendMessage(m.chat, { image: { url: item.url } }, { quoted: m });
      } else if (item.type === 'video' && item.url) {
        await conn.sendMessage(m.chat, { video: { url: item.url } }, { quoted: m });
      }
    }
  } catch (error) {
    reportError({
      bot: conn?.user?.id || null,
      plugin: 'downloader-threads.js',
      command,
      user: m.sender,
      chat: m.chat,
      message: `[threads] ${error?.message || error}`,
      stack: error?.stack,
    });
    await conn.sendMessage(m.chat, { text: tradutor.texto3 + url }, { quoted: m });
  }
};

handler.command = /^(threadsd|threads|threaddl|thread)$/i;
handler.help = ['threadsd', 'threads', 'threaddl', 'thread'];
handler.tags = ['downloader'];
export default handler;
