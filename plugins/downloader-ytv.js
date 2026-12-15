import fs from 'fs'
import yts from 'yt-search'
import { searchMusic, getVideoBuffer } from '../src/libraries/ytmusic.js'
import { canonicalUserJid } from '../src/libraries/lid.js'

// B8: igual que en downloader-yta.js — la lista de .playlist se busca
// por JID canónico, no por `from === m.sender`, para que no se pierda
// si el mapeo LID se aprende entre la búsqueda y el `.ytv N`.
const findMyList = (conn, sender) => (global.videoList || []).find((item) => canonicalUserJid(conn, item.from) === canonicalUserJid(conn, sender))

// Umbral de video del helper central (media-document.js): 60 MiB,
// bajo los 64 MB de video en conexión lenta.
let limit = 60

const extractVideoId = (link) => {
  const m = String(link || '').match(/(?:[?&]v=|youtu\.be\/|shorts\/|embed\/)([\w-]{11})/)
  return m ? (m[1] || m[2] || m[3] || m[4]) : null
}

const handler = async (m, { conn, args, usedPrefix, command }) => {
  const datas = global
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.downloader_ytv

  if (!args[0]) throw tradutor.texto1

  // Sufijo n/a (botones de .play: ".ytmp4 <link> n/a"): no mandar el
  // aviso de "enviando". Directo por comando (.ytmp4 <link>) sí va.
  const sinAviso = args[args.length - 1] === 'n/a'
  if (sinAviso) args = args.slice(0, -1)
  if (!args[0]) throw tradutor.texto1

  let videoId = ''
  let title = ''
  if (args[0].includes('you')) {
    videoId = extractVideoId(args[0])
  } else {
    const index = parseInt(args[0]) - 1
    if (!isNaN(index) && index >= 0) {
      if (Array.isArray(global.videoList) && global.videoList.length > 0) {
        const matchingItem = findMyList(conn, m.sender)
        if (matchingItem) {
          if (index < matchingItem.urls.length) {
            videoId = extractVideoId(matchingItem.urls[index])
          } else {
            throw `${tradutor.texto2} ${matchingItem.urls.length}*`
          }
        } else {
          throw `${tradutor.texto3[0]} (${usedPrefix + command} ${tradutor.texto3[1]} ${usedPrefix}playlist <texto>*`
        }
      } else {
        throw `${tradutor.texto4[0]} (${usedPrefix + command} ${tradutor.texto4[1]} ${usedPrefix}playlist <texto>*`
      }
    }
  }

  // Si no es link ni número de la lista, se busca por texto.
  if (!videoId) {
    const result = await searchMusic(args.join(' '), 'videos')
    if (!result) throw tradutor.texto9
    videoId = result.videoId
    title = result.title
  }

  const { key } = sinAviso ? { key: null } : await conn.sendMessage(m.chat, { text: tradutor.texto5 }, { quoted: m })

  try {
    const { buffer, mimeType } = await getVideoBuffer(videoId)
    const fileSizeInMB = buffer.byteLength / 1024 / 1024
    const roundedFileSizeInMB = fileSizeInMB.toFixed(2)
    if (!title) {
      const info = await yts({ videoId }).catch(() => null)
      title = info?.title || videoId
    }
    if (fileSizeInMB > limit) {
      await conn.sendMessage(m.chat, { document: buffer, caption: `${tradutor.texto6[0]} ${title}\n${tradutor.texto6[1]} ${roundedFileSizeInMB} MB`, fileName: title + '.mp4', mimetype: 'video/mp4' }, { quoted: m })
      if (key) await conn.sendMessage(m.chat, { text: `${tradutor.texto6[2]} ${roundedFileSizeInMB}${tradutor.texto6[3]} ${title}`, edit: key }, { quoted: m })
    } else {
      await conn.sendMessage(m.chat, { video: buffer, caption: `${tradutor.texto7[0]} ${title}\n${tradutor.texto7[1]} ${roundedFileSizeInMB} MB`, fileName: title + '.mp4', mimetype: mimeType || 'video/mp4' }, { quoted: m })
      if (key) await conn.sendMessage(m.chat, { text: `${tradutor.texto7[2]}`, edit: key }, { quoted: m })
    }
  } catch (error) {
    console.log('❌ Error en ytv:', error)
    await conn.sendMessage(m.chat, key ? { text: tradutor.texto8, edit: key } : { text: tradutor.texto8 }, { quoted: m })
    throw tradutor.texto9
  }
}

handler.help = ['ytv', 'ytmp4']
handler.tags = ['downloader']
// Fase 3: con el interruptor global activado (.limit on), cada uso cuesta 1 💎.
handler.limit = 1;
handler.command = /^(video|fgmp4|dlmp4|getvid|yt(v|mp4)?)$/i

export default handler
