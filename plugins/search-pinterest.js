const { proto, generateWAMessageFromContent, generateWAMessageContent } = await import('baileys')
import fs from 'fs'
import { supportsButtons } from '../src/libraries/device-detect.js'
import { quotedContextInfo } from '../src/libraries/buttons-policy.js'
import { reportError } from '../src/libraries/errorReport.js'
import pinterest from '../src/libraries/pinterest.js'

const SUB = {
  imagen: 'imagen', image: 'imagen', img: 'imagen', foto: 'imagen',
  video: 'video', videos: 'video',
  gif: 'gif', gifs: 'gif',
  dl: 'dl', download: 'dl', descargar: 'dl',
  stalk: 'stalk', cuenta: 'stalk', user: 'stalk', usuario: 'stalk',
  visual: 'visual', similar: 'visual', similares: 'visual'
}

async function carousel(conn, m, tradutor, title, footer, cards) {
  const push = []
  for (const [i, card] of cards.entries()) {
    if (!card.cover) continue
    try {
      push.push({
        body: proto.Message.InteractiveMessage.Body.fromObject({ text: `${tradutor.texto2}${i + 1}\n${card.title || ''}`.trim() }),
        footer: proto.Message.InteractiveMessage.Footer.fromObject({ text: global.pickbot }),
        header: proto.Message.InteractiveMessage.Header.fromObject({
          title: tradutor.texto4,
          hasMediaAttachment: true,
          imageMessage: await generateWAMessageContent({ image: { url: card.cover } }, { upload: conn.waUploadToServer }).then((res) => res.imageMessage)
        }),
        nativeFlowMessage: proto.Message.InteractiveMessage.NativeFlowMessage.fromObject({
          buttons: [{ name: 'cta_url', buttonParamsJson: JSON.stringify({ display_text: tradutor.texto3, url: card.link, merchant_url: card.link }) }]
        })
      })
    } catch {}
  }
  if (!push.length) return false
  const bot = generateWAMessageFromContent(m.chat, {
    viewOnceMessage: {
      message: {
        messageContextInfo: { deviceListMetadata: {}, deviceListMetadataVersion: 2 },
        interactiveMessage: proto.Message.InteractiveMessage.fromObject({
          body: proto.Message.InteractiveMessage.Body.create({ text: title }),
          footer: proto.Message.InteractiveMessage.Footer.create({ text: footer }),
          header: proto.Message.InteractiveMessage.Header.create({ hasMediaAttachment: false }),
          carouselMessage: proto.Message.InteractiveMessage.CarouselMessage.fromObject({ cards: push }),
          ...(quotedContextInfo(m) ? { contextInfo: quotedContextInfo(m) } : {})
        })
      }
    }
  }, { quoted: m })
  await conn.relayMessage(m.chat, bot.message, { messageId: bot.key.id })
  return true
}

const handler = async (m, { conn, usedPrefix, command, text }) => {
  const idioma = global.db.data.users[m.sender]?.language || global.defaultLenguaje
  const tradutor = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`)).plugins.search_pinterest
  const parts = String(text || '').trim().split(/\s+/).filter(Boolean)
  const sub = SUB[(parts[0] || '').toLowerCase()] || 'imagen'
  const arg = (SUB[(parts[0] || '').toLowerCase()] ? parts.slice(1) : parts).join(' ').trim()
  if (!arg) return conn.sendMessage(m.chat, {
    text: [tradutor.texto4, '', ...tradutor.texto7.map((e) => `• ${usedPrefix + command} ${e}`)].join('\n')
  }, { quoted: m })
  try {
    if (sub === 'dl') {
      const pin = await pinterest.downloadPin(arg)
      const media = (pin.media || []).slice(0, 10)
      if (!media.length) return conn.sendMessage(m.chat, { text: tradutor.texto8 }, { quoted: m })
      for (const [i, item] of media.entries()) {
        const caption = i === 0 ? `${tradutor.texto4}\n${pin.title || ''}\n${pin.url || ''}`.trim() : ''
        if (item.type === 'video') await conn.sendMessage(m.chat, { video: { url: item.url }, caption }, { quoted: m })
        else if (item.type === 'gif') await conn.sendMessage(m.chat, { video: { url: item.url }, gifPlayback: true, caption }, { quoted: m })
        else if (item.type === 'hls') await conn.sendMessage(m.chat, { text: `${caption}\n${item.url}`.trim() }, { quoted: m })
        else await conn.sendMessage(m.chat, { image: { url: item.url }, caption }, { quoted: m })
      }
      return
    }
    if (sub === 'stalk') {
      const u = await pinterest.stalkAccount(arg.replace(/^@/, ''))
      const lines = [
        tradutor.texto4, '',
        `□ *${u.fullName || u.username}* (@${u.username})`,
        u.about ? `□ ${u.about}` : '',
        `□ ${tradutor.texto9[0]}: ${u.followers ?? '-'} · ${tradutor.texto9[1]}: ${u.following ?? '-'}`,
        `□ Pins: ${u.pinCount ?? '-'} · Boards: ${u.boardCount ?? '-'}`,
        u.website ? `□ ${u.website}` : '',
        '', '*Boards:*',
        ...(u.boards || []).slice(0, 10).map((b, i) => `${i + 1}. ${b.name} (${b.pinCount ?? '-'} pins)`)
      ].filter(Boolean)
      if (u.avatar) await conn.sendMessage(m.chat, { image: { url: u.avatar }, caption: lines.join('\n') }, { quoted: m })
      else await conn.sendMessage(m.chat, { text: lines.join('\n') }, { quoted: m })
      return
    }
    let results
    if (sub === 'video') results = (await pinterest.searchVideos(arg, { limit: 10 })).results
    else if (sub === 'gif') results = (await pinterest.searchGifs(arg, { limit: 10 })).results
    else if (sub === 'visual') results = (await pinterest.visualSearch(arg)).results.slice(0, 10)
      .map((r) => ({ title: r.title, cover: r.image, link: r.link || `https://www.pinterest.com/pin/${r.id}/` }))
    else results = (await pinterest.searchPins(arg, { limit: 10 })).results
    const cards = results.map((r) => ({
      title: r.title || r.description || '',
      cover: r.cover || r.media?.[0]?.thumbnail || r.media?.[0]?.url,
      link: r.media?.[0]?.url || r.url || r.link
    })).filter((c) => c.cover && c.link)
    if (!cards.length) return conn.sendMessage(m.chat, { text: tradutor.texto8 }, { quoted: m })
    const footer = `${tradutor.texto5[0]}${arg}${tradutor.texto5[1]}${global.db.data.users[m.sender].name}`
    if (!supportsButtons(m) || !(await carousel(conn, m, tradutor, tradutor.texto4, footer, cards))) {
      const lines = [tradutor.texto4, '', footer, '', ...cards.map((c, i) => `${i + 1}. ${c.link}`)]
      await conn.sendMessage(m.chat, { text: lines.join('\n') }, { quoted: m })
    }
  } catch (error) {
    reportError({ plugin: 'search-pinterest', command, user: m.sender, chat: m.chat, message: error?.message || String(error), stack: error?.stack })
    await conn.sendMessage(m.chat, { text: tradutor.texto6 }, { quoted: m })
  }
}

handler.help = ['pinterest']
handler.tags = ['search']
handler.command = ['pinterest', 'pin']

export default handler
