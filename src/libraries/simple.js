// Fix 2025 - MysitcBot and Fu*k You Meta® - LID Fix 98% - replace lids for numbers real.
import path from "path";
import {
    toAudio
} from "./converter.js";
import chalk from "chalk";
import fetch from "node-fetch";
import PhoneNumber from "awesome-phonenumber";
import fs from "fs";
import util from "util";
import {
    fileTypeFromBuffer
} from "file-type";
import {
    format
} from "util";
import {
    fileURLToPath
} from "url";
import store from "./store.js";
import { createFakeQuoted } from "./fake-messages.js";
import { buttonsEnabled } from "./buttons-config.js";
import { applyButtonPolicy, buildClassicQuickContent, classicQuickPairs, getButtonMode, quotedContextInfo } from "./buttons-policy.js";
import { enrichElaina150Media } from "./elaina150.js";
import { sendWithDocumentFallback, createHostCapResolver } from "./media-document.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * @type {import("baileys")}
 */
const {
    default: _makeWaSocket,
    proto,
    downloadContentFromMessage,
    jidDecode,
    areJidsSameUser,
    generateWAMessage,
    generateForwardMessageContent,
    generateWAMessageFromContent,
    WAMessageStubType,
    extractMessageContent,
    makeInMemoryStore,
    getAggregateVotesInPollMessage,
    prepareWAMessageMedia,
    getVideoMetadata,
    getAudioDuration,
    WA_DEFAULT_EPHEMERAL,
} = await import("baileys");

// cta_copy sin header de imagen no renderiza en privado (probado en vivo
// 2026-12-18: con imagen de cabecera sí, sin ella no; en grupo sale igual).
// Si un interactivo lleva copy y no trae media, se usa global.imagen1
// como header. La subida se cachea: el imageMessage preparado se reusa.
let _copyHeaderImage = null;
async function copyHeaderImage(conn) {
  if (_copyHeaderImage) return _copyHeaderImage;
  if (!Buffer.isBuffer(global.imagen1) || !global.imagen1.length) return null;
  try {
    const media = await prepareWAMessageMedia({ image: global.imagen1 }, { upload: conn.waUploadToServer });
    _copyHeaderImage = media?.imageMessage || null;
  } catch {
    _copyHeaderImage = null;
  }
  return _copyHeaderImage;
}

// Convierte los mensajes con botones a texto plano (interruptor global
// desactivado). Cada mensaje es [text, footer, buffer, buttons, copy, urls, list]:
//   buttons: [[etiqueta, id]] (quick_reply) -> "• etiqueta: responde con\n id"
//   copy: texto/número (o [código])         -> "📋 código"
//   urls: [[etiqueta, url]] (cta_url)       -> "• etiqueta: url"
//   list: [[título, secciones]] (single_select) -> título y filas "• título: responde con\n id"
// Es una función pura (solo depende de su argumento), así se puede probar aislada.
// El `buffer` (imagen/vídeo) no se manda en el fallback: el texto plano con las
// opciones escritas es lo que tiene que llegar en todos los dispositivos.
function renderButtonMessagesAsText(messages) {
  const parts = [];
  for (const msg of (Array.isArray(messages) ? messages : [])) {
    if (!Array.isArray(msg)) continue;
    const [text = '', footer = '', _buffer, buttons, copy, urls, list] = msg;
    const lines = [];
    if (text) lines.push(String(text));
    if (footer) lines.push(String(footer));
    if (Array.isArray(buttons)) {
      for (const btn of buttons) {
        if (!Array.isArray(btn)) continue;
        const [label, id] = btn;
        if (label !== undefined && id !== undefined) lines.push(`• ${label}: responde con\n${id}`);
        else if (label !== undefined) lines.push(`• ${label}`);
      }
    }
    const copies = Array.isArray(copy) ? copy : (copy !== undefined && copy !== null && copy !== '' ? [copy] : []);
    for (const c of copies) {
      const code = Array.isArray(c) ? c[0] : c;
      if (code !== undefined && code !== null && code !== '') lines.push(`📋 ${code}`);
    }
    if (Array.isArray(urls)) {
      for (const u of urls) {
        if (!Array.isArray(u)) continue;
        const [label, url] = u;
        if (url) lines.push(`• ${label || url}: ${url}`);
        else if (label) lines.push(`• ${label}`);
      }
    }
    if (Array.isArray(list)) {
      for (const l of list) {
        if (!Array.isArray(l)) continue;
        const [title, sections] = l;
        if (title) lines.push(String(title));
        if (Array.isArray(sections)) {
          for (const sec of sections) {
            if (!sec || typeof sec !== 'object') continue;
            if (sec.title) lines.push(String(sec.title));
            if (Array.isArray(sec.rows)) {
              for (const row of sec.rows) {
                if (!row || typeof row !== 'object') continue;
                const desc = row.description ? ` — ${row.description}` : '';
                if (row.id !== undefined) lines.push(`• ${row.title || row.id}${desc}: responde con\n${row.id}`);
                else if (row.title) lines.push(`• ${row.title}${desc}`);
              }
            }
          }
        }
      }
    }
    if (lines.length) parts.push(lines.join('\n'));
  }
  return parts.join('\n\n');
}

// Modo de botones para los envíos centrales: con quoted real manda la
// política (grupo CTA citado, privado quick clásico con cita en
// código, iOS texto); sin quoted
// (broadcast) solo decide el interruptor global y el tipo de chat.
function buttonModeFor(jid, quoted) {
  if (quoted?.key?.id) return getButtonMode(quoted, jid);
  if (!buttonsEnabled()) return 'text';
  return typeof jid === 'string' && jid.endsWith('@g.us') ? 'cta' : 'quick';
}

export function makeWASocket(connectionOptions, options = {}) {
    /**
     * @type {import("baileys").WASocket | import("baileys").WALegacySocket}
     */
    if (global.opts["legacy"]) {
        throw new Error('La opción --legacy ya no existe en Baileys 7 (makeWALegacySocket fue eliminado). Arranca sin --legacy.');
    }
    const conn = _makeWaSocket(connectionOptions);

    // Audio general: las notas de voz (ptt) en MP3 llegan pero no se
    // reproducen en WhatsApp (solo Opus/OGG). Como muchos plugins mandan
    // audio con sendMessage directo, se convierte aquí, una sola vez, todo
    // audio ptt que no sea Opus; si la conversión falla, se manda como
    // audio normal (el MP3 sí se reproduce así). Los audios ya Opus y los
    // que no son ptt no se tocan. Las conversiones de archivos locales se
    // guardan en caché para no convertir el mismo audio cada vez.
    const _sendMessage = conn.sendMessage.bind(conn);
    const _pttCache = new Map();
    const _docNoticeCache = new Map();
    // Techo de subida que anuncia el host (media_conn), cacheado y sin
    // bloquear ni romper el envío si la librería no lo expone o falla.
    const _hostCapFor = createHostCapResolver(() => conn.refreshMediaConn?.());
    const _toPTTAudio = async (audio) => {
        let buffer = null;
        let cacheKey = null;
        const readLocalFile = (filePath) => {
            const st = fs.statSync(filePath);
            cacheKey = `${filePath}:${st.size}:${st.mtimeMs}`;
            if (_pttCache.has(cacheKey)) return _pttCache.get(cacheKey);
            buffer = fs.readFileSync(filePath);
            return null;
        };
        try {
            if (Buffer.isBuffer(audio)) {
                buffer = audio;
            } else if (typeof audio === 'string') {
                if (/^https?:\/\//i.test(audio)) return null;
                const cached = readLocalFile(audio);
                if (cached) return cached;
            } else if (audio && typeof audio.url === 'string') {
                if (/^https?:\/\//i.test(audio.url)) return null;
                const cached = readLocalFile(audio.url);
                if (cached) return cached;
            } else {
                return null;
            }
            const converted = await toAudio(buffer, 'mp3');
            const data = converted.data;
            await converted.delete().catch(() => {});
            if (cacheKey) {
                if (_pttCache.size >= 100) _pttCache.clear();
                _pttCache.set(cacheKey, data);
            }
            return data;
        } catch {
            return null;
        }
    };
    conn.sendMessage = async (jid, content, options) => {
        try {
            if (content && typeof content === 'object' && content.audio && content.ptt) {
                const mime = String(content.mimetype || '');
                const url = typeof content.audio === 'string' ? content.audio : content.audio?.url;
                const isOpus = /opus|ogg/i.test(mime) || (typeof url === 'string' && /\.(opus|ogg)$/i.test(url));
                if (!isOpus) {
                    const opus = await _toPTTAudio(content.audio);
                    if (opus) {
                        content = { ...content, audio: opus, mimetype: 'audio/ogg; codecs=opus' };
                    } else {
                        content = { ...content, ptt: false };
                    }
                }
            }
        } catch {
            try { content = { ...content, ptt: false }; } catch {}
        }
        // Elaina 1.5.0 fase 1: seconds/dimensiones de audio/video en
        // Buffer con los parsers puros nuevos, si la librería los trae.
        // Sin helper (librería vieja) o ante cualquier fallo, el
        // contenido sale tal cual, como antes.
        content = await enrichElaina150Media(content, { getVideoMetadata, getAudioDuration });
        // Audio/video que supera su umbral (audio 45 MiB, video 60 MiB;
        // el de 16 MB es de la Cloud API, no de la app) o el techo del
        // host de subida va como documento, con aviso corto de peso en
        // el idioma del usuario. Central: cubre play, spotify, tiktok,
        // facebook y cualquier plugin que mande audio/video por
        // sendMessage.
        const sender = options?.quoted?.key?.participant || options?.quoted?.key?.remoteJid || jid;
        const noticeFor = (size) => {
            const mb = size ? (size / 1024 / 1024).toFixed(2) : '?';
            try {
                const idioma = global.db?.data?.users?.[sender]?.language || global.defaultLenguaje || 'es';
                if (!_docNoticeCache.has(idioma)) {
                    const json = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`, 'utf8'));
                    _docNoticeCache.set(idioma, json.plugins?.media_documento?.texto1 || '📄 Enviado como documento por peso: {size} MB');
                }
                return _docNoticeCache.get(idioma).replace('{size}', mb);
            } catch {
                return `📄 Enviado como documento por peso: ${mb} MB`;
            }
        };
        return sendWithDocumentFallback(_sendMessage, jid, content, options, noticeFor, _hostCapFor);
    };

    const sock = Object.defineProperties(conn, {
        chats: {
            value: {
                ...(options.chats || {})
            },
            writable: true,
        },
        resolveUser: {
    /**
     * resolveUser by https://github.com/ReyEndymion/ani_mx_scans-md
     * Solo consulta la caché SÍNCRONA de Baileys (lidMapping.mappingCache):
     * con la caché fría `jid`/`lid` quedan en `null` y el llamador debe
     * tolerarlo (la resolución async es `getPNForLID`/`getLIDForPN`).
     * El `id` que se devuelve nunca trae el sufijo de dispositivo `:N`.
     * @param {String} id
     * @returns {{jid: String|null, lid: String|null, id: String, pn: String|null, type: 'jid'|'lid'|'unknown'}}
    */
   value(id) {
    if (!id || typeof id !== 'string') {
      return { jid: null, lid: null, id: null, pn: null, type: 'unknown' };
    }
    const [value, domain] = id.split('@');
    // B6 (auditoría LID): el usuario puede traer sufijo de dispositivo
    // (`521...:5@lid`); se quita ANTES de buscar en la caché, porque las
    // claves son `lid:<dígitos>` / `pn:<dígitos>` sin `:N`, y el `id` que se
    // devuelve también va sin sufijo.
    const user = value.split(':')[0];
    const mapping = conn.signalRepository?.lidMapping;
    const fromCache = (key) => mapping?.mappingCache?.get?.(key) ?? null;
    if (domain === 's.whatsapp.net') {
      // getLIDForPN es ASYNC en Baileys 7 (devuelve una Promesa): usarla aquí
      // convertía el resultado en "[object Promise]@lid". Solo la caché síncrona.
      const lid = fromCache(`pn:${user}`);
      return { jid: id, lid: lid ? `${lid}@lid` : null, id: user, pn: user, type: 'jid' };
    }
    if (domain === 'lid') {
      // getPNForLID es ASYNC en Baileys 7 (devuelve una Promesa): usarla aquí
      // convertía el resultado en "[object Promise]@s.whatsapp.net". Solo la caché síncrona.
      const pn = fromCache(`lid:${user}`);
      return { jid: pn ? `${pn}@s.whatsapp.net` : null, lid: id, id: user, pn: pn || null, type: 'lid' };
    }
    return { jid: id, lid: null, id: user, pn: null, type: 'unknown' };
        },
    },
        decodeJid: {
            value(jid) {
                if (!jid || typeof jid !== "string")
                    return (!nullish(jid) && jid) || null;
                return jid.decodeJid();
            },
        },
        logger: {
            get() {
                return {
                    info(...args) {
                        console.log(
                            chalk.bold.bgRgb(51, 204, 51)("INFO "),
                            `[${chalk.rgb(255, 255, 255)(new Date().toUTCString())}]:`,
                            chalk.cyan(format(...args)),
                        );
                    },
                    error(...args) {
                        console.log(
                            chalk.bold.bgRgb(247, 38, 33)("ERROR "),
                            `[${chalk.rgb(255, 255, 255)(new Date().toUTCString())}]:`,
                            chalk.rgb(255, 38, 0)(format(...args)),
                        );
                    },
                    warn(...args) {
                        console.log(
                            chalk.bold.bgRgb(255, 153, 0)("WARNING "),
                            `[${chalk.rgb(255, 255, 255)(new Date().toUTCString())}]:`,
                            chalk.redBright(format(...args)),
                        );
                    },
                    trace(...args) {
                        console.log(
                            chalk.grey("TRACE "),
                            `[${chalk.rgb(255, 255, 255)(new Date().toUTCString())}]:`,
                            chalk.white(format(...args)),
                        );
                    },
                    debug(...args) {
                        console.log(
                            chalk.bold.bgRgb(66, 167, 245)("DEBUG "),
                            `[${chalk.rgb(255, 255, 255)(new Date().toUTCString())}]:`,
                            chalk.white(format(...args)),
                        );
                    },
                };
            },
            enumerable: true,
        },
        sendNyanCat: {
            async value(jid, text = "", buffer, title, body, url, quoted, options) {
                if (buffer) {
                    try {
                        ((type = await conn.getFile(buffer)), (buffer = type.data));
                    } catch {
                        buffer = buffer;
                    }
                }
                const prep = generateWAMessageFromContent(
                    jid, {
                        extendedTextMessage: {
                            text: text,
                            contextInfo: {
                                externalAdReply: {
                                    title: title,
                                    body: body,
                                    thumbnail: buffer,
                                    sourceUrl: url,
                                },
                                mentionedJid: await conn.parseMention(text),
                            },
                        },
                    }, {
                        quoted: quoted
                    },
                );
                return conn.relayMessage(jid, prep.message, {
                    messageId: prep.key.id
                });
            },
        },
        sendPayment: {
            async value(jid, amount, text, quoted, options) {
                conn.relayMessage(
                    jid, {
                        requestPaymentMessage: {
                            currencyCodeIso4217: "PEN",
                            amount1000: amount,
                            requestFrom: null,
                            noteMessage: {
                                extendedTextMessage: {
                                    text: text,
                                    contextInfo: {
                                        externalAdReply: {
                                            showAdAttribution: true,
                                        },
                                        mentionedJid: conn.parseMention(text),
                                    },
                                },
                            },
                        },
                    }, {},
                );
            },
        },
        getFile: {
            /**
             * getBuffer hehe
             * @param {fs.PathLike} PATH
             * @param {Boolean} saveToFile
             */
            async value(PATH, saveToFile = false) {
                let res;
                let filename;
                const data = Buffer.isBuffer(PATH) ?
                    PATH :
                    PATH instanceof ArrayBuffer ?
                    PATH.toBuffer() :
                    /^data:.*?\/.*?;base64,/i.test(PATH) ?
                    Buffer.from(PATH.split`,` [1], "base64") :
                    /^https?:\/\//.test(PATH) ?
                    Buffer.from(await (res = await fetch(PATH)).arrayBuffer()) :
                    fs.existsSync(PATH) ?
                    ((filename = PATH), fs.readFileSync(PATH)) :
                    typeof PATH === "string" ?
                    PATH :
                    Buffer.alloc(0);
                if (!Buffer.isBuffer(data))
                    throw new TypeError("Result is not a buffer");
                const type = (await fileTypeFromBuffer(data)) || {
                    mime: "application/octet-stream",
                    ext: ".bin",
                };
                if (data && saveToFile && !filename)
                    ((filename = path.join(
                            __dirname,
                            "../tmp/" + new Date() * 1 + "." + type.ext,
                        )),
                        await fs.promises.writeFile(filename, data));
                return {
                    res,
                    filename,
                    ...type,
                    data,
                    deleteFile() {
                        return filename && fs.promises.unlink(filename);
                    },
                };
            },
            enumerable: true,
        },
        waitEvent: {
            /**
             * waitEvent
             * @param {String} eventName
             * @param {Boolean} is
             * @param {Number} maxTries
             */
            value(eventName, is = () => true, maxTries = 25) {
                // Idk why this exist?
                return new Promise((resolve, reject) => {
                    let tries = 0;
                    const on = (...args) => {
                        if (++tries > maxTries) reject("Max tries reached");
                        else if (is()) {
                            conn.ev.off(eventName, on);
                            resolve(...args);
                        }
                    };
                    conn.ev.on(eventName, on);
                });
            },
        },
        relayWAMessage: {
            async value(pesanfull) {
                if (pesanfull.message.audioMessage) {
                    await conn.sendPresenceUpdate("recording", pesanfull.key.remoteJid);
                } else {
                    await conn.sendPresenceUpdate("composing", pesanfull.key.remoteJid);
                }
                const mekirim = await conn.relayMessage(
                    pesanfull.key.remoteJid,
                    pesanfull.message, {
                        messageId: pesanfull.key.id
                    },
                );
                conn.ev.emit("messages.upsert", {
                    messages: [pesanfull],
                    type: "append",
                });
                return mekirim;
            },
        },
        sendFile: {
            /**
             * Send Media/File with Automatic Type Specifier
             * @param {String} jid
             * @param {String|Buffer} path
             * @param {String} filename
             * @param {String} caption
             * @param {import("baileys").proto.WebMessageInfo} quoted
             * @param {Boolean} ptt
             * @param {Object} options
             */
            async value(
                jid,
                path,
                filename = "",
                caption = "",
                quoted,
                ptt = false,
                options = {},
            ) {
                const type = await conn.getFile(path, true);
                let {
                    res,
                    data: file,
                    filename: pathFile
                } = type;
                if ((res && res.status !== 200) || file.length <= 65536) {
                    try {
                        throw {
                            json: JSON.parse(file.toString())
                        };
                    } catch (e) {
                        if (e.json) throw e.json;
                    }
                }
                const opt = {};
                if (quoted) opt.quoted = quoted;
                if (!type) options.asDocument = true;
                let mtype = "";
                let mimetype = options.mimetype || type.mime;
                let convert;
                if (
                    /webp/.test(type.mime) ||
                    (/image/.test(type.mime) && options.asSticker)
                )
                    mtype = "sticker";
                else if (
                    /image/.test(type.mime) ||
                    (/webp/.test(type.mime) && options.asImage)
                )
                    mtype = "image";
                else if (/video/.test(type.mime)) mtype = "video";
                else if (/audio/.test(type.mime)) {
                    ((convert = await toAudio(file, type.ext)),
                        (file = convert.data),
                        (pathFile = convert.filename),
                        (mtype = "audio"),
                        (mimetype = options.mimetype || "audio/mpeg; codecs=opus"));
                } else mtype = "document";
                if (options.asDocument) mtype = "document";

                delete options.asSticker;
                delete options.asLocation;
                delete options.asVideo;
                delete options.asDocument;
                delete options.asImage;

                const message = {
                    ...options,
                    caption,
                    ptt,
                    [mtype]: {
                        url: pathFile
                    },
                    mimetype,
                    fileName: filename || pathFile.split("/").pop(),
                };
                /**
                 * @type {import("baileys").proto.WebMessageInfo}
                 */
                let m;
                try {
                    m = await conn.sendMessage(jid, message, {
                        ...opt,
                        ...options
                    });
                } catch (e) {
                    console.error(e);
                    m = null;
                } finally {
                    if (!m)
                        m = await conn.sendMessage(
                            jid, {
                                ...message,
                                [mtype]: file
                            }, {
                                ...opt,
                                ...options
                            },
                        );
                    file = null; // releasing the memory
                    return m;
                }
            },
            enumerable: true,
        },
        sendContact: {
            /**
             * Send Contact
             * @param {String} jid
             * @param {String[][]|String[]} data
             * @param {import("baileys").proto.WebMessageInfo} quoted
             * @param {Object} options
             */
            async value(jid, data, quoted, options) {
                if (!Array.isArray(data[0]) && typeof data[0] === "string")
                    data = [data];
                const contacts = [];
                for (let [number, name] of data) {
                    // B1 (auditoría LID): si llega un JID en vez de un número
                    // pelado (`521...:5@lid`), quitar dominio y sufijo antes
                    // de dejar solo dígitos, o el `:5` se pegaba al número.
                    number = String(number).split('@')[0].split(':')[0].replace(/[^0-9]/g, "");
                    const njid = number + "@s.whatsapp.net";
                    const biz =
                        (await conn.getBusinessProfile(njid).catch((_) => null)) || {};
                    const vcard = `
BEGIN:VCARD
VERSION:3.0
N:;${name.replace(/\n/g, "\\n")};;;
FN:${name.replace(/\n/g, "\\n")}
TEL;type=CELL;type=VOICE;waid=${number}:${PhoneNumber("+" + number).getNumber("international")}${
            biz.description
              ? `
X-WA-BIZ-NAME:${(conn.chats[njid]?.vname || conn.getName(njid) || name).replace(/\n/, "\\n")}
X-WA-BIZ-DESCRIPTION:${biz.description.replace(/\n/g, "\\n")}
`.trim()
              : ""
          }
END:VCARD
        `.trim();
                    contacts.push({
                        vcard,
                        displayName: name
                    });
                }
                return await conn.sendMessage(
                    jid, {
                        ...options,
                        contacts: {
                            ...options,
                            displayName: (contacts.length >= 2 ?
                                `${contacts.length} kontak` :
                                contacts[0].displayName) || null,
                            contacts,
                        },
                    }, {
                        quoted,
                        ...options
                    },
                );
            },
            enumerable: true,
        },
        reply: {
            /**
             * Reply to a message
             * @param {String} jid
             * @param {String|Buffer} text
             * @param {import("baileys").proto.WebMessageInfo} quoted
             * @param {Object} options
             */
            value(jid, text = "", quoted, options) {
                return Buffer.isBuffer(text) ?
                    conn.sendFile(jid, text, "file", "", quoted, false, options) :
                    conn.sendMessage(jid, {
                        ...options,
                        text
                    }, {
                        quoted,
                        ...options
                    });
            },
        },

        /**
         * Send nativeFlowMessage
         * By: https://github.com/GataNina-Li
         */

        sendButtonMessages: {
            async value(jid, messages, quoted, options) {
                // Botones desactivados o iOS: mandar todo como texto
                // plano con las opciones escritas, en vez del
                // interactiveMessage. Mismo patrón que usan los plugins.
                if (buttonModeFor(jid, quoted) === 'text') {
                    const text = renderButtonMessagesAsText(messages);
                    if (text) {
                        await conn.sendMessage(jid, { text }, { quoted, ...options });
                    }
                    return;
                }
                messages.length > 1 ?
                    await conn.sendCarousel(jid, messages, quoted, options) :
                    await conn.sendNCarousel(jid, ...messages[0], quoted, options);
            },
        },

        /**
         * Send nativeFlowMessage
         */

        sendNCarousel: {
            async value(
                jid,
                text = "",
                footer = "",
                buffer,
                buttons,
                copy,
                urls,
                list,
                quoted,
                options,
            ) {
                let img, video;
                if (buffer) {
                    if (/^https?:\/\//i.test(buffer)) {
                        try {
                            const response = await fetch(buffer);
                            const contentType = response.headers.get("content-type");
                            if (/^image\//i.test(contentType)) {
                                img = await prepareWAMessageMedia({
                                    image: {
                                        url: buffer,
                                    },
                                }, {
                                    upload: conn.waUploadToServer,
                                    ...options,
                                }, );
                            } else if (/^video\//i.test(contentType)) {
                                video = await prepareWAMessageMedia({
                                    video: {
                                        url: buffer,
                                    },
                                }, {
                                    upload: conn.waUploadToServer,
                                    ...options,
                                }, );
                            } else {
                                console.error("Incompatible MIME type:", contentType);
                            }
                        } catch (error) {
                            console.error("Failed to get MIME type:", error);
                        }
                    } else {
                        try {
                            const type = await conn.getFile(buffer);
                            if (/^image\//i.test(type.mime)) {
                                img = await prepareWAMessageMedia({
                                    image: /^https?:\/\//i.test(buffer) ?
                                        {
                                            url: buffer,
                                        } :
                                        type && type?.data,
                                }, {
                                    upload: conn.waUploadToServer,
                                    ...options,
                                }, );
                            } else if (/^video\//i.test(type.mime)) {
                                video = await prepareWAMessageMedia({
                                    video: /^https?:\/\//i.test(buffer) ?
                                        {
                                            url: buffer,
                                        } :
                                        type && type?.data,
                                }, {
                                    upload: conn.waUploadToServer,
                                    ...options,
                                }, );
                            }
                        } catch (error) {
                            console.error("Failed to get file type:", error);
                        }
                    }
                }
                const dynamicButtons = buttons.map((btn) => ({
                    name: "quick_reply",
                    buttonParamsJson: JSON.stringify({
                        display_text: btn[0],
                        id: btn[1],
                    }),
                }));
                dynamicButtons.push(
                    copy && (typeof copy === "string" || typeof copy === "number") ?
                    {
                        name: "cta_copy",
                        buttonParamsJson: JSON.stringify({
                            display_text: "Copy",
                            copy_code: copy,
                        }),
                    } :
                    null,
                );
                urls?.forEach((url) => {
                    dynamicButtons.push({
                        name: "cta_url",
                        buttonParamsJson: JSON.stringify({
                            display_text: url[0],
                            url: url[1],
                            merchant_url: url[1],
                        }),
                    });
                });
                list?.forEach((lister) => {
                    dynamicButtons.push({
                        name: "single_select",
                        buttonParamsJson: JSON.stringify({
                            title: lister[0],
                            sections: lister[1],
                        }),
                    });
                });
                // Privado: quick clásico (buttonsMessage) SIN cita,
                // sin CTA/interactiveMessage. Solo
                // si todos los botones son quick_reply (<=3); con
                // copy/url/lista se queda el interactivo.
                const classicPairs = buttonModeFor(jid, quoted) === 'quick' ? classicQuickPairs(dynamicButtons.filter(Boolean)) : null;
                if (classicPairs) {
                    const classicMsg = generateWAMessageFromContent(jid, buildClassicQuickContent({
                        body: text || "",
                        footer: footer || wm,
                        imageMessage: img?.imageMessage || null,
                        videoMessage: video?.videoMessage || null,
                        buttons: classicPairs,
                    }), { userJid: conn.user.jid });
                    await conn.relayMessage(jid, classicMsg.message, { messageId: classicMsg.key.id });
                    return;
                }
                if (!img?.imageMessage && !video?.videoMessage && copy) {
                    const headerImage = await copyHeaderImage(conn);
                    if (headerImage) img = { imageMessage: headerImage };
                }
                const interactiveMessage = {
                    body: {
                        text: text || "",
                    },
                    footer: {
                        text: footer || wm,
                    },
                    header: {
                        hasMediaAttachment: img?.imageMessage || video?.videoMessage ? true : false,
                        imageMessage: img?.imageMessage || null,
                        videoMessage: video?.videoMessage || null,
                    },
                    nativeFlowMessage: {
                        buttons: applyButtonPolicy(dynamicButtons.filter(Boolean), buttonModeFor(jid, quoted)),
                        messageParamsJson: "",
                    },
                    ...Object.assign({
                        mentions: typeof text === "string" ? conn.parseMention(text || "@0") : [],
                        contextInfo: {
                            mentionedJid: typeof text === "string" ?
                                conn.parseMention(text || "@0") :
                                [],
                            ...quotedContextInfo(quoted),
                        },
                    }, {
                        ...(options || {}),
                        ...(conn.temareply?.contextInfo && {
                            contextInfo: {
                                ...(options?.contextInfo || {}),
                                ...conn.temareply?.contextInfo,
                                externalAdReply: {
                                    ...(options?.contextInfo?.externalAdReply || {}),
                                    ...conn.temareply?.contextInfo?.externalAdReply,
                                },
                            },
                        }),
                    }, ),
                };
                const messageContent = proto.Message.fromObject({
                    viewOnceMessage: {
                        message: {
                            messageContextInfo: {
                                deviceListMetadata: {},
                                deviceListMetadataVersion: 2,
                            },
                            interactiveMessage,
                        },
                    },
                });
                const msgs = await generateWAMessageFromContent(jid, messageContent, {
                    userJid: conn.user.jid,
                    quoted: quoted,
                    upload: conn.waUploadToServer,
                    ephemeralExpiration: WA_DEFAULT_EPHEMERAL,
                });
                await conn.relayMessage(jid, msgs.message, {
                    messageId: msgs.key.id,
                });
            },
        },
        /**
         * Send carouselMessage
         */
        sendCarousel: {
            async value(
                jid,
                text = "",
                footer = "",
                text2 = "",
                messages,
                quoted,
                options,
            ) {
                if (messages.length > 1) {
                    const cards = await Promise.all(
                        messages.map(
                            async ([
                                text = "",
                                footer = "",
                                buffer,
                                buttons,
                                copy,
                                urls,
                                list,
                            ]) => {
                                let img, video;
                                if (/^https?:\/\//i.test(buffer)) {
                                    try {
                                        const response = await fetch(buffer);
                                        const contentType = response.headers.get("content-type");
                                        if (/^image\//i.test(contentType)) {
                                            img = await prepareWAMessageMedia({
                                                image: {
                                                    url: buffer,
                                                },
                                            }, {
                                                upload: conn.waUploadToServer,
                                                ...options,
                                            }, );
                                        } else if (/^video\//i.test(contentType)) {
                                            video = await prepareWAMessageMedia({
                                                video: {
                                                    url: buffer,
                                                },
                                            }, {
                                                upload: conn.waUploadToServer,
                                                ...options,
                                            }, );
                                        } else {
                                            console.error("Incompatible MIME types:", contentType);
                                        }
                                    } catch (error) {
                                        console.error("Failed to get MIME type:", error);
                                    }
                                } else {
                                    try {
                                        const type = await conn.getFile(buffer);
                                        if (/^image\//i.test(type.mime)) {
                                            img = await prepareWAMessageMedia({
                                                image: /^https?:\/\//i.test(buffer) ?
                                                    {
                                                        url: buffer,
                                                    } :
                                                    type && type?.data,
                                            }, {
                                                upload: conn.waUploadToServer,
                                                ...options,
                                            }, );
                                        } else if (/^video\//i.test(type.mime)) {
                                            video = await prepareWAMessageMedia({
                                                video: /^https?:\/\//i.test(buffer) ?
                                                    {
                                                        url: buffer,
                                                    } :
                                                    type && type?.data,
                                            }, {
                                                upload: conn.waUploadToServer,
                                                ...options,
                                            }, );
                                        }
                                    } catch (error) {
                                        console.error("Failed to get file type:", error);
                                    }
                                }
                                const dynamicButtons = buttons.map((btn) => ({
                                    name: "quick_reply",
                                    buttonParamsJson: JSON.stringify({
                                        display_text: btn[0],
                                        id: btn[1],
                                    }),
                                }));
                                /*dynamicButtons.push(
              (copy && (typeof copy === 'string' || typeof copy === 'number')) && {
                name: 'cta_copy',
                buttonParamsJson: JSON.stringify({
                  display_text: 'Copy',
                  copy_code: copy
                })
              });*/
                                copy = Array.isArray(copy) ? copy : [copy];
                                copy.map((copy) => {
                                    dynamicButtons.push({
                                        name: "cta_copy",
                                        buttonParamsJson: JSON.stringify({
                                            display_text: "Copy",
                                            copy_code: copy[0],
                                        }),
                                    });
                                });
                                urls?.forEach((url) => {
                                    dynamicButtons.push({
                                        name: "cta_url",
                                        buttonParamsJson: JSON.stringify({
                                            display_text: url[0],
                                            url: url[1],
                                            merchant_url: url[1],
                                        }),
                                    });
                                });

                                list?.forEach((lister) => {
                                    dynamicButtons.push({
                                        name: "single_select",
                                        buttonParamsJson: JSON.stringify({
                                            title: lister[0],
                                            sections: lister[1],
                                        }),
                                    });
                                });

                                /*list?.forEach(lister => {
    dynamicButtons.push({
        name: 'single_select',
        buttonParamsJson: JSON.stringify({
            title: lister[0],
            sections: [{
		    title: lister[1],
                rows: [{
                    header: lister[2],
                    title: lister[3],
                    description: lister[4], 
                    id: lister[5]
                }]
            }]
        })
    });
});*/

                                if (!img?.imageMessage && !video?.videoMessage && copy?.length) {
                                    const headerImage = await copyHeaderImage(conn);
                                    if (headerImage) img = { imageMessage: headerImage };
                                }
                                return {
                                    body: proto.Message.InteractiveMessage.Body.fromObject({
                                        text: text || "",
                                    }),
                                    footer: proto.Message.InteractiveMessage.Footer.fromObject({
                                        text: footer || wm,
                                    }),
                                    header: proto.Message.InteractiveMessage.Header.fromObject({
                                        title: text2,
                                        subtitle: text || "",
                                        hasMediaAttachment: img?.imageMessage || video?.videoMessage ? true : false,
                                        imageMessage: img?.imageMessage || null,
                                        videoMessage: video?.videoMessage || null,
                                    }),
                                    nativeFlowMessage: proto.Message.InteractiveMessage.NativeFlowMessage.fromObject({
                                        buttons: applyButtonPolicy(dynamicButtons.filter(Boolean), buttonModeFor(jid, quoted)),
                                        messageParamsJson: "",
                                    }, ),
                                    ...Object.assign({
                                        mentions: typeof text === "string" ?
                                            conn.parseMention(text || "@0") :
                                            [],
                                        contextInfo: {
                                            mentionedJid: typeof text === "string" ?
                                                conn.parseMention(text || "@0") :
                                                [],
                                        },
                                    }, {
                                        ...(options || {}),
                                        ...(conn.temareply?.contextInfo && {
                                            contextInfo: {
                                                ...(options?.contextInfo || {}),
                                                ...conn.temareply?.contextInfo,
                                                externalAdReply: {
                                                    ...(options?.contextInfo?.externalAdReply || {}),
                                                    ...conn.temareply?.contextInfo?.externalAdReply,
                                                },
                                            },
                                        }),
                                    }, ),
                                };
                            },
                        ),
                    );
                    const interactiveMessage = proto.Message.InteractiveMessage.create({
                        body: proto.Message.InteractiveMessage.Body.fromObject({
                            text: text || "",
                        }),
                        footer: proto.Message.InteractiveMessage.Footer.fromObject({
                            text: footer || wm,
                        }),
                        header: proto.Message.InteractiveMessage.Header.fromObject({
                            title: text || "",
                            subtitle: text || "",
                            hasMediaAttachment: false,
                        }),
                        carouselMessage: proto.Message.InteractiveMessage.CarouselMessage.fromObject({
                            cards,
                        }),
                        ...Object.assign({
                            mentions: typeof text === "string" ?
                                conn.parseMention(text || "@0") :
                                [],
                            contextInfo: {
                                mentionedJid: typeof text === "string" ?
                                    conn.parseMention(text || "@0") :
                                    [],
                                ...quotedContextInfo(quoted),
                            },
                        }, {
                            ...(options || {}),
                            ...(conn.temareply?.contextInfo && {
                                contextInfo: {
                                    ...(options?.contextInfo || {}),
                                    ...conn.temareply?.contextInfo,
                                    externalAdReply: {
                                        ...(options?.contextInfo?.externalAdReply || {}),
                                        ...conn.temareply?.contextInfo?.externalAdReply,
                                    },
                                },
                            }),
                        }, ),
                    });
                    const messageContent = proto.Message.fromObject({
                        viewOnceMessage: {
                            message: {
                                messageContextInfo: {
                                    deviceListMetadata: {},
                                    deviceListMetadataVersion: 2,
                                },
                                interactiveMessage,
                            },
                        },
                    });
                    const msgs = await generateWAMessageFromContent(jid, messageContent, {
                        userJid: conn.user.jid,
                        quoted: quoted,
                        upload: conn.waUploadToServer,
                        ephemeralExpiration: WA_DEFAULT_EPHEMERAL,
                    });
                    await conn.relayMessage(jid, msgs.message, {
                        messageId: msgs.key.id,
                    });
                } else {
                    await conn.sendNCarousel(jid, ...messages[0], quoted, options);
                }
            },
        },

        // sendButton: {
        /**
         * send Button
         * @param {String} jid
         * @param {String} text
         * @param {String} footer
         * @param {Buffer} buffer
         * @param {String[] | String[][]} buttons
         * @param {import("baileys").proto.WebMessageInfo} quoted
         * @param {Object} options
         */
        /*   async value(jid, text = '', footer = '', buffer, buttons, quoted, options) {
            let type;
            if (Array.isArray(buffer)) (options = quoted, quoted = buttons, buttons = buffer, buffer = null);
            else if (buffer) {
              try {
                (type = await conn.getFile(buffer), buffer = type.data);
              } catch {
                buffer = null;
              }
            }
            if (!Array.isArray(buttons[0]) && typeof buttons[0] === 'string') buttons = [buttons];
            if (!options) options = {};
            const message = {
              ...options,
              [buffer ? 'caption' : 'text']: text || '',
              footer,
              buttons: buttons.map((btn) => ({
                buttonId: !nullish(btn[1]) && btn[1] || !nullish(btn[0]) && btn[0] || '',
                buttonText: {
                  displayText: !nullish(btn[0]) && btn[0] || !nullish(btn[1]) && btn[1] || '',
                },
              })),
              ...(buffer ?
                            options.asLocation && /image/.test(type.mime) ? {
                              location: {
                                ...options,
                                jpegThumbnail: buffer,
                              },
                            } : {
                              [/video/.test(type.mime) ? 'video' : /image/.test(type.mime) ? 'image' : 'document']: buffer,
                            } : {}),
            };

            return await conn.sendMessage(jid, message, {
              quoted,
              upload: conn.waUploadToServer,
              ...options,
            });
          },
          enumerable: true,
        },*/
        //-- new
        sendButton: {
            async value(
                jid,
                text = "",
                footer = "",
                buffer,
                buttons,
                copy,
                urls,
                quoted,
                options,
            ) {
                if (buttonModeFor(jid, quoted) === 'text') {
                    const plain = renderButtonMessagesAsText([[text, footer, buffer, buttons, copy, urls]]);
                    if (plain) await conn.sendMessage(jid, { text: plain }, { quoted, ...options });
                    return;
                }
                let img, video;

                if (/^https?:\/\//i.test(buffer)) {
                    try {
                        // Obtener el tipo MIME de la URL
                        const response = await fetch(buffer);
                        const contentType = response.headers.get("content-type");
                        if (/^image\//i.test(contentType)) {
                            img = await prepareWAMessageMedia({
                                image: {
                                    url: buffer
                                }
                            }, {
                                upload: conn.waUploadToServer
                            }, );
                        } else if (/^video\//i.test(contentType)) {
                            video = await prepareWAMessageMedia({
                                video: {
                                    url: buffer
                                }
                            }, {
                                upload: conn.waUploadToServer
                            }, );
                        } else {
                            console.error("Tipo MIME no compatible:", contentType);
                        }
                    } catch (error) {
                        console.error("Error al obtener el tipo MIME:", error);
                    }
                } else {
                    try {
                        const type = await conn.getFile(buffer);
                        if (/^image\//i.test(type.mime)) {
                            img = await prepareWAMessageMedia({
                                image: {
                                    url: buffer
                                }
                            }, {
                                upload: conn.waUploadToServer
                            }, );
                        } else if (/^video\//i.test(type.mime)) {
                            video = await prepareWAMessageMedia({
                                video: {
                                    url: buffer
                                }
                            }, {
                                upload: conn.waUploadToServer
                            }, );
                        }
                    } catch (error) {
                        console.error("Error al obtener el tipo de archivo:", error);
                    }
                }

                const dynamicButtons = buttons.map((btn) => ({
                    name: "quick_reply",
                    buttonParamsJson: JSON.stringify({
                        display_text: btn[0],
                        id: btn[1],
                    }),
                }));

                if (copy && (typeof copy === "string" || typeof copy === "number")) {
                    // Añadir botón de copiar
                    dynamicButtons.push({
                        name: "cta_copy",
                        buttonParamsJson: JSON.stringify({
                            display_text: "Copy",
                            copy_code: copy,
                        }),
                    });
                }

                // Añadir botones de URL
                if (urls && Array.isArray(urls)) {
                    urls.forEach((url) => {
                        dynamicButtons.push({
                            name: "cta_url",
                            buttonParamsJson: JSON.stringify({
                                display_text: url[0],
                                url: url[1],
                                merchant_url: url[1],
                            }),
                        });
                    });
                }

                // Privado: quick clásico (buttonsMessage) SIN cita,
                // sin CTA/interactiveMessage. Solo
                // si todos los botones son quick_reply (<=3); con
                // copy/url/lista se queda el interactivo.
                const classicPairs = buttonModeFor(jid, quoted) === 'quick' ? classicQuickPairs(dynamicButtons.filter(Boolean)) : null;
                if (classicPairs) {
                    const classicMsg = generateWAMessageFromContent(jid, buildClassicQuickContent({
                        body: text || "",
                        footer: footer || wm,
                        imageMessage: img?.imageMessage || null,
                        videoMessage: video?.videoMessage || null,
                        buttons: classicPairs,
                    }), { userJid: conn.user.jid });
                    await conn.relayMessage(jid, classicMsg.message, { messageId: classicMsg.key.id });
                    return;
                }
                if (!img?.imageMessage && !video?.videoMessage && copy) {
                    const headerImage = await copyHeaderImage(conn);
                    if (headerImage) img = { imageMessage: headerImage };
                }
                const interactiveMessage = {
                    body: {
                        text: text
                    },
                    footer: {
                        text: footer
                    },
                    header: {
                        hasMediaAttachment: !!(img?.imageMessage || video?.videoMessage),
                        imageMessage: img ? img.imageMessage : null,
                        videoMessage: video ? video.videoMessage : null,
                    },
                    nativeFlowMessage: {
                        buttons: applyButtonPolicy(dynamicButtons, buttonModeFor(jid, quoted)),
                        messageParamsJson: "",
                    },
                    ...(quotedContextInfo(quoted) ? { contextInfo: quotedContextInfo(quoted) } : {}),
                };

                let msgL = generateWAMessageFromContent(
                    jid, {
                        viewOnceMessage: {
                            message: {
                                interactiveMessage,
                            },
                        },
                    }, {
                        userJid: conn.user.jid,
                        quoted
                    },
                );

                conn.relayMessage(jid, msgL.message, {
                    messageId: msgL.key.id,
                    ...options,
                });
            },
        },

        sendList: {
            async value(
                jid,
                title,
                text,
                buttonText,
                listSections,
                quoted,
                options = {},
            ) {
                const sections = [...listSections];

                const message = {
                    interactiveMessage: {
                        header: {
                            title: title
                        },
                        body: {
                            text: text
                        },
                        nativeFlowMessage: {
                            buttons: [{
                                name: "single_select",
                                buttonParamsJson: JSON.stringify({
                                    title: buttonText,
                                    sections,
                                }),
                            }, ],
                            messageParamsJson: "",
                        },
                        ...(quotedContextInfo(quoted) ? { contextInfo: quotedContextInfo(quoted) } : {}),
                    },
                };
                await conn.relayMessage(jid, {
                    viewOnceMessage: {
                        message
                    }
                }, {});
            },
        },

        sendEvent: {
            async value(jid, text, des, loc, link) {
                let msg = generateWAMessageFromContent(
                    jid, {
                        messageContextInfo: {
                            messageSecret: randomBytes(32),
                        },
                        eventMessage: {
                            isCanceled: false,
                            name: text,
                            description: des,
                            location: {
                                degreesLatitude: 0,
                                degreesLongitude: 0,
                                name: loc,
                            },
                            joinLink: link,
                            startTime: "m.messageTimestamp",
                        },
                    }, {},
                );

                conn.relayMessage(jid, msg.message, {
                    messageId: msg.key.id,
                });
            },
            enumerable: true,
        },

        sendPoll: {
            async value(jid, name = "", optiPoll, options) {
                if (!Array.isArray(optiPoll[0]) && typeof optiPoll[0] === "string")
                    optiPoll = [optiPoll];
                if (!options) options = {};
                const pollMessage = {
                    name: name,
                    options: optiPoll.map((btn) => ({
                        optionName: (!nullish(btn[0]) && btn[0]) || "",
                    })),
                    selectableOptionsCount: 1,
                };
                return conn.relayMessage(
                    jid, {
                        pollCreationMessage: pollMessage
                    }, {
                        ...options
                    },
                );
            },
        },
        sendHydrated: {
            /**
             *
             * @param {String} jid
             * @param {String} text
             * @param {String} footer
             * @param {fs.PathLike} buffer
             * @param {String|string[]} url
             * @param {String|string[]} urlText
             * @param {String|string[]} call
             * @param {String|string[]} callText
             * @param {String[][]} buttons
             * @param {import("baileys").proto.WebMessageInfo} quoted
             * @param {Object} options
             */
            async value(
                jid,
                text = "",
                footer = "",
                buffer,
                url,
                urlText,
                call,
                callText,
                buttons,
                quoted,
                options,
            ) {
                let type;
                if (buffer) {
                    try {
                        ((type = await conn.getFile(buffer)), (buffer = type.data));
                    } catch {
                        buffer = buffer;
                    }
                }
                if (
                    buffer &&
                    !Buffer.isBuffer(buffer) &&
                    (typeof buffer === "string" || Array.isArray(buffer))
                )
                    ((options = quoted),
                        (quoted = buttons),
                        (buttons = callText),
                        (callText = call),
                        (call = urlText),
                        (urlText = url),
                        (url = buffer),
                        (buffer = null));
                if (!options) options = {};
                const templateButtons = [];
                if (url || urlText) {
                    if (!Array.isArray(url)) url = [url];
                    if (!Array.isArray(urlText)) urlText = [urlText];
                    templateButtons.push(
                        ...(url
                            .map((v, i) => [v, urlText[i]])
                            .map(([url, urlText], i) => ({
                                index: templateButtons.length + i + 1,
                                urlButton: {
                                    displayText: (!nullish(urlText) && urlText) ||
                                        (!nullish(url) && url) ||
                                        "",
                                    url: (!nullish(url) && url) ||
                                        (!nullish(urlText) && urlText) ||
                                        "",
                                },
                            })) || []),
                    );
                }
                if (call || callText) {
                    if (!Array.isArray(call)) call = [call];
                    if (!Array.isArray(callText)) callText = [callText];
                    templateButtons.push(
                        ...(call
                            .map((v, i) => [v, callText[i]])
                            .map(([call, callText], i) => ({
                                index: templateButtons.length + i + 1,
                                callButton: {
                                    displayText: (!nullish(callText) && callText) ||
                                        (!nullish(call) && call) ||
                                        "",
                                    phoneNumber: (!nullish(call) && call) ||
                                        (!nullish(callText) && callText) ||
                                        "",
                                },
                            })) || []),
                    );
                }
                if (buttons.length) {
                    if (!Array.isArray(buttons[0])) buttons = [buttons];
                    templateButtons.push(
                        ...(buttons.map(([text, id], index) => ({
                            index: templateButtons.length + index + 1,
                            quickReplyButton: {
                                displayText: (!nullish(text) && text) || (!nullish(id) && id) || "",
                                id: (!nullish(id) && id) || (!nullish(text) && text) || "",
                            },
                        })) || []),
                    );
                }
                const message = {
                    ...options,
                    [buffer ? "caption" : "text"]: text || "",
                    footer,
                    templateButtons,
                    ...(buffer ?
                        options.asLocation && /image/.test(type.mime) ?
                        {
                            location: {
                                ...options,
                                jpegThumbnail: buffer,
                            },
                        } :
                        {
                            [/video/.test(type.mime) ?
                                "video" :
                                /image/.test(type.mime) ?
                                "image" :
                                "document"
                            ]: buffer,
                        } :
                        {}),
                };
                return await conn.sendMessage(jid, message, {
                    quoted,
                    upload: conn.waUploadToServer,
                    ...options,
                });
            },
            enumerable: true,
        },
        sendHydrated2: {
            /**
             *
             * @param {String} jid
             * @param {String} text
             * @param {String} footer
             * @param {fs.PathLike} buffer
             * @param {String|string[]} url
             * @param {String|string[]} urlText
             * @param {String|string[]} call
             * @param {String|string[]} callText
             * @param {String[][]} buttons
             * @param {import("baileys").proto.WebMessageInfo} quoted
             * @param {Object} options
             */
            async value(
                jid,
                text = "",
                footer = "",
                buffer,
                url,
                urlText,
                url2,
                urlText2,
                buttons,
                quoted,
                options,
            ) {
                let type;
                if (buffer) {
                    try {
                        ((type = await conn.getFile(buffer)), (buffer = type.data));
                    } catch {
                        buffer = buffer;
                    }
                }
                if (
                    buffer &&
                    !Buffer.isBuffer(buffer) &&
                    (typeof buffer === "string" || Array.isArray(buffer))
                )
                    ((options = quoted),
                        (quoted = buttons),
                        (buttons = callText),
                        (callText = call),
                        (call = urlText),
                        (urlText = url),
                        (url = buffer),
                        (buffer = null));
                if (!options) options = {};
                const templateButtons = [];
                if (url || urlText) {
                    if (!Array.isArray(url)) url = [url];
                    if (!Array.isArray(urlText)) urlText = [urlText];
                    templateButtons.push(
                        ...(url
                            .map((v, i) => [v, urlText[i]])
                            .map(([url, urlText], i) => ({
                                index: templateButtons.length + i + 1,
                                urlButton: {
                                    displayText: (!nullish(urlText) && urlText) ||
                                        (!nullish(url) && url) ||
                                        "",
                                    url: (!nullish(url) && url) ||
                                        (!nullish(urlText) && urlText) ||
                                        "",
                                },
                            })) || []),
                    );
                }
                if (url2 || urlText2) {
                    if (!Array.isArray(url2)) url2 = [url2];
                    if (!Array.isArray(urlText2)) urlText2 = [urlText2];
                    templateButtons.push(
                        ...(url2
                            .map((v, i) => [v, urlText2[i]])
                            .map(([url2, urlText2], i) => ({
                                index: templateButtons.length + i + 1,
                                urlButton: {
                                    displayText: (!nullish(urlText2) && urlText2) ||
                                        (!nullish(url2) && url2) ||
                                        "",
                                    url: (!nullish(url2) && url2) ||
                                        (!nullish(urlText2) && urlText2) ||
                                        "",
                                },
                            })) || []),
                    );
                }
                if (buttons.length) {
                    if (!Array.isArray(buttons[0])) buttons = [buttons];
                    templateButtons.push(
                        ...(buttons.map(([text, id], index) => ({
                            index: templateButtons.length + index + 1,
                            quickReplyButton: {
                                displayText: (!nullish(text) && text) || (!nullish(id) && id) || "",
                                id: (!nullish(id) && id) || (!nullish(text) && text) || "",
                            },
                        })) || []),
                    );
                }
                const message = {
                    ...options,
                    [buffer ? "caption" : "text"]: text || "",
                    footer,
                    templateButtons,
                    ...(buffer ?
                        options.asLocation && /image/.test(type.mime) ?
                        {
                            location: {
                                ...options,
                                jpegThumbnail: buffer,
                            },
                        } :
                        {
                            [/video/.test(type.mime) ?
                                "video" :
                                /image/.test(type.mime) ?
                                "image" :
                                "document"
                            ]: buffer,
                        } :
                        {}),
                };
                return await conn.sendMessage(jid, message, {
                    quoted,
                    upload: conn.waUploadToServer,
                    ...options,
                });
            },
            enumerable: true,
        },
        cMod: {
            /**
             * cMod
             * @param {String} jid
             * @param {import("baileys").proto.WebMessageInfo} message
             * @param {String} text
             * @param {String} sender
             * @param {*} options
             * @returns
             */
            value(jid, message, text = "", sender = conn.user.jid, options = {}) {
                if (options.mentions && !Array.isArray(options.mentions))
                    options.mentions = [options.mentions];
                const copy = message.toJSON();
                delete copy.message.messageContextInfo;
                delete copy.message.senderKeyDistributionMessage;
                const mtype = Object.keys(copy.message)[0];
                const msg = copy.message;
                const content = msg[mtype];
                if (typeof content === "string") msg[mtype] = text || content;
                else if (content.caption) content.caption = text || content.caption;
                else if (content.text) content.text = text || content.text;
                if (typeof content !== "string") {
                    msg[mtype] = {
                        ...content,
                        ...options
                    };
                    msg[mtype].contextInfo = {
                        ...(content.contextInfo || {}),
                        mentionedJid: options.mentions || content.contextInfo?.mentionedJid || [],
                    };
                }
                if (copy.participant)
                    sender = copy.participant = sender || copy.participant;
                else if (copy.key.participant)
                    sender = copy.key.participant = sender || copy.key.participant;
                if (copy.key.remoteJid.includes("@s.whatsapp.net"))
                    sender = sender || copy.key.remoteJid;
                else if (copy.key.remoteJid.includes("@broadcast"))
                    sender = sender || copy.key.remoteJid;
                copy.key.remoteJid = jid;
                copy.key.fromMe = areJidsSameUser(sender, conn.user.id) || false;
                return proto.WebMessageInfo.fromObject(copy);
            },
            enumerable: true,
        },
        copyNForward: {
            /**
             * Exact Copy Forward
             * @param {String} jid
             * @param {import("baileys").proto.WebMessageInfo} message
             * @param {Boolean|Number} forwardingScore
             * @param {Object} options
             */
            async value(jid, message, forwardingScore = true, options = {}) {
                let vtype;
                if (options.readViewOnce && message.message.viewOnceMessage?.message) {
                    vtype = Object.keys(message.message.viewOnceMessage.message)[0];
                    delete message.message.viewOnceMessage.message[vtype].viewOnce;
                    message.message = proto.Message.fromObject(
                        JSON.parse(JSON.stringify(message.message.viewOnceMessage.message)),
                    );
                    message.message[vtype].contextInfo =
                        message.message.viewOnceMessage.contextInfo;
                }
                const mtype = Object.keys(message.message)[0];
                let m = generateForwardMessageContent(message, !!forwardingScore);
                const ctype = Object.keys(m)[0];
                if (
                    forwardingScore &&
                    typeof forwardingScore === "number" &&
                    forwardingScore > 1
                )
                    m[ctype].contextInfo.forwardingScore += forwardingScore;
                m[ctype].contextInfo = {
                    ...(message.message[mtype].contextInfo || {}),
                    ...(m[ctype].contextInfo || {}),
                };
                m = generateWAMessageFromContent(jid, m, {
                    ...options,
                    userJid: conn.user.jid,
                });
                await conn.relayMessage(jid, m.message, {
                    messageId: m.key.id,
                    additionalAttributes: {
                        ...options
                    },
                });
                return m;
            },
            enumerable: true,
        },
        fakeReply: {
            /**
             * Fake Replies
             * @param {String} jid
             * @param {String|Object} text
             * @param {String} fakeJid
             * @param {String} fakeText
             * @param {String} fakeGroupJid
             * @param {String} options
             */
            value(
                jid,
                text = "",
                fakeJid = this.user.jid,
                fakeText = "",
                fakeGroupJid,
                options,
            ) {
                // La cita falsa necesita un id válido (stanzaId) y remoteJid
                // para que WhatsApp la muestre; sin id no se ve el fake.
                // createFakeQuoted (src/libraries/fake-messages.js) garantiza
                // ambos y usa un id FAKE_ único.
                return conn.reply(jid, text, createFakeQuoted(fakeText, {
                    participant: fakeJid,
                    remoteJid: fakeGroupJid || jid,
                    fromMe: areJidsSameUser(fakeJid, conn.user.id),
                }), options);
            },
        },
        downloadM: {
            /**
             * Download media message
             * @param {Object} m
             * @param {String} type
             * @param {fs.PathLike | fs.promises.FileHandle} saveToFile
             * @return {Promise<fs.PathLike | fs.promises.FileHandle | Buffer>}
             */
            async value(m, type, saveToFile) {
                let filename;
                if (!m || !(m.url || m.directPath)) return Buffer.alloc(0);
                const stream = await downloadContentFromMessage(m, type);
                let buffer = Buffer.from([]);
                for await (const chunk of stream) {
                    buffer = Buffer.concat([buffer, chunk]);
                }
                if (saveToFile)({
                    filename
                } = await conn.getFile(buffer, true));
                return saveToFile && fs.existsSync(filename) ? filename : buffer;
            },
            enumerable: true,
        },
/*parseMention: {
    async value(text = "", groupChatId = null) {
        try {
            const esNumeroValido = (numero) => {
                const len = numero.length;
                if (len < 8 || len > 15) return false;
                const codigosValidos = ["521", "1", "7", "20", "27", "30", "31", "32", "33", "34", "36", "39", "40", "41", "43", "44", "45", "46", "47", "48", "49", "51", "52", "53", "54", "55", "56", "57", "58", "60", "61", "62", "63", "64", "65", "66", "81", "82", "84", "86", "90", "91", "92", "93", "94", "95", "98", "211", "212", "213", "216", "218", "220", "221", "222", "223", "224", "225", "226", "227", "228", "229", "230", "231", "232", "233", "234", "235", "236", "237", "238", "239", "240", "241", "242", "243", "244", "245", "246", "248", "249", "250", "251", "252", "253", "254", "255", "256", "257", "258", "260", "261", "262", "263", "264", "265", "266", "267", "268", "269", "290", "291", "297", "298", "299", "350", "351", "352", "353", "354", "355", "356", "357", "358", "359", "370", "371", "372", "373", "374", "375", "376", "377", "378", "379", "380", "381", "382", "383", "385", "386", "387", "389", "420", "421", "423", "500", "501", "502", "503", "504", "505", "506", "507", "508", "509", "590", "591", "592", "593", "594", "595", "596", "597", "598", "599", "670", "672", "673", "674", "675", "676", "677", "678", "679", "680", "681", "682", "683", "685", "686", "687", "688", "689", "690", "691", "692", "850", "852", "853", "855", "856", "880", "886", "960", "961", "962", "963", "964", "965", "966", "967", "968", "970", "971", "972", "973", "974", "975", "976", "977", "978", "979", "992", "993", "994", "995", "996", "998"];
                const valido = codigosValidos.some(codigo => numero.startsWith(codigo));
                if (!valido) return false;
                const numeroLimpio = numero.replace(/^(\d+)/, '').replace('@', '');
                if (!/^\d+$/.test(numeroLimpio)) return false;
                return true;
            };
            const resolveLidFromCache = async (jid, groupChatId) => {
                if (!jid || !jid.toString().endsWith('@lid')) {
                    return jid?.includes('@') ? jid : `${jid}@s.whatsapp.net`;
                }
                if (!groupChatId?.endsWith('@g.us')) {
                    return jid;
                }
                const lidKey = jid.split('@')[0];
                if (global.lidResolver) {
                    const userInfo = global.lidResolver.getUserInfo(lidKey);
                    if (userInfo && userInfo.jid && !userInfo.jid.endsWith('@lid') && !userInfo.notFound && !userInfo.error) {
                        return userInfo.jid;
                    }
                    try {
                        const resolvedJid = await global.lidResolver.resolveLid(jid, groupChatId, 2);
                        if (resolvedJid && !resolvedJid.endsWith('@lid')) {
                            return resolvedJid;
                        }
                    } catch (error) {
                        console.log(`[parseMention] Error resolviendo ${jid}:`, error.message);
                    }
                }
                if (typeof String.prototype.resolveLidToRealJid === 'function') {
                    try {
                        const resolved = await String.prototype.resolveLidToRealJid.call(
                            jid, 
                            groupChatId, 
                            conn || this, 
                            2, 
                            1000
                        );
                        if (resolved && !resolved.endsWith('@lid')) {
                            return resolved;
                        }
                    } catch (error) {
                        console.log(`[parseMention] Error en fallback para ${jid}:`, error.message);
                    }
                }
                return jid;
            };
            const mencionesEncontradas = text.match(/@(\d{5,20})/g) || [];
            const mentions = [];
            for (const m of mencionesEncontradas) {
                const numero = m.substring(1);
                if (esNumeroValido(numero)) {
                    mentions.push(`${numero}@s.whatsapp.net`);
                } else {
                    const lidJid = `${numero}@lid`;
                    const resolved = await resolveLidFromCache(lidJid, groupChatId);
                    mentions.push(resolved);
                }
            }
            return [...new Set(mentions.filter(mention => mention && mention.length > 0))];
        } catch (error) {
            console.error('[ERROR] En parseMention:', error.stack || error);
            return [];
        }
    },
    enumerable: true,
},*/
        parseMention: {
      value(text = "") {
        try {
          const esNumeroValido = (numero) => {
            const len = numero.length;
            if (len < 8 || len > 13) return false; 
            if (len > 10 && numero.startsWith("9")) return false;
            const codigosValidos = ["1","7","20","27","30","31","32","33","34","36","39","40","41","43","44","45","46","47","48","49","51","52","53","54","55","56","57","58","60","61","62","63","64","65","66","81","82","84","86","90","91","92","93","94","95","98","211","212","213","216","218","220","221","222","223","224","225","226","227","228","229","230","231","232","233","234","235","236","237","238","239","240","241","242","243","244","245","246","248","249","250","251","252","253","254","255","256","257","258","260","261","262","263","264","265","266","267","268","269","290","291","297","298","299","350","351","352","353","354","355","356","357","358","359","370","371","372","373","374","375","376","377","378","379","380","381","382","383","385","386","387","389","420","421","423","500","501","502","503","504","505","506","507","508","509","590","591","592","593","594","595","596","597","598","599","670","672","673","674","675","676","677","678","679","680","681","682","683","685","686","687","688","689","690","691","692","850","852","853","855","856","880","886","960","961","962","963","964","965","966","967","968","970","971","972","973","974","975","976","977","978","979","992","993","994","995","996","998"]; 
            return codigosValidos.some((codigo) => numero.startsWith(codigo));
          };
          return (text.match(/@(\d{5,20})/g) || []).map((m) => m.substring(1)).map((numero) => esNumeroValido(numero) ? `${numero}@s.whatsapp.net` : `${numero}@lid`, );
        } catch (error) {
          console.error("Error:", error);
          return [];
        }
      },
      enumerable: true,
    },
        getName: {
            /**
             * Get name from jid
             * @param {String} jid
             * @param {Boolean} withoutContact
             */
            value(jid = "", withoutContact = false) {
                try {
                    if (
                        !jid ||
                        typeof jid !== "string" ||
                        jid.includes("No SenderKeyRecord")
                    )
                        return "";
                    jid = conn.decodeJid(jid);
                    withoutContact = conn.withoutContact || withoutContact;
                    let v;
                    if (jid.endsWith("@g.us")) {
                        return new Promise(async (resolve) => {
                            try {
                                v = conn.chats[jid] || {};
                                if (!(v.name || v.subject))
                                    v = await conn?.groupMetadata(jid).catch(() => ({}));
                                resolve(
                                    v.name ||
                                    v.subject ||
                                    PhoneNumber(
                                        "+" + jid.replace("@s.whatsapp.net", ""),
                                    ).getNumber("international"),
                                );
                            } catch (e) {
                                resolve("");
                            }
                        });
                    } else {
                        // B4 (auditoría LID): el chat puede estar guardado bajo
                        // la otra forma (LID vs teléfono); probar también la
                        // forma resuelta por la caché antes de darlo por perdido.
                        const resolvedChatJid = conn.resolveUser?.(jid)?.jid || conn.resolveUser?.(jid)?.lid;
                        v =
                            jid === "0@s.whatsapp.net" ?
                            {
                                jid,
                                vname: "WhatsApp"
                            } :
                            areJidsSameUser(jid, conn.user.id) ?
                            conn.user :
                            conn.chats[jid] || (resolvedChatJid && conn.chats[resolvedChatJid]) || {};
                        return (
                            (withoutContact ? "" : v.name) ||
                            v.subject ||
                            v.vname ||
                            v.notify ||
                            v.verifiedName ||
                            PhoneNumber("+" + jid.replace("@s.whatsapp.net", "")).getNumber(
                                "international",
                            )
                        );
                    }
                } catch (error) {
                    return "";
                }
            },
        },
        loadMessage: {
            /**
             *
             * @param {String} messageID
             * @returns {import("baileys").proto.WebMessageInfo}
             */
            value(messageID) {
                return Object.entries(conn.chats)
                    .filter(([_, {
                        messages
                    }]) => typeof messages === "object")
                    .find(([_, {
                            messages
                        }]) =>
                        Object.entries(messages).find(
                            ([k, v]) => k === messageID || v.key?.id === messageID,
                        ),
                    )?.[1].messages?.[messageID];
            },
            enumerable: true,
        },
        sendGroupV4Invite: {
            /**
             * sendGroupV4Invite
             * @param {String} jid
             * @param {*} participant
             * @param {String} inviteCode
             * @param {Number} inviteExpiration
             * @param {String} groupName
             * @param {String} caption
             * @param {Buffer} jpegThumbnail
             * @param {*} options
             */
            async value(
                jid,
                participant,
                inviteCode,
                inviteExpiration,
                groupName = "unknown subject",
                caption = "Invitation to join my WhatsApp group",
                jpegThumbnail,
                options = {},
            ) {
                const msg = proto.Message.fromObject({
                    groupInviteMessage: proto.GroupInviteMessage.fromObject({
                        inviteCode,
                        inviteExpiration: parseInt(inviteExpiration) ||
                            +new Date(new Date() + 3 * 86400000),
                        groupJid: jid,
                        groupName: (groupName ? groupName : await conn.getName(jid)) || null,
                        jpegThumbnail: Buffer.isBuffer(jpegThumbnail) ?
                            jpegThumbnail :
                            null,
                        caption,
                    }),
                });
                const message = generateWAMessageFromContent(participant, msg, options);
                await conn.relayMessage(participant, message.message, {
                    messageId: message.key.id,
                    additionalAttributes: {
                        ...options
                    },
                });
                return message;
            },
            enumerable: true,
        },
        processMessageStubType: {
            /**
             * to process MessageStubType
             * @param {import("baileys").proto.WebMessageInfo} m
             */
            async value(m) {
                if (!m.messageStubType) return;
                const chat = conn.decodeJid(
                    m.key.remoteJid ||
                    m.message?.senderKeyDistributionMessage?.groupId ||
                    "",
                );
                if (!chat || chat === "status@broadcast") return;
                const emitGroupUpdate = (update) => {
                    conn.ev.emit("groups.update", [{
                        id: chat,
                        ...update
                    }]);
                };
                switch (m.messageStubType) {
                    case WAMessageStubType.REVOKE:
                    case WAMessageStubType.GROUP_CHANGE_INVITE_LINK:
                        emitGroupUpdate({
                            revoke: m.messageStubParameters[0]
                        });
                        break;
                    case WAMessageStubType.GROUP_CHANGE_ICON:
                        emitGroupUpdate({
                            icon: m.messageStubParameters[0]
                        });
                        break;
                    default: {
                        console.log({
                            messageStubType: m.messageStubType,
                            messageStubParameters: m.messageStubParameters,
                            type: WAMessageStubType[m.messageStubType],
                        });
                        break;
                    }
                }
                const isGroup = chat.endsWith("@g.us");
                if (!isGroup) return;
                let chats = conn.chats[chat];
                if (!chats) chats = conn.chats[chat] = {
                    id: chat
                };
                chats.isChats = true;
                const metadata = await conn.groupMetadata(chat).catch((_) => null);
                if (!metadata) return;
                chats.subject = metadata.subject;
                chats.metadata = metadata;
            },
        },
        insertAllGroup: {
            async value() {
                const groups =
                    (await conn.groupFetchAllParticipating().catch((_) => null)) || {};
                for (const group in groups)
                    conn.chats[group] = {
                        ...(conn.chats[group] || {}),
                        id: group,
                        subject: groups[group].subject,
                        isChats: true,
                        metadata: groups[group],
                    };
                return conn.chats;
            },
        },
        pushMessage: {
            /**
             * pushMessage
             * @param {import("baileys").proto.WebMessageInfo[]} m
             */
            async value(m) {
                if (!m) return;
                if (!Array.isArray(m)) m = [m];
                for (const message of m) {
                    try {
                        if (!message) continue;
                        if (
                            message.messageStubType &&
                            message.messageStubType != WAMessageStubType.CIPHERTEXT
                        )
                            conn.processMessageStubType(message).catch(console.error);
                        const _mtype = Object.keys(message.message || {});
                        const mtype =
                            (!["senderKeyDistributionMessage", "messageContextInfo"].includes(
                                    _mtype[0],
                                ) &&
                                _mtype[0]) ||
                            (_mtype.length >= 3 &&
                                _mtype[1] !== "messageContextInfo" &&
                                _mtype[1]) ||
                            _mtype[_mtype.length - 1];
                        const chat = conn.decodeJid(
                            message.key.remoteJid ||
                            message.message?.senderKeyDistributionMessage?.groupId ||
                            "",
                        );
                        if (message.message?.[mtype]?.contextInfo?.quotedMessage) {
                            /**
                             * @type {import("baileys").proto.IContextInfo}
                             */
                            const context = message.message[mtype].contextInfo;
                            let participant = conn.decodeJid(context.participant);
                            const remoteJid = conn.decodeJid(
                                context.remoteJid || participant,
                            );
                            /**
                             * @type {import("baileys").proto.IMessage}
                             *
                             */
                            const quoted = message.message[mtype].contextInfo.quotedMessage;
                            if (remoteJid && remoteJid !== "status@broadcast" && quoted) {
                                let qMtype = Object.keys(quoted)[0];
                                if (qMtype == "conversation") {
                                    quoted.extendedTextMessage = {
                                        text: quoted[qMtype]
                                    };
                                    delete quoted.conversation;
                                    qMtype = "extendedTextMessage";
                                }
                                if (!quoted[qMtype].contextInfo)
                                    quoted[qMtype].contextInfo = {};
                                quoted[qMtype].contextInfo.mentionedJid =
                                    context.mentionedJid ||
                                    quoted[qMtype].contextInfo.mentionedJid || [];
                                const isGroup = remoteJid.endsWith("g.us");
                                if (isGroup && !participant) participant = remoteJid;
                                const qM = {
                                    key: {
                                        remoteJid,
                                        fromMe: areJidsSameUser(conn.user.jid, remoteJid),
                                        id: context.stanzaId,
                                        participant,
                                    },
                                    message: JSON.parse(JSON.stringify(quoted)),
                                    ...(isGroup ? {
                                        participant
                                    } : {}),
                                };
                                let qChats = conn.chats[participant];
                                if (!qChats)
                                    qChats = conn.chats[participant] = {
                                        id: participant,
                                        isChats: !isGroup,
                                    };
                                if (!qChats.messages) qChats.messages = {};
                                if (!qChats.messages[context.stanzaId] && !qM.key.fromMe)
                                    qChats.messages[context.stanzaId] = qM;
                                let qChatsMessages;
                                if (
                                    (qChatsMessages = Object.entries(qChats.messages)).length > 40
                                )
                                    qChats.messages = Object.fromEntries(
                                        qChatsMessages.slice(30, qChatsMessages.length),
                                    ); // maybe avoid memory leak
                            }
                        }
                        if (!chat || chat === "status@broadcast") continue;
                        const isGroup = chat.endsWith("@g.us");
                        let chats = conn.chats[chat];
                        if (!chats) {
                            if (isGroup) await conn.insertAllGroup().catch(console.error);
                            chats = conn.chats[chat] = {
                                id: chat,
                                isChats: true,
                                ...(conn.chats[chat] || {}),
                            };
                        }
                        let metadata;
                        let sender;
                        if (isGroup) {
                            if (!chats.subject || !chats.metadata) {
                                metadata =
                                    (await conn.groupMetadata(chat).catch((_) => ({}))) || {};
                                if (!chats.subject) chats.subject = metadata.subject || "";
                                if (!chats.metadata) chats.metadata = metadata;
                            }
                            sender = conn.decodeJid(
                                (message.key?.fromMe && conn.user.id) ||
                                message.participant ||
                                message.key?.participant ||
                                chat ||
                                "",
                            );
                            if (sender !== chat) {
                                let chats = conn.chats[sender];
                                if (!chats) chats = conn.chats[sender] = {
                                    id: sender
                                };
                                if (!chats.name)
                                    chats.name = message.pushName || chats.name || "";
                            }
                        } else if (!chats.name)
                            chats.name = message.pushName || chats.name || "";
                        if (
                            ["senderKeyDistributionMessage", "messageContextInfo"].includes(
                                mtype,
                            )
                        )
                            continue;
                        chats.isChats = true;
                        if (!chats.messages) chats.messages = {};
                        const fromMe =
                            message.key.fromMe ||
                            areJidsSameUser(sender || chat, conn.user.id);
                        if (
                            !["protocolMessage"].includes(mtype) &&
                            !fromMe &&
                            message.messageStubType != WAMessageStubType.CIPHERTEXT &&
                            message.message
                        ) {
                            delete message.message.messageContextInfo;
                            delete message.message.senderKeyDistributionMessage;
                            chats.messages[message.key.id] = JSON.parse(
                                JSON.stringify(message, null, 2),
                            );
                            let chatsMessages;
                            if ((chatsMessages = Object.entries(chats.messages)).length > 40)
                                chats.messages = Object.fromEntries(
                                    chatsMessages.slice(30, chatsMessages.length),
                                );
                        }
                    } catch (e) {
                        console.error(e);
                    }
                }
            },
        },
        serializeM: {
            /**
             * Serialize Message, so it easier to manipulate
             * @param {import("baileys").proto.WebMessageInfo} m
             */
            value(m) {
                return smsg(conn, m);
            },
        },
        ...(typeof conn.chatRead !== "function" ?
            {
                chatRead: {
                    /**
                     * Read message
                     * @param {String} jid
                     * @param {String|undefined|null} participant
                     * @param {String} messageID
                     */
                    value(jid, participant = conn.user.jid, messageID) {
                        return conn.sendReadReceipt(jid, participant, [messageID]);
                    },
                    enumerable: true,
                },
            } :
            {}),
        ...(typeof conn.setStatus !== "function" ?
            {
                setStatus: {
                    /**
                     * setStatus bot
                     * @param {String} status
                     */
                    value(status) {
                        return conn.query({
                            tag: "iq",
                            attrs: {
                                to: S_WHATSAPP_NET,
                                type: "set",
                                xmlns: "status",
                            },
                            content: [{
                                tag: "status",
                                attrs: {},
                                content: Buffer.from(status, "utf-8"),
                            }, ],
                        });
                    },
                    enumerable: true,
                },
            } :
            {}),
    });
    if (sock.user?.id) sock.user.jid = sock.decodeJid(sock.user.id);
    store.bind(sock);
    return sock;
}
/**
 * Serialize Message
 * @param {ReturnType<typeof makeWASocket>} conn
 * @param {import("baileys").proto.WebMessageInfo} m
 * @param {Boolean} hasParent
 */
export function smsg(conn, m, hasParent) {
    if (!m) return m;
    const M = proto.WebMessageInfo;
    try {
        m = M.fromObject(m);
        m.conn = conn;
        // LID (Baileys 7): desde WhatsApp Web/Escritorio el remoteJid del
        // chat privado llega como LID (...@lid) y desde el celular como PN
        // (...@s.whatsapp.net). Se normaliza al PN (cuando el mapeo LID lo
        // conoce) para que la clave, el chat y las respuestas citadas usen
        // siempre el mismo JID. Si no, la respuesta citada lleva un
        // remoteJid (LID) distinto al destino (PN) y Baileys pone
        // contextInfo.remoteJid = LID, con lo que el mensaje no llega (o
        // no se ve en la web). El LID original queda en remoteJidAlt.
        // Los grupos (@g.us) y status@broadcast no se tocan.
        try {
            const rawRemote = m.key?.remoteJid;
            if (rawRemote && typeof rawRemote === 'string' && rawRemote.endsWith('@lid')) {
                const resolved = conn?.resolveUser?.(rawRemote)?.jid;
                if (resolved && resolved !== rawRemote) {
                    if (!m.key.remoteJidAlt) m.key.remoteJidAlt = rawRemote;
                    m.key.remoteJid = resolved;
                }
            }
        } catch {}
        // WhatsApp Web/Escritorio antepone a veces un carácter invisible
        // (\u200e, \u200f, \uFEFF, \u200B...) al texto del mensaje. El
        // prefijo ^[#!/.] no coincide en el índice 0 y el comando no se
        // reconoce: el bot lo recibe y lo imprime (la consola quita \u200e
        // al mostrarlo, por eso se veía normal) pero no responde, como si
        // no lo hubiera recibido. Se quitan los caracteres invisibles del
        // inicio del texto; el resto del mensaje no se toca.
        try {
            const rawText = m.text;
            if (typeof rawText === 'string' && rawText) {
                const cleaned = rawText.replace(/^[\u200B-\u200F\uFEFF\u2060]+/, '');
                if (cleaned !== rawText) m.text = cleaned;
            }
        } catch {}
        let protocolMessageKey;
        if (m.message) {
            if (m.mtype == "protocolMessage" && m.msg?.key) {
                protocolMessageKey = m.msg.key;
                if (protocolMessageKey.remoteJid === "status@broadcast") {
                    protocolMessageKey.remoteJid = m.chat || "";
                }
                if (
                    !protocolMessageKey.participant ||
                    protocolMessageKey.participant === "status_me"
                ) {
                    protocolMessageKey.participant =
                        typeof m.sender === "string" ? m.sender : "";
                }
                const decodedParticipant =
                    conn?.decodeJid?.(protocolMessageKey.participant) || "";
                // M18 (auditoría LID): decodeJid quita el `:N` pero conserva
                // el dominio, así que un participante LID nunca era `===` al
                // `user.id` en forma teléfono; comparar por usuario.
                protocolMessageKey.fromMe =
                    Boolean(decodedParticipant) &&
                    areJidsSameUser(decodedParticipant, conn?.user?.id || "");
                if (
                    !protocolMessageKey.fromMe &&
                    protocolMessageKey.remoteJid &&
                    areJidsSameUser(protocolMessageKey.remoteJid, conn?.user?.id || "")
                ) {
                    protocolMessageKey.remoteJid =
                        typeof m.sender === "string" ? m.sender : "";
                }
            }
            if (m.quoted && !m.quoted.mediaMessage) {
                delete m.quoted.download;
            }
        }
        if (!m.mediaMessage) {
            delete m.download;
        }
        if (protocolMessageKey && m.mtype == "protocolMessage") {
            try {
                conn.ev.emit("message.delete", protocolMessageKey);
            } catch (e) {
                console.error("Error al emitir message.delete:", e);
            }
        }
        return m;
    } catch (e) {
        console.error("Error en smsg:", e);
        return m;
    }
}

// https://github.com/Nurutomo/wabot-aq/issues/490
// Fix 2025 - @BrunoSobrino - LID Resolved
export function serialize() {
    const MediaType = ["imageMessage", "videoMessage", "audioMessage", "stickerMessage", "documentMessage"];
    const safeEndsWith = (str, suffix) =>
        typeof str === "string" && str.endsWith(suffix);
    const safeDecodeJid = (jid, conn) => {
        try {
            if (!jid || typeof jid !== "string") return "";
            return conn?.decodeJid?.(jid) || jid;
        } catch (e) {
            console.error("Error en safeDecodeJid:", e);
            return "";
        }
    };
    const safeSplit = (str, separator) =>
        typeof str === "string" ? str.split(separator) : [];
    
    return Object.defineProperties(proto.WebMessageInfo.prototype, {
        conn: {
            value: undefined,
            enumerable: false,
            writable: true,
        },
        id: {
            get() {
                try {
                    return this.key?.id || "";
                } catch (e) {
                    console.error("Error en id getter:", e);
                    return "";
                }
            },
            enumerable: true,
        },
        isBaileys: {
            get() {
                try {
                    const userId = this.conn?.user?.id || "";
                    const sender = this.sender || "";
                    const messageId = this.id || "";
                    const isFromBot = this?.fromMe || areJidsSameUser(userId, sender);
                    const baileysStarts = ['NJX-', 'Lyru-', 'META-', 'EvoGlobalBot-', 'FizzxyTheGreat-', 'BAE5', '3EB0', 'B24E', '8SCO', 'SUKI', 'MYSTIC-'];
                    const hasKnownPrefix = baileysStarts.some(prefix => messageId.startsWith(prefix));
		            const isSukiPattern = /^SUKI[A-F0-9]+$/.test(messageId);
					const isMysticPattern = /^MYSTIC[A-F0-9]+$/.test(messageId);
                    // WhatsApp Web/Escritorio genera IDs que empiezan con
                    // 3EB0 para mensajes DEL USUARIO, así que el prefijo
                    // solo no basta: un mensaje solo es de Baileys si
                    // además lo envió el propio bot (fromMe o mismo JID).
                    // Sin esto, el handler ignoraba TODOS los comandos
                    // enviados desde Web.
                    return (isMysticPattern || isSukiPattern || hasKnownPrefix) && isFromBot;
                } catch (e) {
                    console.error("Error en isBaileys getter:", e);
                    return false;
                }
            },
            enumerable: true,
        },
        chat: {
            get() {
                try {
                    const senderKeyDistributionMessage =
                        this.message?.senderKeyDistributionMessage?.groupId;
                    const rawJid =
                        this.key?.remoteJid ||
                        (senderKeyDistributionMessage &&
                            senderKeyDistributionMessage !== "status@broadcast") ||
                        "";
                    const decoded = safeDecodeJid(rawJid, this.conn);
                    // LID (Baileys 7): desde WhatsApp Web/Escritorio el chat
                    // privado llega como LID (...@lid) y desde el celular como
                    // PN (...@s.whatsapp.net). El remitente ya se resuelve a
                    // su número real, pero el chat quedaba como LID: el bot
                    // respondía al LID y el mensaje no llegaba (o no se veía
                    // en la web). Se resuelve al número real cuando el mapeo
                    // LID lo conoce, igual que el getter `sender`; si no hay
                    // mapeo, se queda el LID (comportamiento actual). Los
                    // grupos (@g.us) y status@broadcast no se tocan.
                    if (decoded && decoded.endsWith('@lid')) {
                        const resolved = this.conn?.resolveUser?.(decoded)?.jid;
                        if (resolved) return resolved;
                    }
                    return decoded;
                } catch (e) {
                    console.error("Error en chat getter:", e);
                    return "";
                }
            },
            enumerable: true,
        },
        isGroup: {
            get() {
                try {
                    return safeEndsWith(this.chat, "@g.us");
                } catch (e) {
                    console.error("Error en isGroup getter:", e);
                    return false;
                }
            },
            enumerable: true,
        },
        sender: {
            get() {
                // Baileys 7 / LID: en grupos el remitente puede venir como LID
                // (...@lid). Se prefiere el número real de la clave del mensaje
                // (participantAlt en grupos, remoteJidAlt en privado) y, si el
                // mapeo LID lo conoce, se resuelve a su JID real, para que la
                // base de datos y los plugins vean siempre el mismo remitente.
                const raw = this.key?.fromMe && this.conn?.user.id || this.key?.participantAlt || this.key?.remoteJidAlt || this.participant || this.key.participant || this.chat || '';
                const decoded = this.conn?.decodeJid(raw);
                if (decoded && decoded.endsWith('@lid')) {
                    const resolved = this.conn?.resolveUser?.(decoded)?.jid;
                    if (resolved) return resolved;
                }
                return decoded;
            },
            enumerable: true,
        },
        fromMe: {
            get() {
                try {
                    const userId = this.conn?.user?.jid || "";
                    const sender = this.sender || "";
                    return this.key?.fromMe || areJidsSameUser(userId, sender) || false;
                } catch (e) {
                    console.error("Error en fromMe getter:", e);
                    return false;
                }
            },
            enumerable: true,
        },
        mtype: {
            get() {
                try {
                    if (!this.message) return "";
                    const type = Object.keys(this.message);

                    if (
                        !["senderKeyDistributionMessage", "messageContextInfo"].includes(
                            type[0],
                        )
                    ) {
                        return type[0];
                    }

                    if (type.length >= 3 && type[1] !== "messageContextInfo") {
                        return type[1];
                    }

                    return type[type.length - 1];
                } catch (e) {
                    console.error("Error en mtype getter:", e);
                    return "";
                }
            },
            enumerable: true,
        },
        msg: {
            get() {
                try {
                    if (!this.message) return null;
                    return this.message[this.mtype] || null;
                } catch (e) {
                    console.error("Error en msg getter:", e);
                    return null;
                }
            },
            enumerable: true,
        },
        mediaMessage: {
            get() {
                try {
                    if (!this.message) return null;

                    const Message =
                        (this.msg?.url || this.msg?.directPath ?
                            {
                                ...this.message
                            } :
                            extractMessageContent(this.message)) || null;
                    if (!Message) return null;

                    const mtype = Object.keys(Message)[0];
                    return MediaType.includes(mtype) ? Message : null;
                } catch (e) {
                    console.error("Error en mediaMessage getter:", e);
                    return null;
                }
            },
            enumerable: true,
        },
        mediaType: {
            get() {
                try {
                    const message = this.mediaMessage;
                    if (!message) return null;
                    return Object.keys(message)[0];
                } catch (e) {
                    console.error("Error en mediaType getter:", e);
                    return null;
                }
            },
            enumerable: true,
        },
        _text: {
            value: null,
            writable: true,
            enumerable: true,
        },
        text: {
            get() {
                try {
                    const msg = this.msg;
                    const text =
                        (typeof msg === "string" ? msg : msg?.text) ||
                        msg?.caption ||
                        msg?.contentText ||
                        "";
                    return typeof this._text === "string" ?
                        this._text :
                        "" ||
                        (typeof text === "string" ?
                            text :
                            text?.selectedDisplayText ||
                            text?.hydratedTemplate?.hydratedContentText ||
                            text) ||
                        "";
                } catch (e) {
                    console.error("Error en text getter:", e);
                    return "";
                }
            },
            set(str) {
                this._text = str;
            },
            enumerable: true,
        },
        mentionedJid: {
            get() {
                try {
                    const mentioned = this.conn.parseMention(this.text).length > 0 ? this.conn.parseMention(this.text) : this.msg?.contextInfo?.mentionedJid || [];
                    const groupChatId = this.chat?.endsWith("@g.us") ? this.chat : null;

                    const processJid = (user) => {
                        try {
                            if (user && typeof user === "object") {
                                user = user.lid || user.jid || user.id || "";
                            }
                            if (typeof user === "string" && user.includes("@lid") && groupChatId) {
                                const resolved = String.prototype.resolveLidToRealJid.call(
                                    user,
                                    groupChatId,
                                    this.conn
                                );
                                return resolved.then(res => typeof res === "string" ? res : user);
                            }
                            return Promise.resolve(user);
                        } catch (e) {
                            console.error("Error processing JID:", user, e);
                            return Promise.resolve(user);
                        }
                    };

                    const processed = mentioned.map(processJid);

                    return Promise.all(processed)
                        .then(jids => jids.filter(jid => jid && typeof jid === "string"))
                        .catch(e => {
                            console.error("Error en mentionedJid getter:", e);
                            return [];
                        });
                } catch (e) {
                    console.error("Error en mentionedJid getter:", e);
                    return Promise.resolve([]);
                }
            },
            enumerable: true,
        },
        name: {
            get() {
                try {
                    if (!nullish(this.pushName) && this.pushName) return this.pushName;
                    const sender = this.sender;
                    return sender ? this.conn?.getName?.(sender) : "";
                } catch (e) {
                    console.error("Error en name getter:", e);
                    return "";
                }
            },
            enumerable: true,
        },
        download: {
            value(saveToFile = false) {
                try {
                    const mtype = this.mediaType;
                    return this.conn?.downloadM?.(
                        this.mediaMessage?.[mtype],
                        mtype?.replace(/message/i, ""),
                        saveToFile,
                    );
                } catch (e) {
                    console.error("Error en download:", e);
                    return Promise.reject(e);
                }
            },
            enumerable: true,
            configurable: true,
        },
        reply: {
            value(text, chatId, options) {
                try {
                    return this.conn?.reply?.(
                        chatId ? chatId : this.chat,
                        text,
                        this,
                        options,
                    );
                } catch (e) {
                    console.error("Error en reply:", e);
                    return Promise.reject(e);
                }
            },
            enumerable: true,
        },
        copy: {
            value() {
                try {
                    const M = proto.WebMessageInfo;
                    return smsg(this.conn, M.fromObject(M.toObject(this)));
                } catch (e) {
                    console.error("Error en copy:", e);
                    return null;
                }
            },
            enumerable: true,
        },
        forward: {
            value(jid, force = false, options = {}) {
                try {
                    return this.conn?.sendMessage?.(
                        jid, {
                            forward: this,
                            force,
                            ...options,
                        }, {
                            ...options
                        },
                    );
                } catch (e) {
                    console.error("Error en forward:", e);
                    return Promise.reject(e);
                }
            },
            enumerable: true,
        },
        copyNForward: {
            value(jid, forceForward = false, options = {}) {
                try {
                    return this.conn?.copyNForward?.(jid, this, forceForward, options);
                } catch (e) {
                    console.error("Error en copyNForward:", e);
                    return Promise.reject(e);
                }
            },
            enumerable: true,
        },
        cMod: {
            value(jid, text = "", sender = this.sender, options = {}) {
                try {
                    return this.conn?.cMod?.(jid, this, text, sender, options);
                } catch (e) {
                    console.error("Error en cMod:", e);
                    return Promise.reject(e);
                }
            },
            enumerable: true,
        },
        getQuotedObj: {
            value() {
                try {
                    if (!this.quoted?.id) return null;
                    const q = proto.WebMessageInfo.fromObject(
                        this.conn?.loadMessage?.(this.quoted.id) || this.quoted.vM || {},
                    );
                    return smsg(this.conn, q);
                } catch (e) {
                    console.error("Error en getQuotedObj:", e);
                    return null;
                }
            },
            enumerable: true,
        },
        getQuotedMessage: {
            get() {
                return this.getQuotedObj;
            },
            enumerable: true,
        },
        delete: {
            value() {
                try {
                    return this.conn?.sendMessage?.(this.chat, {
                        delete: this.key
                    });
                } catch (e) {
                    console.error("Error en delete:", e);
                    return Promise.reject(e);
                }
            },
            enumerable: true,
        },
        quoted: {
            get() {
                try {
                    const self = this;
                    const msg = self.msg;
                    const contextInfo = msg?.contextInfo;
                    const quoted = contextInfo?.quotedMessage;

                    if (!msg || !contextInfo || !quoted) return null;

                    const type = Object.keys(quoted)[0];
                    const q = quoted[type];
                    const text = typeof q === "string" ? q : q?.text || "";

                    return Object.defineProperties(
                        JSON.parse(
                            JSON.stringify(typeof q === "string" ? {
                                text: q
                            } : q || {}),
                        ), {
                            mtype: {
                                get() {
                                    return type;
                                },
                                enumerable: true,
                            },
                            mediaMessage: {
                                get() {
                                    const Message =
                                        (q?.url || q?.directPath ?
                                            {
                                                ...quoted
                                            } :
                                            extractMessageContent(quoted)) || null;
                                    if (!Message) return null;
                                    const mtype = Object.keys(Message)[0];
                                    return MediaType.includes(mtype) ? Message : null;
                                },
                                enumerable: true,
                            },
                            mediaType: {
                                get() {
                                    const message = this.mediaMessage;
                                    if (!message) return null;
                                    return Object.keys(message)[0];
                                },
                                enumerable: true,
                            },
                            id: {
                                get() {
                                    return contextInfo.stanzaId || "";
                                },
                                enumerable: true,
                            },
                            chat: {
                                get() {
                                    return contextInfo.remoteJid || self.chat || "";
                                },
                                enumerable: true,
                            },
                            isBaileys: {
                                get() {
                                    const userId = self.conn?.user?.id || "";
                                    const sender = this.sender || "";
                                    const messageId = this.id || "";
                                    const isFromBot = this?.fromMe || areJidsSameUser(userId, sender);
                                    const baileysStarts = ['NJX-', 'Lyru-', 'META-', 'EvoGlobalBot-', 'FizzxyTheGreat-', 'BAE5', '3EB0', 'B24E', '8SCO', 'SUKI', 'MYSTIC-'];
                                    const hasKnownPrefix = baileysStarts.some(prefix => messageId.startsWith(prefix));
				                    const isSukiPattern = /^SUKI[A-F0-9]+$/.test(messageId);
									const isMysticPattern = /^MYSTIC[A-F0-9]+$/.test(messageId);
                                    // Igual que en el mensaje principal: el
                                    // prefijo 3EB0 también lo genera WhatsApp
                                    // Web para mensajes del usuario, así que
                                    // solo cuenta si además lo envió el bot.
                                    return (isMysticPattern || isSukiPattern || hasKnownPrefix) && isFromBot;
                                },
                                enumerable: true,
                            },
                            sender: {
                                get() {
                                    try {
                                        const rawParticipant = contextInfo.participant;
                                        if (!rawParticipant) {
                                            const isFromMe =
                                                this.key?.fromMe ||
                                                areJidsSameUser(this.chat, self.conn?.user?.id || "");
                                            return isFromMe ?
                                                safeDecodeJid(self.conn?.user?.id, self.conn) :
                                                this.chat;
                                        }
                                        const parsedJid = safeDecodeJid(rawParticipant, self.conn);
                                        // A10 (auditoría LID): este getter DEBE
                                        // devolver un string, nunca una Promise.
                                        // La resolución async (resolveLidToRealJid)
                                        // se deja solo para `mentionedJid`, que sí
                                        // devuelve Promise. Aquí se resuelve de
                                        // forma síncrona con la caché de
                                        // `conn.resolveUser` (igual que el getter
                                        // `sender` del mensaje principal); si la
                                        // caché no conoce el mapeo, se devuelve el
                                        // LID decodificado tal cual. Los llamadores
                                        // hacen `await m.quoted.sender` y `await`
                                        // de un string sigue devolviendo el string.
                                        if (parsedJid && parsedJid.includes("@lid")) {
                                            const resolved = self.conn?.resolveUser?.(parsedJid)?.jid;
                                            if (resolved) return resolved;
                                        }

                                        return parsedJid;
                                    } catch (e) {
                                        console.error("Error en quoted sender getter:", e);
                                        return "";
                                    }
                                },
                                enumerable: true,
                            },
                            fromMe: {
                                get() {
                                    const sender = this.sender || "";
                                    const userJid = self.conn?.user?.jid || "";
                                    return areJidsSameUser(sender, userJid);
                                },
                                enumerable: true,
                            },
                            text: {
                                get() {
                                    return (
                                        text ||
                                        this.caption ||
                                        this.contentText ||
                                        this.selectedDisplayText ||
                                        ""
                                    );
                                },
                                enumerable: true,
                            },
                            mentionedJid: {
                                get() {
                                    const mentioned =
                                        q?.contextInfo?.mentionedJid ||
                                        self.getQuotedObj()?.mentionedJid || [];
                                    const groupChatId = this.chat?.endsWith("@g.us") ? this.chat : null;

                                    const processJid = (user) => {
                                        try {
                                            if (user && typeof user === "object") {
                                                user = user.lid || user.jid || user.id || "";
                                            }
                                            if (typeof user === "string" && user.includes("@lid") && groupChatId) {
                                                const resolved = String.prototype.resolveLidToRealJid.call(
                                                    user,
                                                    groupChatId,
                                                    self.conn
                                                );
                                                return resolved.then(res => typeof res === "string" ? res : user);
                                            }
                                            return Promise.resolve(user);
                                        } catch (e) {
                                            console.error("Error processing JID:", user, e);
                                            return Promise.resolve(user);
                                        }
                                    };
                                    const processed = mentioned.map(processJid);
                                    return Promise.all(processed)
                                        .then(jids => jids.filter(jid => jid && typeof jid === "string"))
                                        .catch(e => {
                                            console.error("Error in mentionedJid processing:", e);
                                            return mentioned.filter(jid => jid && typeof jid === "string");
                                        });
                                },
                                enumerable: true,
                            },
                            name: {
                                get() {
                                    const sender = this.sender;
                                    return sender ? self.conn?.getName?.(sender) : null;
                                },
                                enumerable: true,
                            },
                            vM: {
                                get() {
                                    return proto.WebMessageInfo.fromObject({
                                        key: {
                                            fromMe: this.fromMe,
                                            remoteJid: this.chat,
                                            id: this.id,
                                        },
                                        message: quoted,
                                        ...(self.isGroup ? {
                                            participant: this.sender
                                        } : {}),
                                    });
                                },
                                enumerable: true,
                            },
                            fakeObj: {
                                get() {
                                    return this.vM;
                                },
                                enumerable: true,
                            },
                            download: {
                                value(saveToFile = false) {
                                    const mtype = this.mediaType;
                                    return self.conn?.downloadM?.(
                                        this.mediaMessage?.[mtype],
                                        mtype?.replace(/message/i, ""),
                                        saveToFile,
                                    );
                                },
                                enumerable: true,
                                configurable: true,
                            },
                            reply: {
                                value(text, chatId, options) {
                                    return self.conn?.reply?.(
                                        chatId ? chatId : this.chat,
                                        text,
                                        this.vM,
                                        options,
                                    );
                                },
                                enumerable: true,
                            },
                            copy: {
                                value() {
                                    const M = proto.WebMessageInfo;
                                    return smsg(self.conn, M.fromObject(M.toObject(this.vM)));
                                },
                                enumerable: true,
                            },
                            forward: {
                                value(jid, force = false, options) {
                                    return self.conn?.sendMessage?.(
                                        jid, {
                                            forward: this.vM,
                                            force,
                                            ...options,
                                        }, {
                                            ...options
                                        },
                                    );
                                },
                                enumerable: true,
                            },
                            copyNForward: {
                                value(jid, forceForward = false, options) {
                                    return self.conn?.copyNForward?.(
                                        jid,
                                        this.vM,
                                        forceForward,
                                        options,
                                    );
                                },
                                enumerable: true,
                            },
                            cMod: {
                                value(jid, text = "", sender = this.sender, options = {}) {
                                    return self.conn?.cMod?.(jid, this.vM, text, sender, options);
                                },
                                enumerable: true,
                            },
                            delete: {
                                value() {
                                    return self.conn?.sendMessage?.(this.chat, {
                                        delete: this.vM.key,
                                    });
                                },
                                enumerable: true,
                            },
                        },
                    );
                } catch (e) {
                    console.error("Error en quoted getter:", e);
                    return null;
                }
            },
            enumerable: true,
        },
    });
}

    export function logic(check, inp, out) {
        if (inp.length !== out.length)
            throw new Error("Input and Output must have same length");
        for (const i in inp)
            if (util.isDeepStrictEqual(check, inp[i])) return out[i];
        return null;
    }

    export function protoType() {
        Buffer.prototype.toArrayBuffer = function toArrayBufferV2() {
            const ab = new ArrayBuffer(this.length);
            const view = new Uint8Array(ab);
            for (let i = 0; i < this.length; ++i) {
                view[i] = this[i];
            }
            return ab;
        };
        /**
         * @return {ArrayBuffer}
         */
        Buffer.prototype.toArrayBufferV2 = function toArrayBuffer() {
            return this.buffer.slice(
                this.byteOffset,
                this.byteOffset + this.byteLength,
            );
        };
        /**
         * @return {Buffer}
         */
        ArrayBuffer.prototype.toBuffer = function toBuffer() {
            return Buffer.from(new Uint8Array(this));
        };
        // Buffer.prototype.toUtilFormat = ArrayBuffer.prototype.toUtilFormat = Object.prototype.toUtilFormat = Array.prototype.toUtilFormat = function toUtilFormat() {
        Uint8Array.prototype.getFileType =
            ArrayBuffer.prototype.getFileType =
            Buffer.prototype.getFileType =
            async function getFileType() {
                return await fileTypeFromBuffer(this);
            };
        /**
         * @returns {Boolean}
         */
        String.prototype.isNumber = Number.prototype.isNumber = isNumber;
        /**
         *
         * @return {String}
         */
        String.prototype.capitalize = function capitalize() {
            return this.charAt(0).toUpperCase() + this.slice(1, this.length);
        };
        /**
         * @return {String}
         */
        String.prototype.capitalizeV2 = function capitalizeV2() {
            const str = this.split(" ");
            return str.map((v) => v.capitalize()).join(" ");
        };

        // Resolver problema LIDs, Fu*k You Meta - Resolve id@lid
        String.prototype.resolveLidToRealJid = (function() {
            const lidCache = new Map();
            return async function(
                groupChatId,
                conn,
                maxRetries = 3,
                retryDelay = 2000,
            ) {
                const inputJid = this.toString();
                if (!inputJid.endsWith("@lid") || !groupChatId?.endsWith("@g.us")) {
                    return inputJid.includes("@") ? inputJid : `${inputJid}@s.whatsapp.net`;
                }
                if (lidCache.has(inputJid)) {
                    return lidCache.get(inputJid);
                }
                // M3 (auditoría LID): `split('@')[0]` conserva el `:N`, pero
                // `participant.lid` y el `lid` de `onWhatsApp()` vienen sin
                // sufijo; quitarlo en ambos lados antes de comparar.
                const lidToFind = inputJid.split("@")[0].split(":")[0];
                let attempts = 0;
                while (attempts < maxRetries) {
                    try {
                        const metadata = await conn?.groupMetadata(groupChatId);
                        if (!metadata?.participants)
                            throw new Error("No se obtuvieron participantes");
                        for (const participant of metadata.participants) {
                            try {
                                // Baileys 7: los participantes son { id, phoneNumber, lid, admin };
                                // NO existe `.jid`. Se usa phoneNumber (o id si ya es @s.whatsapp.net).
                                const participantJid = participant?.phoneNumber || (participant?.id?.endsWith('@s.whatsapp.net') ? participant.id : null);
                                const participantLid = (participant?.lid || participant?.id || '').split('@')[0].split(':')[0];
                                if (participantLid === lidToFind && participantJid) {
                                    lidCache.set(inputJid, participantJid);
                                    return participantJid;
                                }
                                if (!participantJid) continue;
                                const contactDetails = await conn?.onWhatsApp(participantJid);
                                if (!contactDetails?.[0]?.lid) continue;
                                const possibleLid = contactDetails[0].lid.split("@")[0].split(":")[0];
                                if (possibleLid === lidToFind) {
                                    lidCache.set(inputJid, participantJid);
                                    return participantJid;
                                }
                            } catch (e) {
                                continue;
                            }
                        }
                        lidCache.set(inputJid, inputJid);
                        return inputJid;
                    } catch (e) {
                        if (++attempts >= maxRetries) {
                            lidCache.set(inputJid, inputJid);
                            return inputJid;
                        }
                        await new Promise((resolve) => setTimeout(resolve, retryDelay));
                    }
                }
                return inputJid;
            };
        })();

        String.prototype.decodeJid = function decodeJid() {
            if (/:\d+@/gi.test(this)) {
                const decode = jidDecode(this) || {};
                return (
                    (decode.user && decode.server && decode.user + "@" + decode.server) ||
                    this
                ).trim();
            } else return this.trim();
        };
        /**
         * number must be milliseconds
         * @return {string}
         */
        Number.prototype.toTimeString = function toTimeString() {
            const seconds = Math.floor((this / 1000) % 60);
            const minutes = Math.floor((this / (60 * 1000)) % 60);
            const hours = Math.floor((this / (60 * 60 * 1000)) % 24);
            const days = Math.floor(this / (24 * 60 * 60 * 1000));
            return (
                (days ? `${days} day(s) ` : "") +
                (hours ? `${hours} hour(s) ` : "") +
                (minutes ? `${minutes} minute(s) ` : "") +
                (seconds ? `${seconds} second(s)` : "")
            ).trim();
        };
        Number.prototype.getRandom =
            String.prototype.getRandom =
            Array.prototype.getRandom =
            getRandom;
    }

    function isNumber() {
        const int = parseInt(this);
        return typeof int === "number" && !isNaN(int);
    }

    function getRandom() {
        if (Array.isArray(this) || this instanceof String)
            return this[Math.floor(Math.random() * this.length)];
        return Math.floor(Math.random() * this);
    }

    /**
     * @deprecated use the operator ?? instead
     * - (null || undefined) ?? 'idk'
     * @link https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/Nullish_coalescing_operator
     */
    function nullish(args) {
        return !(args !== null && args !== undefined);
    }


