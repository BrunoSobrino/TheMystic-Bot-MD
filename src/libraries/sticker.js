import { dirname } from 'path'
import { fileURLToPath } from 'url'
import * as fs from 'fs'
import * as path from 'path'
import * as  crypto from 'crypto'
import { ffmpeg } from './converter.js'
import { spawn } from 'child_process'
import uploadFile from './uploadFile.js'
import uploadImage from './uploadImage.js'
import { fileTypeFromBuffer } from 'file-type'
import webp from 'node-webpmux'
import fetch from 'node-fetch'

const __dirname = dirname(fileURLToPath(import.meta.url))
const tmp = path.join(__dirname, '../tmp')
/**
 * Image to Sticker
 * @param {Buffer} img Image Buffer
 * @param {String} url Image URL
 */
function sticker2(img, url) {
  return new Promise(async (resolve, reject) => {
    try {
      if (url) {
        const res = await fetch(url)
        if (res.status !== 200) throw await res.text()
        img = Buffer.from(await res.arrayBuffer())
      }
      const inp = path.join(tmp, +new Date + '.jpeg')
      await fs.promises.writeFile(inp, img)
      const ff = spawn('ffmpeg', [
        '-y',
        '-i', inp,
        '-vf', 'scale=512:512:flags=lanczos:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000,setsar=1',
        '-f', 'png',
        '-'
      ])
      ff.on('error', reject)
      ff.on('close', async () => {
        await fs.promises.unlink(inp)
      })
      const bufs = []
      const [_spawnprocess, ..._spawnargs] = [...(global.support.gm ? ['gm'] : global.support.magick ? ['magick'] : []), 'convert', 'png:-', 'webp:-']
      const im = spawn(_spawnprocess, _spawnargs)
      im.on('error', e => conn.reply(m.chat, util.format(e), m))
      im.stdout.on('data', chunk => bufs.push(chunk))
      ff.stdout.pipe(im.stdin)
      im.on('exit', () => {
        resolve(Buffer.concat(bufs))
      })
    } catch (e) {
      reject(e)
    }
  })
}

/**
 * Image/Video to Sticker
 * @param {Buffer} img Image/Video Buffer
 * @param {String} url Image/Video URL
 * @param {String} packname EXIF Packname
 * @param {String} author EXIF Author
 */
async function sticker3(img, url, packname, author) {
  url = url ? url : await uploadFile(img)
  const res = await fetch('https://api.xteam.xyz/sticker/wm?' + new URLSearchParams(Object.entries({
    url,
    packname,
    author
  })))
  return Buffer.from(await res.arrayBuffer())
}

/**
 * Image to Sticker
 * @param {Buffer} img Image/Video Buffer
 * @param {String} url Image/Video URL
 */
async function sticker4(img, url) {
  if (url) {
    const res = await fetch(url)
    if (res.status !== 200) throw await res.text()
    img = Buffer.from(await res.arrayBuffer())
  }
  return await ffmpeg(img, [
    '-vf', 'scale=512:512:flags=lanczos:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000,setsar=1'
  ], 'jpeg', 'webp')
}

async function sticker5(img, url, packname, author, categories = [''], extra = {}) {
  const { Sticker } = await import('wa-sticker-formatter')
  const stickerMetadata = {
    type: 'default',
    pack: packname,
    author,
    categories,
    ...extra
  }
  return (new Sticker(img ? img : url, stickerMetadata)).toBuffer()
}

// Tope de tamaño del sticker animado: por encima de ~1 MB WhatsApp ya no
// lo descarga (visto en vivo con uno de 11 MB). 900 KB deja margen para el
// EXIF y sigue descargando; ≤500 KB además anima en todos los clientes.
const MAX_STICKER_BYTES = 900 * 1024

function probeMedia(file) {
  return new Promise(resolve => {
    const ff = spawn('ffprobe', ['-v', 'error', '-select_streams', 'v:0',
      '-show_entries', 'stream=width,height:format=duration', '-of', 'json', file])
    let out = ''
    ff.stdout.on('data', chunk => out += chunk)
    ff.on('error', () => resolve(null))
    ff.on('close', () => {
      try {
        const json = JSON.parse(out)
        const stream = json.streams?.[0] || {}
        resolve({
          duration: parseFloat(json.format?.duration) || 0,
          width: stream.width || 0,
          height: stream.height || 0
        })
      } catch {
        resolve(null)
      }
    })
  })
}

// Parámetros según duración, sin recortar nunca el video: a más duración,
// menos fps/tamaño/calidad para que el primer intento ya quepa en el tope
// y no haya que reprocesar. Cap de ~360 frames totales en videos largos.
function animatedParams(duration) {
  const d = duration > 0 ? duration : 10
  const fps = Math.max(3, Math.min(15, Math.round((360 / d) * 2) / 2))
  if (d <= 6) return { fps, size: 320, quality: 65, compression: 4 }
  if (d <= 10) return { fps, size: 320, quality: 55, compression: 4 }
  if (d <= 20) return { fps, size: 288, quality: 50, compression: 4 }
  if (d <= 35) return { fps, size: 256, quality: 45, compression: 5 }
  if (d <= 60) return { fps, size: 256, quality: 42, compression: 5 }
  if (d <= 120) return { fps, size: 224, quality: 38, compression: 6 }
  return { fps, size: 192, quality: 32, compression: 6 }
}

function runFfmpegWebp(input, out, filter, options) {
  return new Promise((resolve, reject) => {
    const ff = spawn('ffmpeg', ['-y', '-v', 'error', '-i', input, '-an',
      '-vcodec', 'libwebp', '-vf', filter, ...options, '-loop', '0', '-f', 'webp', out])
    const timer = setTimeout(() => ff.kill('SIGKILL'), 180000)
    let stderr = ''
    ff.stderr.on('data', chunk => stderr += chunk)
    ff.on('error', err => { clearTimeout(timer); reject(err) })
    ff.on('close', async code => {
      clearTimeout(timer)
      if (code !== 0) return reject(new Error(`ffmpeg sticker: ${stderr.slice(-300)}`))
      try {
        resolve(await fs.promises.readFile(out))
      } catch (e) {
        reject(e)
      }
    })
  })
}

/**
 * Convert using ffmpeg. Video/GIF: compresión adaptativa por duración con
 * la duración completa y tope de tamaño. Imagen estática: como antes.
 * @param {string} img
 * @param {string} url
 */
async function sticker6(img, url) {
  if (url) {
    const res = await fetch(url)
    if (res.status !== 200) throw await res.text()
    img = Buffer.from(await res.arrayBuffer())
  }
  const type = await fileTypeFromBuffer(img) || {
    mime: 'application/octet-stream',
    ext: 'bin'
  }
  if (type.ext == 'bin') throw img
  const base = path.join(__dirname, `../tmp/${+new Date()}-${crypto.randomBytes(4).toString('hex')}`)
  const input = `${base}.${type.ext}`
  const out = `${base}.webp`
  await fs.promises.writeFile(input, img)
  try {
    const animated = /video/i.test(type.mime) || type.ext === 'gif'
    if (!animated) {
      return await runFfmpegWebp(input, out,
        `scale='min(320,iw)':min'(320,ih)':force_original_aspect_ratio=decrease,fps=15, pad=320:320:-1:-1:color=white@0.0, split [a][b]; [a] palettegen=reserve_transparent=on:transparency_color=ffffff [p]; [b][p] paletteuse`, [])
    }
    const probe = await probeMedia(input)
    let params = animatedParams(probe?.duration)
    let best = null
    for (let attempt = 0; attempt < 3; attempt++) {
      const { fps, size, quality, compression } = params
      const result = await runFfmpegWebp(input, out,
        `fps=${fps},scale=${size}:${size}:force_original_aspect_ratio=decrease,pad=${size}:${size}:-1:-1:color=white@0.0,format=yuva420p`,
        ['-quality', String(quality), '-compression_level', String(compression)])
      if (!best || result.length < best.length) best = result
      if (result.length <= MAX_STICKER_BYTES) return result
      // Reintento descendente proporcional a cuánto se pasó del tope.
      const ratio = Math.sqrt(MAX_STICKER_BYTES / result.length)
      params = {
        fps: Math.max(3, Math.round(fps * Math.max(0.6, ratio) * 2) / 2),
        size: size > 256 ? 256 : size > 224 ? 224 : size > 192 ? 192 : 160,
        quality: Math.max(20, quality - 12),
        compression: 6
      }
    }
    return best
  } finally {
    fs.promises.unlink(input).catch(() => {})
    fs.promises.unlink(out).catch(() => {})
  }
}
/**
 * Add WhatsApp JSON Exif Metadata
 * Taken from https://github.com/pedroslopez/whatsapp-web.js/pull/527/files
 * new json made by https://github.com/Skidy89
 * @param {Buffer} webpSticker 
 * @param {String} packname 
 * @param {String} author 
 * @param {String} categories 
 * @param {Object} extra 
 * @returns 
 */
async function addExif(webpSticker, packname, author, categories = [''], metadata) {
  const img = new webp.Image();
  const stickerPackId = 'MYSTIC' + crypto.randomBytes(12).toString('hex').toUpperCase()
  const json = {
      "sticker-pack-id": metadata.packId ? metadata.packId : `${stickerPackId}`,
      "sticker-pack-name": packname ? packname : undefined,
      "sticker-pack-publisher": author ? author : undefined,
      "android-app-store-link": metadata.androidAppStoreLink ? metadata.androidAppStoreLink : undefined,
      "ios-app-store-link": metadata.iosAppStoreLink ? metadata.iosAppStoreLink : undefined,
      "is-ai-sticker": metadata.isAiSticker ? 1 : undefined,
      "is-first-party-sticker": metadata.isFirstPartySticker ? 1 : undefined,
      "accessibility-text": metadata.accessibilityText ? metadata.accessibilityText : undefined,
      "avatar-sticker-template-id": metadata.templateId ? metadata.templateId : undefined,
      "is-avatar-sticker": metadata.isAvatarSticker ? 1 : undefined,
      "sticker-maker-source-type": metadata.stickerMakerSourceType ? metadata.stickerMakerSourceType : undefined,
      "emojis": categories ? categories : undefined
  };
  const exifAttr = Buffer.from([0x49, 0x49, 0x2A, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00]);
  const jsonBuffer = Buffer.from(JSON.stringify(json), 'utf8');
  const exif = Buffer.concat([exifAttr, jsonBuffer]);
  exif.writeUIntLE(jsonBuffer.length, 14, 4);
  await img.load(webpSticker)
  img.exif = exif
  return await img.save(null)
}

/**
 * Image/Video to Sticker
 * @param {Buffer} img Image/Video Buffer
 * @param {String} url Image/Video URL
 * @param {...String} 
*/
async function sticker(img, url, ...args) {
  let lastError, stiker, smallest
  // Video/GIF: la ruta local va primero (comprime con tope de tamaño y no
  // sube el archivo a una API externa que devolvía stickers de varios MB).
  const type = img ? await fileTypeFromBuffer(img).catch(() => null) : null
  const animated = /video/i.test(type?.mime || '') || type?.ext === 'gif' ||
    /\.(mp4|mov|webm|gif)(\?|$)/i.test(url || '')
  const chain = animated
    ? [global.support.ffmpeg && sticker6, sticker3, sticker5,
      global.support.ffmpeg && global.support.ffmpegWebp && sticker4,
      global.support.ffmpeg && (global.support.convert || global.support.magick || global.support.gm) && sticker2]
    : [sticker3, global.support.ffmpeg && sticker6, sticker5,
      global.support.ffmpeg && global.support.ffmpegWebp && sticker4,
      global.support.ffmpeg && (global.support.convert || global.support.magick || global.support.gm) && sticker2]
  for (const func of chain.filter(f => f)) {
    try {
      stiker = await func(img, url, ...args)
      if (!Buffer.isBuffer(stiker) || stiker.includes('html')) continue
      if (stiker.includes('WEBP')) {
        if (!smallest || stiker.length < smallest.length) smallest = stiker
        // Ninguna ruta devuelve un sticker que WhatsApp no pueda descargar;
        // si una se pasa del tope, se prueba la siguiente.
        if (stiker.length > MAX_STICKER_BYTES) continue
        try {
          return await addExif(stiker, ...args)
        } catch {
          return stiker
        }
      }
      throw stiker.toString()
    } catch (err) {
      lastError = err
      continue
    }
  }
  // Si todas las rutas se pasaron del tope (video extremadamente largo),
  // se devuelve la más pequeña en vez de fallar.
  if (smallest) {
    try {
      return await addExif(smallest, ...args)
    } catch {
      return smallest
    }
  }
  return lastError
}

const support = {
  ffmpeg: true,
  ffprobe: true,
  ffmpegWebp: true,
  convert: true,
  magick: false,
  gm: false,
  find: false
}

global.support = support

export {
  sticker,
  sticker2,
  sticker3,
  sticker4,
  sticker6,
  addExif,
  support
}
