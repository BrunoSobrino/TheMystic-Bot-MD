/**
 * RE-JD — cliente de la API local de JDownloader 2.
 *
 * Idea de Rey: el bot NO descarga nada directo. Le pide a este servicio
 * (que corre junto a JDownloader 2 en su servidor) el nombre de un archivo
 * o un enlace; el servidor busca o usa el enlace, captura los formatos
 * disponibles y le responde al bot; el bot le pregunta al usuario en
 * WhatsApp qué archivo quiere y en qué calidad.
 *
 * Endpoints usados (API local de JD2, plugin Remote Control / API, por
 * defecto en http://127.0.0.1:3129):
 *   POST /linkgrabberv2/addLinks        { links, packageName, ... }
 *   POST /linkgrabberv2/queryPackages   { packageUUIDs, ... }
 *   POST /linkgrabberv2/queryLinks      { packageUUIDs, ... }
 *   POST /linkgrabberv2/moveToDownloadlist { linkIds, packageIds }
 *   POST /linkgrabberv2/removeLinks     { linkIds, packageIds }
 *   POST /linkgrabberv2/cleanup         { mode, ... }
 *   POST /downloadsV2/queryLinks        { ... }
 *   POST /downloadsV2/queryPackages     { ... }
 *   POST /downloadsV2/start
 *   POST /downloadsV2/stop
 *
 * ESTADO: prototipo sin probar contra un JD2 real. Los endpoints de
 * arriba son los documentados de la API local de JD2, pero hay que
 * verificarlos contra el JD2 del servidor de Rey (versión, plugin
 * Remote Control activado, puerto). Si un endpoint cambia de nombre,
 * se cambia en un solo lugar: JD_ENDPOINTS.
 *
 * JDownloader es Java y pesado en RAM/disco: corre en un proceso
 * aparte del bot, nunca en el mismo proceso. Esta librería solo habla
 * por HTTP con él.
 */

import fs from 'fs'

const DEFAULT_TIMEOUT_MS = 30_000

// Campos que se le piden a JD2 en queryLinks/queryPackages, como los pide
// el cliente myjdownloader. Sin estos flags, JD2 devuelve solo un mínimo
// de campos y puede faltar el uuid del enlace (sin uuid, el bot no puede
// mover el enlace a descargas y moveToDownloadlist da BAD_PARAMETERS).
const LINK_QUERY_FIELDS = {
  addedDate: true,
  availability: true,
  bytesLoaded: true,
  bytesTotal: true,
  enabled: true,
  name: true,
  packageUUID: true,
  url: true,
  status: true,
  priority: true,
  host: true,
  running: true,
  variants: true
}
const PACKAGE_QUERY_FIELDS = {
  availableOfflineCount: true,
  availableOnlineCount: true,
  bytesTotal: true,
  childCount: true,
  comment: true,
  enabled: true,
  hosts: true,
  name: true,
  saveTo: true,
  uuid: true
}
// Campos para /downloadsV2/queryLinks (la espera de la descarga). Sin
// estos flags, JD2 devuelve solo nombre/uuid/paquete y NO el campo
// `finished` (ni bytesTotal): el bot nunca ve que terminó y espera
// hasta el tiempo límite aunque el archivo ya esté bajado.
const DOWNLOAD_QUERY_FIELDS = {
  name: true,
  uuid: true,
  packageUUID: true,
  bytesLoaded: true,
  bytesTotal: true,
  finished: true,
  enabled: true,
  running: true,
  status: true,
  speed: true,
  eta: true,
  host: true,
  saveTo: true
}

export const JD_ENDPOINTS = {
  addLinks: '/linkgrabberv2/addLinks',
  queryPackages: '/linkgrabberv2/queryPackages',
  queryLinks: '/linkgrabberv2/queryLinks',
  moveToDownloadlist: '/linkgrabberv2/moveToDownloadlist',
  removeLinks: '/linkgrabberv2/removeLinks',
  cleanupLinkgrabber: '/linkgrabberv2/cleanup',
  queryDownloads: '/downloadsV2/queryLinks',
  queryDownloadPackages: '/downloadsV2/queryPackages'
}

export function loadConfig (env = process.env) {
  const maxFileMB = Number(env.MAX_FILE_MB || 500)
  const apiUrl = (env.JD_API_URL || 'http://127.0.0.1:3129').replace(/\/$/, '')
  // URL base del puente de archivos (modo remoto, p. ej. Replit).
  // Si está puesta, JD2 corre en otro servidor y el archivo se baja por
  // HTTP desde el puente; si no, se lee del disco local (modo original).
  const fileBaseUrl = (env.JD_FILE_URL || '').replace(/\/$/, '')
  return {
    apiUrl,
    user: env.JD_API_USER || '',
    password: env.JD_API_PASSWORD || '',
    downloadDir: env.DOWNLOAD_DIR || './downloads',
    fileBaseUrl,
    remote: Boolean(fileBaseUrl),
    maxFileBytes: Number.isFinite(maxFileMB) && maxFileMB > 0 ? maxFileMB * 1024 * 1024 : 0,
    timeoutMs: Number(env.REQUEST_TIMEOUT_MS || DEFAULT_TIMEOUT_MS),
    downloadTimeoutMs: Number(env.DOWNLOAD_TIMEOUT_MS || 3_600_000)
  }
}

/** Cola simple: una descarga a la vez por chat, para no saturar JD2 ni WhatsApp. */
export class ChatQueue {
  constructor () {
    this.running = new Map() // chatId -> Promise
  }

  /** Encola fn para un chat; las llamadas del mismo chat se ejecutan en orden. */
  enqueue (chatId, fn) {
    const previous = this.running.get(chatId) || Promise.resolve()
    const next = previous.then(fn, fn)
    this.running.set(chatId, next)
    next.finally(() => {
      if (this.running.get(chatId) === next) this.running.delete(chatId)
    })
    return next
  }

  isBusy (chatId) {
    return this.running.has(chatId)
  }
}

export class JDownloaderClient {
  /**
   * @param {object} [config] - ver loadConfig(). `fetchFn` permite inyectar
   * un fetch de pruebas (stub) sin tocar un JD2 real.
   */
  constructor (config = {}, fetchFn = globalThis.fetch) {
    this.config = { ...loadConfig(), ...config }
    this.fetchFn = fetchFn
    this.queue = new ChatQueue()
  }

  headers () {
    const headers = { 'Content-Type': 'application/json' }
    if (this.config.user) {
      headers.Authorization = 'Basic ' + Buffer.from(
        `${this.config.user}:${this.config.password}`
      ).toString('base64')
    }
    return headers
  }

  async call (endpoint, body = {}) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.config.timeoutMs)
    try {
      const res = await this.fetchFn(this.config.apiUrl + endpoint, {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify(body),
        signal: controller.signal
      })
      if (!res.ok) {
        const text = await res.text().catch(() => '')
        throw new Error(`JD2 ${endpoint} -> HTTP ${res.status}: ${text.slice(0, 200)}`)
      }
      const data = await res.json().catch(() => null)
      // Log en la consola del panel para ver qué responde la API de JD2.
      // Solo un resumen (endpoint, estado, cuántos paquetes/enlaces y sus
      // nombres), nunca el body completo ni credenciales.
      try {
        const list = Array.isArray(data) ? data : (data && Array.isArray(data.data) ? data.data : null)
        if (endpoint.includes('queryPackages') && list) {
          const names = list.map((p) => p.name || '?').slice(0, 5)
          console.log(`[jd] ${endpoint} -> ${res.status}, ${list.length} paquete(s): ${names.join(' | ') || '(ninguno)'}`)
        } else if (endpoint.includes('queryLinks') && list) {
          const names = list.map((l) => {
            const u = (l.url || '').slice(0, 60)
            const id = l.uuid !== undefined && l.uuid !== null ? `uuid=${l.uuid} (${typeof l.uuid})` : 'SIN UUID'
            const save = l.saveTo ? ` saveTo=${l.saveTo}` : ''
            return `${l.name || l.url || '?'} (${l.bytesTotal || l.size || 0} bytes) ${id}${u ? ` url=${u}` : ' SIN URL'}${save}`
          }).slice(0, 5)
          console.log(`[jd] ${endpoint} -> ${res.status}, ${list.length} enlace(s): ${names.join(' | ') || '(ninguno)'}`)
        } else {
          console.log(`[jd] ${endpoint} -> ${res.status}`)
        }
      } catch {}
      return data
    } catch (err) {
      if (err.name === 'AbortError') {
        throw new Error(`JD2 ${endpoint}: tiempo agotado (${this.config.timeoutMs} ms)`)
      }
      throw err
    } finally {
      clearTimeout(timer)
    }
  }

  /** Salud del servicio: JD2 responde a una consulta vacía del linkgrabber. */
  async health () {
    try {
      await this.call(JD_ENDPOINTS.queryPackages, { packageUUIDs: [] })
      return { ok: true }
    } catch (err) {
      return { ok: false, error: err.message }
    }
  }

  /**
   * Pide a JD2 que analice un enlace o un nombre.
   * - Si `input` es un enlace (http/https), JD2 lo analiza directo.
   * - Si es un nombre, JD2 NO busca por nombre por sí solo: el servidor
   *   debe resolverlo antes (ver docs/FLUJO.md, "búsqueda por nombre").
   *   Aquí se manda tal cual y se devuelve lo que JD2 encuentre; si JD2
   *   no reconoce el texto, devuelve un paquete vacío y el bot debe
   *   decirle al usuario que pegue el enlace.
   * Devuelve { packageName, variants } donde variants ya viene
   * normalizado por lib/formats.js.
   */
  async ask (input, { packageName = null, chatId = 'jd' } = {}) {
    const trimmed = String(input || '').trim()
    if (!trimmed) throw new Error('Falta el nombre o el enlace del archivo.')
    const name = packageName || `RE-JD ${chatId} ${Date.now()}`
    // En modo remoto NO se manda destinationFolder: es una ruta relativa
    // ('./downloads') y JD2 la puede resolver contra otra base que no sea
    // la carpeta del puente, así que el archivo cae fuera de ./downloads
    // y el puente responde 404 aunque JD2 diga finished. Sin ese campo,
    // JD2 usa su defaultdownloadfolder (absoluta, puesta por setup.sh en
    // el servidor) y el archivo queda donde el puente lo sirve. En modo
    // local sí se manda (bot y JD2 comparten disco y cwd).
    const addLinksBody = {
      links: trimmed,
      packageName: name,
      autostart: false,
      deepDecrypt: true,
      priority: 'DEFAULT',
      extractPassword: '',
      downloadPassword: '',
      overwritePackagizerEnabled: false
    }
    if (!this.config.remote) addLinksBody.destinationFolder = this.config.downloadDir
    await this.call(JD_ENDPOINTS.addLinks, addLinksBody)
    // JD2 analiza el enlace de forma asíncrona: se espera un poco y se
    // consulta el linkgrabber hasta que aparezcan variantes o se agote.
    const deadline = Date.now() + this.config.timeoutMs
    let last = { packages: [], links: [] }
    let loggedPkg = false
    while (Date.now() < deadline) {
      const packages = await this.call(JD_ENDPOINTS.queryPackages, { ...PACKAGE_QUERY_FIELDS })
      const allPkgs = packages?.data || packages || []
      const pkg = allPkgs.find(
        (p) => p.name === name || (p.name || '').includes(name)
      )
      if (pkg) {
        if (!loggedPkg) {
          loggedPkg = true
          console.log(`[jd] paquete encontrado: "${pkg.name}" (buscado: "${name}")`)
        }
        const links = await this.call(JD_ENDPOINTS.queryLinks, {
          ...LINK_QUERY_FIELDS,
          packageUUIDs: [pkg.uuid]
        })
        const list = links?.data || links || []
        if (list.length > 0) {
          last = { packages, links: list, package: pkg }
          break
        }
        last = { packages, links: list, package: pkg }
      } else if (allPkgs.length > 0) {
        // JD2 no creó un paquete con el nombre pedido: puede haberlo
        // renombrado, o el enlace ya estaba en el linkgrabber (JD2 no
        // duplica enlaces) y quedó en un paquete viejo. Se busca el
        // enlace por su URL en todos los paquetes.
        const uuids = allPkgs.map((p) => p.uuid).filter(Boolean)
        if (uuids.length > 0) {
          const res = await this.call(JD_ENDPOINTS.queryLinks, { ...LINK_QUERY_FIELDS, packageUUIDs: uuids })
          const allLinks = res?.data || res || []
          // Nombre del archivo que trae la URL (p. ej. menu.png). JD2 a
          // veces devuelve el enlace sin la URL completa (o con otra), así
          // que también se acepta coincidencia por nombre de archivo.
          const fileName = String(trimmed).split('/').pop().split('?')[0].split('#')[0] || ''
          const mine = allLinks.filter((l) => {
            const u = l.url || ''
            const n = l.name || ''
            if (u && (u === trimmed || u.includes(trimmed) || trimmed.includes(u))) return true
            if (n && fileName && n.toLowerCase() === fileName.toLowerCase()) return true
            return false
          })
          if (mine.length > 0) {
            if (!loggedPkg) {
              loggedPkg = true
              console.log(`[jd] enlace encontrado por URL en paquete viejo (JD2 no creó uno nuevo para "${name}")`)
            }
            last = { packages, links: mine, package: allPkgs.find((p) => p.uuid === (mine[0].packageUUID || mine[0].packageUuid)) || allPkgs[0] }
            break
          }
        }
      }
      await new Promise((r) => setTimeout(r, 2000))
    }
    if (!loggedPkg) console.log(`[jd] paquete NO encontrado: "${name}" (JD2 no creó el paquete o lo llamó distinto)`)
    console.log(`[jd] ask "${String(input).slice(0, 80)}" -> ${(last.links || []).length} enlace(s)`)
    return last
  }

  /**
   * Descarga la variante elegida por el usuario (por su linkId) y espera
   * a que termine o se agote el tiempo. Encola por chat: una a la vez.
   * Devuelve { filePath, bytesTotal } o lanza error.
   */
  async download (chatId, { linkIds, packageIds = [], fileName }) {
    return this.queue.enqueue(chatId, async () => {
      if (!Array.isArray(linkIds) || linkIds.length === 0) {
        throw new Error('Falta elegir una variante para descargar.')
      }
      // JD2 espera long[] (números). Si el variantId llegó como texto
      // (p. ej. el nombre del archivo porque queryLinks no devolvió uuid),
      // moveToDownloadlist lo rechaza con BAD_PARAMETERS.
      const numericIds = linkIds.map((id) => {
        const n = typeof id === 'number' ? id : Number(id)
        return Number.isFinite(n) ? n : id
      })
      console.log(`[jd] moveToDownloadlist linkIds=${JSON.stringify(numericIds)} packageIds=${JSON.stringify(packageIds)}`)
      const bad = numericIds.find((id) => typeof id !== 'number')
      if (bad !== undefined) {
        throw new Error(`JD2 no devolvió un uuid numérico para el enlace (llegó "${bad}"). No se puede mover a descargas.`)
      }
      // El API local (puerto 3128) espera un objeto JSonRequest para los
      // métodos con varios parámetros: {url, params, rid, apiVersion}.
      // El error de JD2 mostró que con params como TEXTOS lo rechaza
      // (data: "[1796099228264]"): params debe llevar los VALORES
      // directos (los arrays), no sus textos JSON.
      await this.call(JD_ENDPOINTS.moveToDownloadlist, {
        url: JD_ENDPOINTS.moveToDownloadlist,
        params: [numericIds, packageIds],
        rid: Date.now(),
        apiVersion: 1
      })
      // El API local de JD2 NO tiene /downloadsV2/start (DownloadsAPIV2 no
      // define ningún método start/stop; por eso daba API_COMMAND_NOT_FOUND).
      // No hace falta: al mover el enlace a descargas, el controlador de
      // JD2 lo baja solo. Se pasa directo a esperar que termine.
      const deadline = Date.now() + this.config.downloadTimeoutMs
      while (Date.now() < deadline) {
        const downloads = await this.call(JD_ENDPOINTS.queryDownloads, { ...DOWNLOAD_QUERY_FIELDS })
        const list = downloads?.data || downloads || []
        const mine = list.filter((d) => linkIds.includes(d.uuid))
        const done = mine.filter((d) => d.finished === true)
        if (mine.length > 0 && done.length === mine.length) {
          const total = done.reduce((acc, d) => acc + (d.bytesTotal || 0), 0)
          if (this.config.maxFileBytes > 0 && total > this.config.maxFileBytes) {
            throw new Error(
              `El archivo pesa ${Math.round(total / 1024 / 1024)} MB, más que el límite de ${Math.round(this.config.maxFileBytes / 1024 / 1024)} MB.`
            )
          }
          const resolvedName = done[0].name || done[0].filename || fileName || ''
          // Diagnóstico: preguntar a JD2 en qué carpeta guardó el paquete
          // (saveTo). El enlace no trae saveTo; el paquete sí. Así la
          // consola muestra la ruta exacta del archivo.
          try {
            const pkgUuid = done[0].packageUUID
            if (pkgUuid !== undefined && pkgUuid !== null) {
              const pkgs = await this.call(JD_ENDPOINTS.queryDownloadPackages, { ...PACKAGE_QUERY_FIELDS, packageUUIDs: [pkgUuid] })
              const pkgList = pkgs?.data || pkgs || []
              const pkg = pkgList.find((p) => p.uuid === pkgUuid) || pkgList[0]
              if (pkg) console.log(`[jd] paquete descarga "${pkg.name || '?'}" saveTo=${pkg.saveTo || '(vacío)'}`)
            }
          } catch {}
          // Modo remoto: el archivo está en el servidor de JD2 y se baja
          // por HTTP desde el puente de archivos (JD_FILE_URL).
          if (this.config.remote) {
            if (!resolvedName) throw new Error('JD2 no devolvió el nombre del archivo descargado.')
            const fileUrl = `${this.config.fileBaseUrl}/${encodeURIComponent(resolvedName)}`
            return { fileUrl, fileName: resolvedName, bytesTotal: total }
          }
          // Modo local: JD2 puede devolver saveTo como ruta completa del
          // archivo, como carpeta, o vacío. Se resuelven los tres casos
          // mirando el disco; si no hay saveTo se usa el downloadDir.
          const saveTo = done[0].saveTo || ''
          let resolvedPath = ''
          if (saveTo) {
            try {
              const stat = fs.statSync(saveTo)
              if (stat.isFile()) resolvedPath = saveTo
              else if (stat.isDirectory() && resolvedName) resolvedPath = `${saveTo.replace(/[/\\]$/, '')}/${resolvedName}`
            } catch {}
          }
          if (!resolvedPath) {
            resolvedPath = resolvedName ? `${this.config.downloadDir.replace(/[/\\]$/, '')}/${resolvedName}` : this.config.downloadDir
          }
          return { filePath: resolvedPath, bytesTotal: total }
        }
        await new Promise((r) => setTimeout(r, 5000))
      }
      throw new Error('La descarga no terminó en el tiempo límite.')
    })
  }

  /**
   * Baja un archivo remoto (fileUrl, del puente de archivos) a destPath.
   * Usa la misma autenticación del API y escribe por streaming para no
   * cargar el archivo entero en memoria. Solo para el modo remoto.
   */
  async fetchFile (fileUrl, destPath) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.config.downloadTimeoutMs)
    try {
      const res = await this.fetchFn(fileUrl, {
        headers: this.headers(),
        signal: controller.signal
      })
      if (!res.ok) {
        const text = await res.text().catch(() => '')
        throw new Error(`Puente de archivos -> HTTP ${res.status}: ${text.slice(0, 200)}`)
      }
      const { pipeline } = await import('node:stream/promises')
      const { Readable } = await import('node:stream')
      // res.body puede ser un WHATWG ReadableStream (fetch de Node/undici)
      // o un stream de Node (node-fetch v2 lo devuelve como PassThrough).
      // Readable.fromWeb() solo acepta el primero; el segundo se usa tal cual.
      const body = res.body
      if (!body) throw new Error('Puente de archivos -> respuesta sin contenido.')
      const src = typeof body.getReader === 'function' ? Readable.fromWeb(body) : body
      await pipeline(src, fs.createWriteStream(destPath))
      return destPath
    } catch (err) {
      if (err.name === 'AbortError') {
        throw new Error('La descarga del archivo desde el puente tardó demasiado.')
      }
      throw err
    } finally {
      clearTimeout(timer)
    }
  }

  /** Limpia el linkgrabber y la lista de descargas terminadas. */
  async cleanup () {
    await this.call(JD_ENDPOINTS.cleanupLinkgrabber, { mode: 'REMOVE_ALL' }).catch(() => null)
  }
}

export default JDownloaderClient
