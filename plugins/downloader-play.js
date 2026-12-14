import fs from 'fs'
import { searchMusic } from '../src/libraries/ytmusic.js'
import { sendButtonCard } from '../src/libraries/buttons-policy.js'

// .play / .play2: busca y responde con la tarjeta de info + botones
// Audio/Video. Los botones llevan el ID
// usedPrefix+ytmp3/ytmp4 + link + n/a: el sufijo n/a hace que el
// comando ytmpx no mande el aviso de "enviando" (ese aviso solo va
// cuando el usuario escribe .ytmp3/.ytmp4 directo). La descarga la
// hace downloader-yta.js / downloader-ytv.js con la misma cadena de
// siempre (src/libraries/ytmusic.js).
// Botones según política global: grupo CTA citado, privado quick,
// iOS texto plano con los IDs escritos (ver buttons-policy.js).

// Miniatura del video (YouTube ya la sirve en JPEG): se baja y se pasa
// tal cual como imagen de cabecera. Sin sharp y sin redimensionar.
const getThumb = async (source) => {
  try {
    if (typeof source === 'string' && (source.startsWith('http://') || source.startsWith('https://'))) {
      const res = await fetch(source, { headers: { 'user-agent': 'Mozilla/5.0' } })
      if (!res.ok) return null
      return Buffer.from(await res.arrayBuffer())
    }
    return Buffer.isBuffer(source) ? source : null
  } catch {
    return null
  }
}

let handler = async (m, { conn, args, text, usedPrefix, command }) => {
  const datas = global;
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje;
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`));
  const tradutor = _translate.plugins.descargas_play
  const tradutorBotones = _translate.plugins.descargas_play_botones

  if (!text) throw `${tradutor.texto1[0]} ${usedPrefix + command} ${tradutor.texto1[1]}`;

  const result = await searchMusic(args.join(' '), command === 'play2' ? 'videos' : 'songs')
  if (!result) return conn.reply(m.chat, tradutor.texto6, m);
  const bodyInfo = `${tradutor.texto2[0]} ${result.title}\n${tradutor.texto2[1]} ${result.ago || '?'}\n${tradutor.texto2[2]} ${result.duration?.timestamp || '?'}\n${tradutor.texto2[3]} ${formatNumber(result.views || 0)}\n${tradutor.texto2[4]} ${result.author?.name || '?'}\n${tradutor.texto2[5]} ${result.videoId}\n${tradutor.texto2[6]} ${result.type}\n${tradutor.texto2[7]} ${result.url}\n${tradutor.texto2[8]} ${result.author?.url || ''}`.trim();
  // Orden de la tarjeta: "< DESCARGAS - PLAY />", infos, nombre del
  // bot en el footer y botones. Sin título primero ni línea de
  // "toca un botón": solo la info del video.
  const body = bodyInfo;

  const thumb = await getThumb(result.thumbnail)
  await sendButtonCard(conn, m, {
    body,
    footer: global.wm || tradutorBotones.texto5,
    image: thumb,
    buttons: [
      [`🎵 ${tradutorBotones.texto3}`, `${usedPrefix}ytmp3 ${result.url} n/a`],
      [`🎬 ${tradutorBotones.texto4}`, `${usedPrefix}ytmp4 ${result.url} n/a`]
    ]
  })
};

handler.help = ['play', 'play2'];
handler.tags = ['downloader'];
// Fase 3: con el interruptor global activado (.limit on), cada uso cuesta 1 💎.
handler.limit = 1;
handler.command = /^(play|play2)$/i;

export default handler;

function formatNumber(num) {
  return num.toLocaleString();
}
