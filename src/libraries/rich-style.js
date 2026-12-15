// Estilos de mensaje ricos (Fase 1): base de detección rica/texto.
//
// Matriz confirmada en vivo por Bruno (2026-12-13/14, WhatsApp normal):
//   - Android: tarjeta AIRich (reenvío de Meta AI, includesUnifiedResponse
//     en false) y tarjeta de enlace externalAdReply se ven bien.
//   - Web/escritorio, iOS y dispositivo no detectado: AIRich NO se
//     renderiza; todo sale como texto plano con el mismo contenido.
// Los botones NO entran aquí: en Web ya se ven (buttons-policy.js).
//
// Contenidos AIRich confirmados en WhatsApp normal (usar solo estos):
// título/subtítulo/texto, tabla, código, imagen por Buffer (subida a
// WhatsApp; URL externa no salió), reel, metadata, tip y mapa como lista.
// NO usar: video, fuente, producto, post, widget, addSuggest ni
// addFooterAction (salen "tipo no soportado") ni copiar desde la tabla
// (las celdas son texto plano).
//
// Cada comando declara su versión rica y su texto plano y llama a
// sendRichOrText(): si el dispositivo no soporta la tarjeta, si el
// Baileys instalado no trae AIRich o si el envío rico falla, cae al
// texto plano sin romper el comando.
import { buttonsEnabled, getSenderDevice, supportsButtons } from './device-detect.js';
import { buildReplyButtons, quotedContextInfo } from './buttons-policy.js';

// true solo si al remitente de `m` se le puede mandar tarjeta rica
// (AIRich / externalAdReply). Hoy solo Android; Web/iOS/desktop/unknown
// reciben texto plano (fallback seguro: se ve en todos lados).
export function supportsRich(m) {
  return getSenderDevice(m) === 'android';
}

// Manda la versión rica o el texto plano según el dispositivo.
//   rich: async (conn, m, mentions) => mensaje enviado | false/null si
//         no se pudo (p. ej. el Baileys instalado no trae la función).
//         Recibe las menciones para que la tarjeta las lleve también
//         (sendAIRichCard las mete en contextInfo.mentionedJid).
//   text: string o async () => string con el mismo contenido en plano.
//   quoted: citar `m` en el texto plano (la tarjeta decide su propia
//         cita: AIRich sí cita, externalAdReply no).
// Devuelve el mensaje enviado (rico o texto) o undefined.
export async function sendRichOrText(conn, m, { rich, text, quoted = true, mentions, fallback } = {}) {
  if (supportsRich(m) && typeof rich === 'function') {
    try {
      const sent = await rich(conn, m, mentions);
      if (sent) return sent;
    } catch {
      // La tarjeta falló (librería vieja, media rechazada...): texto plano.
    }
  }
  // Fallback propio (Fase 4): comandos cuya salida de siempre no es
  // texto plano (p. ej. imagen con caption en .profile/.daily/.cofre)
  // la conservan tal cual en Web/iOS en vez de degradarla a texto.
  if (typeof fallback === 'function') return fallback();
  const body = typeof text === 'function' ? await text() : text;
  if (!body) return undefined;
  return conn.sendMessage(m.chat, { text: body, ...(mentions?.length ? { mentions } : {}) }, quoted ? { quoted: m } : {});
}

// Etiqueta limpia para títulos/celdas AIRich a partir de los textos de
// idioma existentes (que traen formato WhatsApp y marcos decorativos):
// fuera asteriscos y bordes, sin inventar textos nuevos por idioma.
export function cleanRichLabel(value) {
  return String(value ?? '')
    .replace(/[*_~`]/g, '')
    .replace(/^[\s┌└╭╰╔╚─━┃║▢—◉<>]+/, '')
    .replace(/[\s┐┘╮╯╗╝─━┃║<>]+$/, '')
    .trim();
}

// Tarjeta AIRich con la forma segura confirmada en vivo: reenvío de
// Meta AI (forwarded + forwardWrapper + botJid DEFAULT_BOT_JID),
// includesUnifiedResponse:false (sin aviso de seguridad ni botón
// descargar) y cita al mensaje del comando.
//   build: (rich) => { rich.setTitle(...); rich.addTable(...); ... }
//   mentions: JIDs a mencionar estilo hidetag (opcional). Van en
//         contextInfo.mentionedJid de la tarjeta vía setContextInfo:
//         en Baileys2027 ese contextInfo se fusiona DESPUÉS del
//         reenvío Meta AI y de la cita, así que no pisa ninguno de
//         los dos. Las celdas de la tabla siguen siendo texto plano
//         (etiqueta legible); la mención real viaja oculta, como en
//         .hidetag. Sin mentions, la tarjeta sale como siempre.
// Devuelve el mensaje enviado, o false si el Baileys instalado no trae
// AIRich (sendRichOrText cae entonces al texto plano).
export async function sendAIRichCard(conn, m, build, { mentions } = {}) {
  let baileys = {};
  try {
    baileys = await import('baileys');
  } catch {
    return false;
  }
  if (typeof baileys.AIRich !== 'function') return false;
  const rich = new baileys.AIRich(conn);
  build(rich);
  const mentionedJid = [...new Set((Array.isArray(mentions) ? mentions : []).filter(Boolean))];
  if (mentionedJid.length && typeof rich.setContextInfo === 'function') {
    rich.setContextInfo({ mentionedJid });
  }
  return rich.send(m.chat, {
    includesUnifiedResponse: false,
    forwarded: true,
    forwardWrapper: true,
    botJid: baileys.AIRich.DEFAULT_BOT_JID || '867051314767696@bot',
    quoted: m
  });
}

// Miniatura jpeg reducida de global.imagen1 (Buffer del menú) para la
// tarjeta de enlace. Si sharp falla NO se manda el Buffer original
// (PNG grande como thumbnail puede hacer que el cliente normal descarte
// la tarjeta): mejor sin thumbnail, como en .probar enlace.
export async function menuThumbnail(size = 640) {
  const source = Buffer.isBuffer(global.imagen1) && global.imagen1.length ? global.imagen1 : null;
  if (!source) return null;
  try {
    const sharpMod = await import('sharp');
    const sharp = sharpMod.default || sharpMod;
    return await sharp(source).resize(size, size, { fit: 'inside' }).jpeg({ quality: 80 }).toBuffer();
  } catch {
    return null;
  }
}

// Tarjeta de enlace externalAdReply con la forma confirmada (fix #622,
// forma de Elaina): texto SIN URL, sin mediaUrl, sin quoted,
// showAdAttribution:false y solo sourceUrl. En Web/iOS (o si falla)
// manda `text` plano, que sí lleva la URL escrita.
//   text: versión en texto plano (con la URL) para el fallback.

export default { supportsRich, sendRichOrText, sendAIRichCard, menuThumbnail, sendSearchCarousel, sendCouponOrText, cleanRichLabel, parseIaAnswer, formatIaAnswerText, sendIaAnswer, sanitizeWhatsAppText };

// Carrusel de búsqueda citado (Fase 3), patrón .tiktoksearch confirmado
// en panel: interactiveMessage con carouselMessage, contextInfo de cita
// forzado también en privado (el carrusel no cabe como quick clásico de
// privado; es la excepción a la política grupo CTA/privado quick) y
// botones quick_reply con ID usedPrefix+comando. En Web/escritorio los
// botones SÍ se ven, así que el carrusel también va en Web; solo iOS,
// dispositivo no detectado o botones desactivados caen a texto plano
// (supportsButtons), y ahí el comando manda su lista escrita.
//   cards: [{ title, body, footer?, imageUrl?, buttons }]
//   buttons: [[etiqueta, id], ...] de comando o botones nativos ya
//            armados ({name:'cta_url', buttonParamsJson}) que pasan tal cual.
// Devuelve true si el carrusel salió; false si no se puede mandar
// (iOS/unknown/sin botones, Baileys sin proto o sin tarjetas) para que
// el comando caiga a su texto plano. Si el relay falla, lanza y el
// comando decide el fallback.
export async function sendSearchCarousel(conn, m, { body = '', footer = '', cards = [] } = {}) {
  if (!supportsButtons(m)) return false;
  const selected = (Array.isArray(cards) ? cards : []).filter(Boolean).slice(0, 10);
  if (!selected.length) return false;
  let baileys = {};
  try {
    baileys = await import('baileys');
  } catch {
    return false;
  }
  const { proto, generateWAMessageFromContent, generateWAMessageContent } = baileys;
  if (!proto?.Message?.InteractiveMessage || typeof generateWAMessageFromContent !== 'function') return false;

  const built = [];
  for (const card of selected) {
    let imageMessage = null;
    if (card.imageUrl && typeof generateWAMessageContent === 'function') {
      const media = await generateWAMessageContent(
        { image: { url: card.imageUrl } },
        { upload: conn.waUploadToServer }
      ).catch(() => null);
      imageMessage = media?.imageMessage || null;
    }
    const nativeButtons = [];
    for (const btn of Array.isArray(card.buttons) ? card.buttons : []) {
      if (Array.isArray(btn)) nativeButtons.push(...buildReplyButtons([btn]));
      else if (btn?.name && btn?.buttonParamsJson) nativeButtons.push(btn);
    }
    built.push({
      body: proto.Message.InteractiveMessage.Body.fromObject({ text: String(card.body || card.title || '').slice(0, 500) }),
      footer: proto.Message.InteractiveMessage.Footer.fromObject({ text: String(card.footer || footer || '').trim() }),
      header: proto.Message.InteractiveMessage.Header.fromObject({
        title: String(card.title || '').slice(0, 60),
        hasMediaAttachment: !!imageMessage,
        ...(imageMessage ? { imageMessage } : {})
      }),
      nativeFlowMessage: proto.Message.InteractiveMessage.NativeFlowMessage.fromObject({
        buttons: nativeButtons
      })
    });
  }
  if (!built.length) return false;

  const msg = generateWAMessageFromContent(m.chat, {
    viewOnceMessage: {
      message: {
        messageContextInfo: {
          deviceListMetadata: {},
          deviceListMetadataVersion: 2
        },
        interactiveMessage: proto.Message.InteractiveMessage.fromObject({
          body: proto.Message.InteractiveMessage.Body.create({ text: body }),
          footer: proto.Message.InteractiveMessage.Footer.create({ text: String(footer || '').trim() }),
          header: proto.Message.InteractiveMessage.Header.create({ hasMediaAttachment: false }),
          carouselMessage: proto.Message.InteractiveMessage.CarouselMessage.fromObject({ cards: built }),
          ...(quotedContextInfo(m) ? { contextInfo: quotedContextInfo(m) } : {})
        })
      }
    }
  }, { quoted: m, userJid: conn.user.id });
  await conn.relayMessage(m.chat, msg.message, { messageId: msg.key.id });
  return true;
}

// Cupón limited_time_offer (Fase 4), patrón .probar cupon confirmado:
// interactivo crudo { interactive } con imagen de cabecera (Buffer del
// menú), lista single_select y limited_time_offer en messageParamsJson
// (texto de oferta, url, copy_code y expiration_time en segundos).
// Solo Android (supportsRich) y con botones activados: en Web/iOS, con
// botones off o si el Baileys instalado no trae el interactivo crudo,
// cae al fallback del comando (su salida de siempre) o a texto plano.
//   rows: [{ title, description, id }] de la lista single_select.
//   expirationTime: epoch en segundos en que expira la oferta (en
//     .daily/.cofre, cuando se puede volver a reclamar).
export async function sendCouponOrText(conn, m, { title = 'TheMystic-Bot', body = '', footer = '', offerText = '', copyCode = '', expirationTime, url = 'https://github.com/BrunoSobrino/TheMystic-Bot-MD', rows = [], text, fallback } = {}) {
  const rich = async () => {
    if (!buttonsEnabled()) return false;
    const image = Buffer.isBuffer(global.imagen1) && global.imagen1.length ? global.imagen1 : null;
    const buttons = rows.length ? [{
      name: 'single_select',
      buttonParamsJson: JSON.stringify({
        title: '⚔️ RPG',
        sections: [{
          title: String(offerText || title).slice(0, 60),
          rows: rows.map((r) => ({ title: String(r.title).slice(0, 60), description: String(r.description || r.id), id: r.id }))
        }]
      })
    }] : [];
    return conn.sendMessage(m.chat, {
      interactive: {
        header: { title: String(title).slice(0, 60), ...(image ? { image } : {}) },
        body: { text: body },
        footer,
        nativeFlow: {
          buttons,
          messageParamsJson: JSON.stringify({
            limited_time_offer: {
              text: String(offerText || title).slice(0, 40),
              url,
              copy_code: copyCode,
              expiration_time: expirationTime || Math.floor(Date.now() / 1000) + 86400
            }
          })
        }
      }
    }, { quoted: m });
  };
  return sendRichOrText(conn, m, { rich, text, fallback });
}


// Saneador de formato WhatsApp para textos de IA/anuncios/errores:
// **negrita** -> *negrita*, \\n literal -> salto real, títulos # ->
// *título*, enlaces [texto](url) -> texto (url), y saltos excesivos
// a máximo un renglón en blanco. NO toca el interior de bloques de
// código ``` ni las filas de tabla markdown (parseIaAnswer las
// convierte aparte). Pura, para stubs.
export function sanitizeWhatsAppText(value) {
  const source = String(value ?? '');
  if (!source) return source;
  const cleanChunk = (chunk) => String(chunk)
    .replace(/\\r\\n|\\n|\\r/g, '\n')
    .replace(/\*\*([^*\n]+)\*\*/g, '*$1*')
    .replace(/__(\S[^_\n]*?)__/g, '*$1*')
    .replace(/^#{1,6}\s+(.+)$/gm, '*$1*')
    .replace(/\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g, '$1 ($2)')
    .replace(/\n{3,}/g, '\n\n');
  // Fuera de bloques de código se sanea; dentro, tal cual. Las filas
  // de tabla (| ... |) solo pierden ** y \\n literal.
  return source.split(/(```[\s\S]*?(?:```|$))/g).map((part) => {
    if (part.startsWith('```')) return part;
    return part.split('\n').map((line) =>
      /^\s*\|.*\|\s*$/.test(line)
        ? line.replace(/\\n/g, ' ').replace(/\*\*/g, '')
        : cleanChunk(line)
    ).join('\n').replace(/\n{3,}/g, '\n\n');
  }).join('');
}

// Respuesta de IA (Fase 6): texto normal con personalidad por defecto;
// tarjeta AIRich SOLO si la respuesta trae bloque de código (```) o
// tabla markdown, que es donde la tarjeta aporta (código/tabla
// formateados). En Web/iOS/unknown siempre texto (supportsRich), con
// las tablas como lista bonita sin | (formatIaAnswerText), y si la
// tarjeta falla también. Sin código ni tabla
// no se manda AIRich: saldría como reenvío de Meta AI y rompería la
// personalidad del bot en respuestas normales.
// parseIaAnswer(text) -> { title, segments, hasRich } con segments en
// orden: {type:'text',text} | {type:'code',lang,code} |
// {type:'table',rows:[[celda,...],...]}. Pura, para stubs.
export function parseIaAnswer(text) {
  const source = String(text ?? '');
  const segments = [];
  let title = '';
  let hasRich = false;
  const pushText = (chunk) => {
    let body = String(chunk ?? '').trim();
    if (!body) return;
    if (!title) {
      const heading = body.match(/^#{1,3}\s+(.+)\n?/);
      if (heading) {
        title = heading[1].trim().slice(0, 80);
        body = body.slice(heading[0].length).trim();
        if (!body) return;
      }
    }
    segments.push({ type: 'text', text: body });
  };
  const tableRows = (lines) => {
    const cells = (line) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim().replace(/\*\*/g, ''));
    const rows = lines.map(cells);
    const width = Math.max(...rows.map((r) => r.length));
    return rows.map((r) => [...r, ...Array(width - r.length).fill('')]);
  };
  // Primero se separan los bloques de código; el texto entre bloques
  // se revisa en busca de tablas markdown (cabecera + separador ---).
  const parts = source.split(/```(\w*)\n?([\s\S]*?)(?:```|$)/g);
  // split con grupos: [texto, lang, código, texto, lang, código, ...]
  for (let i = 0; i < parts.length; i++) {
    if (i % 3 === 1) {
      const code = String(parts[i + 1] ?? '').replace(/\n$/, '');
      if (code.trim()) {
        // Fase 0 .ia2 (visto en vivo con Dola): a veces la tabla
        // markdown viene envuelta en un bloque de código. Si todo el
        // bloque es una tabla, se trata como tabla (tarjeta en
        // Android, lista en Web/iOS), no como código con |.
        const codeLines = code.split('\n').filter((l) => l.trim());
        const isTableBlock = codeLines.length > 2 &&
          /^\s*\|.*\|\s*$/.test(codeLines[0]) &&
          /^\s*\|?[\s:|-]+\|?\s*$/.test(codeLines[1]) && codeLines[1].includes('-') &&
          codeLines.slice(2).every((l) => /^\s*\|.*\|\s*$/.test(l));
        if (isTableBlock) {
          segments.push({ type: 'table', rows: tableRows([codeLines[0], ...codeLines.slice(2)]) });
        } else {
          segments.push({ type: 'code', lang: parts[i] || 'text', code });
        }
        hasRich = true;
      }
      i++;
      continue;
    }
    const lines = String(parts[i] ?? '').split('\n');
    let buffer = [];
    const flush = () => { pushText(buffer.join('\n')); buffer = []; };
    for (let j = 0; j < lines.length; j++) {
      const isRow = /^\s*\|.*\|\s*$/.test(lines[j]);
      const isSep = j + 1 < lines.length && /^\s*\|?[\s:|-]+\|?\s*$/.test(lines[j + 1]) && lines[j + 1].includes('-');
      if (isRow && isSep) {
        flush();
        const table = [lines[j]];
        j += 2; // cabecera + separador
        while (j < lines.length && /^\s*\|.*\|\s*$/.test(lines[j])) table.push(lines[j++]);
        j--;
        const rows = tableRows(table);
        if (rows.length > 1) {
          segments.push({ type: 'table', rows });
          hasRich = true;
        }
      } else {
        buffer.push(lines[j]);
      }
    }
    flush();
  }
  return { title, segments, hasRich };
}

// Versión texto de la respuesta (Fase 0 .ia2): en Web/iOS/unknown, si
// la tarjeta no cabe o si falla, la tabla markdown se convierte en
// lista de WhatsApp (• *Columna:* valor, un renglón por dato) en vez
// de mandar los | crudos. De paso normaliza **negritas** y títulos #
// a formato WhatsApp. Sin tabla ni markdown que corregir devuelve el
// texto tal cual. Pura, para stubs.
export function formatIaAnswerText(answer) {
  const text = sanitizeWhatsAppText(String(answer ?? '')).trim();
  if (!text) return text;
  const parsed = parseIaAnswer(text);
  const hasTable = parsed.segments.some((seg) => seg.type === 'table');
  if (!hasTable && !parsed.title && !text.includes('**')) return text;
  const whatsApp = (chunk) => String(chunk)
    .replace(/\*\*([^*]+)\*\*/g, '*$1*')
    .replace(/^#{1,3}\s+(.+)$/gm, '*$1*');
  const tableList = (rows) => {
    const [header, ...body] = rows;
    const blocks = body.map((row) => {
      const lines = row
        .map((cell, i) => {
          const value = whatsApp(cell).trim();
          const label = whatsApp(header[i] || '').replace(/\*/g, '').trim();
          if (!value) return '';
          return label ? `*${label}:* ${value}` : value;
        })
        .filter(Boolean);
      if (!lines.length) return '';
      return lines.map((line, i) => (i === 0 ? `• ${line}` : `  ${line}`)).join('\n');
    }).filter(Boolean);
    return blocks.join('\n\n');
  };
  const parts = [];
  if (parsed.title) parts.push(`*${whatsApp(parsed.title).replace(/\*/g, '')}*`);
  for (const seg of parsed.segments) {
    if (seg.type === 'text') parts.push(whatsApp(seg.text));
    else if (seg.type === 'code') parts.push('```' + seg.lang + '\n' + seg.code + '\n```');
    else if (seg.type === 'table') parts.push(tableList(seg.rows));
  }
  return parts.filter(Boolean).join('\n\n');
}

// Manda la respuesta de la IA: AIRich (solo Android) si trae código o
// tabla y cabe sin recortar contenido; si no, el texto citado con las
// tablas como lista bonita sin | (formatIaAnswerText).
// Devuelve 'rich' | 'text' para stubs/diagnóstico.
export async function sendIaAnswer(conn, m, answer, { title = '🤖 The Mystic - Bot' } = {}) {
  const text = String(answer ?? '').trim();
  const parsed = parseIaAnswer(text);
  const tooBig = text.length > 30000 || parsed.segments.some((seg) =>
    (seg.type === 'code' && seg.code.length > 20000) ||
    (seg.type === 'table' && (seg.rows.length > 60 || seg.rows[0].length > 8)));
  if (parsed.hasRich && !tooBig && supportsRich(m)) {
    let richSent = false;
    await sendRichOrText(conn, m, {
      rich: async (c, msg) => {
        const sent = await sendAIRichCard(c, msg, (rich) => {
          rich.setTitle(parsed.title || title);
          for (const seg of parsed.segments) {
            if (seg.type === 'text') rich.addText(sanitizeWhatsAppText(seg.text));
            else if (seg.type === 'code') rich.addCode(seg.lang, seg.code);
            else if (seg.type === 'table') rich.addTable(seg.rows);
          }
        });
        richSent = !!sent;
        return sent;
      },
      text: formatIaAnswerText(text)
    });
    return richSent ? 'rich' : 'text';
  }
  await conn.sendMessage(m.chat, { text: formatIaAnswerText(text) }, { quoted: m });
  return 'text';
}
