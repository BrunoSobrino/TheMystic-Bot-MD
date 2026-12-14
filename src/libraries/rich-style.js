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
import { getSenderDevice } from './device-detect.js';

// true solo si al remitente de `m` se le puede mandar tarjeta rica
// (AIRich / externalAdReply). Hoy solo Android; Web/iOS/desktop/unknown
// reciben texto plano (fallback seguro: se ve en todos lados).
export function supportsRich(m) {
  return getSenderDevice(m) === 'android';
}

// Manda la versión rica o el texto plano según el dispositivo.
//   rich: async (conn, m) => mensaje enviado | false/null si no se pudo
//         (p. ej. el Baileys instalado no trae la función).
//   text: string o async () => string con el mismo contenido en plano.
//   quoted: citar `m` en el texto plano (la tarjeta decide su propia
//         cita: AIRich sí cita, externalAdReply no).
// Devuelve el mensaje enviado (rico o texto) o undefined.
export async function sendRichOrText(conn, m, { rich, text, quoted = true } = {}) {
  if (supportsRich(m) && typeof rich === 'function') {
    try {
      const sent = await rich(conn, m);
      if (sent) return sent;
    } catch {
      // La tarjeta falló (librería vieja, media rechazada...): texto plano.
    }
  }
  const body = typeof text === 'function' ? await text() : text;
  if (!body) return undefined;
  return conn.sendMessage(m.chat, { text: body }, quoted ? { quoted: m } : {});
}

// Tarjeta AIRich con la forma segura confirmada en vivo: reenvío de
// Meta AI (forwarded + forwardWrapper + botJid DEFAULT_BOT_JID),
// includesUnifiedResponse:false (sin aviso de seguridad ni botón
// descargar) y cita al mensaje del comando.
//   build: (rich) => { rich.setTitle(...); rich.addTable(...); ... }
// Devuelve el mensaje enviado, o false si el Baileys instalado no trae
// AIRich (sendRichOrText cae entonces al texto plano).
export async function sendAIRichCard(conn, m, build) {
  let baileys = {};
  try {
    baileys = await import('baileys');
  } catch {
    return false;
  }
  if (typeof baileys.AIRich !== 'function') return false;
  const rich = new baileys.AIRich(conn);
  build(rich);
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
export async function sendLinkCardOrText(conn, m, { title, body, cardBody, sourceUrl, text } = {}) {
  return sendRichOrText(conn, m, {
    rich: async () => {
      const thumbnail = await menuThumbnail(640);
      return conn.sendMessage(m.chat, {
        text: body,
        // Sin link preview normal: la tarjeta ES la vista previa; un
        // matchedText competidor también puede ocultar externalAdReply.
        linkPreview: null,
        contextInfo: {
          externalAdReply: {
            title,
            body: cardBody || body,
            mediaType: 1,
            ...(thumbnail ? { thumbnail } : {}),
            renderLargerThumbnail: true,
            sourceUrl,
            showAdAttribution: false
          }
        }
      }, {});
    },
    text
  });
}

export default { supportsRich, sendRichOrText, sendAIRichCard, menuThumbnail, sendLinkCardOrText };
