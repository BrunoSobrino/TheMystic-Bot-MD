import fs from 'fs'

// WhatsApp acepta audio/video como media hasta ~16 MB; como documento
// el límite es mucho mayor (hasta 2 GB). Umbral seguro: 15 MiB
// (15.7 MB), por debajo de los 16 MB de media.
export const WHATSAPP_MEDIA_LIMIT_BYTES = 15 * 1024 * 1024

const sizeOf = (media) => {
  try {
    if (Buffer.isBuffer(media)) return media.length
    const url = typeof media === 'string' ? media : media?.url
    if (typeof url === 'string' && url && !/^https?:\/\//i.test(url)) return fs.statSync(url).size
  } catch {}
  return null
}

// Tipo y peso si el contenido es audio/video (o documento mp3/mp4 ya
// convertido por un plugin). URL remota: peso desconocido (null), solo
// se puede reaccionar si el envío falla por tamaño.
export function mediaInfo(content) {
  if (!content || typeof content !== 'object') return null
  for (const type of ['audio', 'video']) {
    if (content[type]) return { type, size: sizeOf(content[type]) }
  }
  if (content.document && /\.(mp3|mp4|m4a|ogg|opus|webm|mkv)$/i.test(String(content.fileName || ''))) {
    return { type: 'document', size: sizeOf(content.document) }
  }
  return null
}

export function isSizeError(error) {
  const text = String(error?.message || error || '')
  return error?.statusCode === 413 || error?.status === 413 ||
    /too large|file size|entity too large|media.*(limit|size)|size.*limit|413/i.test(text)
}

// Mismo contenido como documento, con aviso corto de peso en el caption.
export function toDocumentContent(content, type, size, notice) {
  const ext = type === 'audio' ? '.mp3' : '.mp4'
  const { audio, video, ptt, seconds, ...rest } = content
  const fileName = rest.fileName && /\.[a-z0-9]{2,5}$/i.test(rest.fileName)
    ? rest.fileName
    : `${rest.fileName || 'archivo'}${ext}`
  const caption = [rest.caption, notice].filter(Boolean).join('\n')
  return {
    ...rest,
    document: content[type],
    mimetype: rest.mimetype || (type === 'audio' ? 'audio/mpeg' : 'video/mp4'),
    fileName,
    caption
  }
}

// Envío central: si audio/video supera el umbral va como documento; si
// el envío normal falla por tamaño, reintenta una vez como documento.
// Stickers, imágenes y documentos que no son mp3/mp4 no se tocan.
export async function sendWithDocumentFallback(send, jid, content, options, noticeFor) {
  const info = mediaInfo(content)
  if (!info) return send(jid, content, options)
  const notice = () => noticeFor(info.size)
  if (info.type === 'document') {
    if (info.size > WHATSAPP_MEDIA_LIMIT_BYTES && !String(content.caption || '').includes('📄')) {
      content = { ...content, caption: [content.caption, notice()].filter(Boolean).join('\n') }
    }
    return send(jid, content, options)
  }
  if (info.size !== null && info.size > WHATSAPP_MEDIA_LIMIT_BYTES) {
    return send(jid, toDocumentContent(content, info.type, info.size, notice()), options)
  }
  try {
    return await send(jid, content, options)
  } catch (error) {
    if (!isSizeError(error)) throw error
    return send(jid, toDocumentContent(content, info.type, info.size, notice()), options)
  }
}
