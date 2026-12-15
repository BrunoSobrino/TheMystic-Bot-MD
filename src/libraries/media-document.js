import fs from 'fs'

// El límite de 16 MB es de la Cloud API, no de la app: en la app el
// video llega a 100 MB (720p, conexión rápida) / 64 MB (480p, conexión
// lenta), el documento a 2 GB y el audio no tiene cifra oficial.
// Umbrales conservadores por tipo, por debajo del peor caso conocido:
// audio 45 MiB y video 60 MiB (bajo los 64 MB de conexión lenta).
export const WHATSAPP_AUDIO_LIMIT_BYTES = 45 * 1024 * 1024
export const WHATSAPP_VIDEO_LIMIT_BYTES = 60 * 1024 * 1024
// Compatibilidad con el umbral único anterior; usar los de arriba.
export const WHATSAPP_MEDIA_LIMIT_BYTES = WHATSAPP_VIDEO_LIMIT_BYTES

const AUDIO_EXT = /\.(mp3|m4a|ogg|opus)$/i
const VIDEO_EXT = /\.(mp4|webm|mkv)$/i

const sizeOf = (media) => {
  try {
    if (Buffer.isBuffer(media)) return media.length
    const url = typeof media === 'string' ? media : media?.url
    if (typeof url === 'string' && url && !/^https?:\/\//i.test(url)) return fs.statSync(url).size
  } catch {}
  return null
}

// Tipo y peso si el contenido es audio/video (o documento de audio/video
// ya convertido por un plugin; ahí el tipo sale de la extensión).
// URL remota: peso desconocido (null), solo se puede reaccionar si el
// envío falla por tamaño.
export function mediaInfo(content) {
  if (!content || typeof content !== 'object') return null
  for (const type of ['audio', 'video']) {
    if (content[type]) return { type, mediaType: type, size: sizeOf(content[type]) }
  }
  if (content.document) {
    const fileName = String(content.fileName || '')
    const mediaType = AUDIO_EXT.test(fileName) ? 'audio' : VIDEO_EXT.test(fileName) ? 'video' : null
    if (mediaType) return { type: 'document', mediaType, size: sizeOf(content.document) }
  }
  return null
}

export function isSizeError(error) {
  const text = String(error?.message || error || '')
  return error?.statusCode === 413 || error?.status === 413 ||
    /too large|file size|entity too large|media.*(limit|size)|size.*limit|413/i.test(text)
}

// Techo que anuncia el host de subida en media_conn
// (hosts[].maxContentLengthBytes). Baileys lo expone en el socket vía
// refreshMediaConn pero su upload lo ignora; aquí manda el menor host
// válido, por prudencia. Sin dato válido: null.
export function hostCapFromMediaConn(mediaConn) {
  const hosts = Array.isArray(mediaConn) ? mediaConn : mediaConn?.hosts
  if (!Array.isArray(hosts)) return null
  let cap = null
  for (const host of hosts) {
    const raw = host?.maxContentLengthBytes
    const value = typeof raw?.toNumber === 'function' ? raw.toNumber() : Number(raw)
    if (Number.isFinite(value) && value > 0 && (cap === null || value < cap)) cap = value
  }
  return cap
}

// Resolutor cacheado del techo del host: una consulta por TTL (y una
// sola en vuelo), con timeout corto. Nunca lanza: si refreshMediaConn
// no existe, tarda o falla, devuelve null y el envío sigue con el
// umbral del tipo. Sin logs.
export function createHostCapResolver(refresh, { ttlMs = 10 * 60 * 1000, errorTtlMs = 60 * 1000, timeoutMs = 2500 } = {}) {
  let cached = null
  let expiresAt = 0
  let pending = null
  return async () => {
    if (typeof refresh !== 'function') return null
    if (Date.now() < expiresAt) return cached
    if (!pending) {
      pending = (async () => {
        try {
          const mediaConn = await Promise.race([
            Promise.resolve().then(refresh),
            new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), timeoutMs))
          ])
          cached = hostCapFromMediaConn(mediaConn)
          expiresAt = Date.now() + (cached === null ? errorTtlMs : ttlMs)
        } catch {
          cached = null
          expiresAt = Date.now() + errorTtlMs
        } finally {
          pending = null
        }
        return cached
      })()
    }
    return pending
  }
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

// Envío central: si audio/video supera su umbral va como documento; si
// el envío normal falla por tamaño, reintenta una vez como documento.
// `hostCapFor` es opcional (función async o número): el techo real es
// min(umbral del tipo, techo del host). Stickers, imágenes y
// documentos que no son de audio/video no se tocan.
export async function sendWithDocumentFallback(send, jid, content, options, noticeFor, hostCapFor) {
  const info = mediaInfo(content)
  if (!info) return send(jid, content, options)
  const notice = () => noticeFor(info.size)
  let limit = info.mediaType === 'audio' ? WHATSAPP_AUDIO_LIMIT_BYTES : WHATSAPP_VIDEO_LIMIT_BYTES
  if (info.size !== null && hostCapFor != null) {
    try {
      const cap = typeof hostCapFor === 'function' ? await hostCapFor() : Number(hostCapFor)
      if (Number.isFinite(cap) && cap > 0) limit = Math.min(limit, cap)
    } catch {}
  }
  if (info.type === 'document') {
    if (info.size > limit && !String(content.caption || '').includes('📄')) {
      content = { ...content, caption: [content.caption, notice()].filter(Boolean).join('\n') }
    }
    return send(jid, content, options)
  }
  if (info.size !== null && info.size > limit) {
    return send(jid, toDocumentContent(content, info.type, info.size, notice()), options)
  }
  try {
    return await send(jid, content, options)
  } catch (error) {
    if (!isSizeError(error)) throw error
    return send(jid, toDocumentContent(content, info.type, info.size, notice()), options)
  }
}
