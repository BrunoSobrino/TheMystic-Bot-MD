import fs from 'fs';
import { askGemini, assertGeminiConfigured, clearHistory, GeminiConfigError, MAX_INLINE_BYTES } from '../src/libraries/gemini.js';
import { canonicalUserJid } from '../src/libraries/lid.js';
import { sendIaAnswer } from '../src/libraries/rich-style.js';
import { iaLanguageInstruction, resolveConfiguredLanguage } from '../src/libraries/ia2-prompt.js';

// .ia = Gemini (2026-12-14, orden de Bruno). La IA anterior (Dola +
// documentos) vive ahora en .ia2 (tools-chatgpt.js). Base de Bruno
// (ask.js): pregunta con media citada/adjunta y memoria de chat; aquí la
// memoria es persistente por usuario+chat (src/libraries/gemini.js), la
// persona es la actual del bot (texto2 por idioma, no la de la base) y la
// respuesta usa el mismo estilo que .ia2: texto con personalidad y
// tarjeta AIRich solo si trae código o tabla (Web/iOS texto plano).
// Editar/crear imágenes NO va aquí todavía (queda para después).
const INLINE_MIME = /^(image|video|audio)\//;
const MAX_TEXT_DOC_CHARS = 200000;

let handler = async (m, { conn, text, usedPrefix, command }) => {
    const idioma = resolveConfiguredLanguage(m) || global.defaultLenguaje || 'es';
    const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`));
    const tradutor = _translate.plugins.herramientas_chatgpt;

    // Memoria por usuario dentro de cada chat (clave canónica LID/PN para
    // no partirla en dos, igual que exploit).
    const sessionKey = `${m.chat}:${canonicalUserJid(conn, m.sender)}`;

    try {
        if (/^(reset|borrar|delmemory)$/i.test((text || '').trim())) {
            clearHistory(sessionKey);
            return m.reply(tradutor.texto5);
        }

        const q = m.quoted ? m.quoted : m;
        const mime = ((q.msg || q).mimetype || q.mediaType || '').split(';')[0].trim();
        const isInlineMedia = INLINE_MIME.test(mime) || mime === 'application/pdf';
        const isTextDoc = mime.startsWith('text/') || mime === 'application/json';

        let query = (text || '').trim();
        // Texto citado como contexto (como en la base), si no es el propio
        // comando ni la media que ya se va a adjuntar.
        const quotedText = m.quoted && !isInlineMedia && !isTextDoc ? (q.text || q.body || '').trim() : '';
        if (quotedText && quotedText !== query) {
            query = query ? `${query}\n\n${quotedText}` : quotedText;
        }

        if (!query && !isInlineMedia && !isTextDoc) {
            return m.reply(tradutor.texto11 || tradutor.texto10 || tradutor.texto1?.[0]);
        }

        // Sin clave, mensaje claro de configuración antes de descargar nada.
        assertGeminiConfigured();

        const setPresence = (state) => {
            try { conn.sendPresenceUpdate(state, m.chat); } catch {}
        };
        setPresence('composing');
        try {
            const parts = [];
            if (isInlineMedia || isTextDoc) {
                let buffer = typeof q.download === 'function' ? await q.download().catch(() => null) : null;
                if ((!buffer || !buffer.length) && typeof conn.downloadMediaMessage === 'function') {
                    buffer = await conn.downloadMediaMessage(q).catch(() => null);
                }
                if (!buffer || !buffer.length) throw new Error(tradutor.texto14 || 'No pude descargar el archivo citado.');
                if (buffer.length > MAX_INLINE_BYTES) {
                    return m.reply((tradutor.texto13 || '⚠️ El archivo es demasiado grande (máximo {mb} MB).')
                        .replace('{mb}', String(Math.floor(MAX_INLINE_BYTES / 1024 / 1024))));
                }
                const fileName = (q.msg || q).fileName || q.fileName || '';
                if (isTextDoc) {
                    const docText = buffer.toString('utf8').slice(0, MAX_TEXT_DOC_CHARS);
                    parts.push({ text: `[Documento${fileName ? `: ${fileName}` : ''}]\n${docText}` });
                } else {
                    parts.push({ inlineData: { mimeType: mime, data: buffer.toString('base64') }, fileName });
                }
            }
            parts.push({ text: query || (tradutor.texto15 || 'Describe y analiza este archivo.') });

            const systemInstruction = [
                iaLanguageInstruction(resolveConfiguredLanguage(m)),
                tradutor.texto2,
                'Responde con tu personalidad en el idioma configurado indicado arriba, con formato de WhatsApp: *negritas* con un solo asterisco, _cursiva_, listas con • (un ejemplo por renglón), pocos emojis, nada de **markdown** ni títulos con #. ' +
                'Si la respuesta incluye código o una tabla, usa bloques de código markdown y tablas markdown.'
            ].filter(Boolean).join('\n');

            const result = await askGemini({ sessionKey, parts, systemInstruction });
            await sendIaAnswer(conn, m, result);
        } finally {
            setPresence('paused');
        }
    } catch (error) {
        if (error instanceof GeminiConfigError) {
            return m.reply(`${tradutor.texto12 || '⚠️ Gemini aún no está configurado.'}\n${error.message}`);
        }
        import('../src/libraries/errorReport.js').then(({ reportCaughtError }) => reportCaughtError(m, conn, error)).catch(() => {});
        console.error('Error en .ia (Gemini):', error?.message || error);
        m.reply(tradutor?.texto4);
    }
};

handler.help = ['ia <texto>', 'ia reset'];
handler.tags = ['ai'];
// Fase 3: con el interruptor global activado (.limit on), cada uso cuesta 1 💎.
handler.limit = 1;
handler.command = /^(ia|gemini|ask)$/i;
export default handler;
