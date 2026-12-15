import fs from 'fs';
import { askDola } from '../src/libraries/dola.js';
import {
    assertIaDocsConfigured,
    buildDocumentNoticePrompt,
    detectDocumentRequest,
    generateIaDocument,
    IaDocsConfigError,
    parseDocumentStyle,
    sanitizeDocumentNotice
} from '../src/libraries/ia-docs.js';
import { sendIaAnswer } from '../src/libraries/rich-style.js';
import { buildIa2Prompt } from '../src/libraries/ia2-prompt.js';

let handler = async (m, { conn, args, usedPrefix, command, text }) => {

        const datas = global;
        const idioma = datas.db.data.users[m.sender]?.language || global.defaultLenguaje;
        const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`));
        const tradutor = _translate.plugins.herramientas_chatgpt;

    try {
        if (!text) return m.reply(tradutor.texto10 || (Array.isArray(tradutor.texto1) ? tradutor.texto1.join('\n') : tradutor.texto1));

        // Fase 2 estilos/IA: "escribiendo..." mientras la IA piensa, y se
        // quita al responder (también si hay error).
        const setPresence = (state) => {
            try { conn.sendPresenceUpdate(state, m.chat); } catch {}
        };
        setPresence('composing');
        try {
            const askAI = async (prompt) => {
                const res = await askDola(prompt);
                const result = res?.text?.trim();
                if (!result) throw new Error('Dola: respuesta vacía');
                return result;
            };

            // Si el pedido es un documento ("hazme un PDF de..."), primero
            // la IA responde en texto, en su tono/persona, que está
            // trabajando en él; después escribe el código, se ejecuta
            // aislado en Vercel (mystic-ia-docs) y se envía el archivo sin
            // caption. El formato pedido (tipografía, tamaño, interlineado,
            // sangrías, páginas, APA...) viaja en `style`. Si el código
            // falla, el error vuelve a la IA una vez para corregirlo.
            const format = detectDocumentRequest(text);
            if (format) {
                try {
                    assertIaDocsConfigured();
                    const style = parseDocumentStyle(text, format);
                    const notice = sanitizeDocumentNotice(await askAI(buildDocumentNoticePrompt({
                        userText: text,
                        format,
                        style,
                        persona: tradutor.texto2,
                        language: idioma
                    })));
                    if (!notice) throw new Error('La IA no devolvió la respuesta previa del documento.');
                    await m.reply(notice);
                    setPresence('composing');
                    const doc = await generateIaDocument({ askAI, userText: text, format, style });
                    setPresence('composing');
                    await conn.sendFile(m.chat, doc.buffer, doc.filename, '', m, false, { mimetype: doc.mime });
                    return;
                } catch (docError) {
                    if (docError instanceof IaDocsConfigError) {
                        return m.reply(`${tradutor.texto8 || '⚠️ Los documentos de la IA aún no están configurados.'}\n${docError.message}`);
                    }
                    import('../src/libraries/errorReport.js').then(({ reportCaughtError }) => reportCaughtError(m, conn, docError)).catch(() => {});
                    return m.reply(tradutor.texto9 || '⚠️ No pude generar el documento, inténtalo de nuevo con otro pedido.');
                }
            }

            // Reparado: el backend anterior (POST a luminai.my.id) está muerto
            // (no conecta). Ahora usa Dola AI (src/libraries/dola.js), sin
            // claves ni cookies: registra un dispositivo invitado y responde
            // en ~2 s, con memoria de conversación en el propio servicio.
            // La descripción de imágenes vía luminai se eliminó: ese
            // servicio no conecta, así que ya no se puede describir imágenes.
            // Fase 0 .ia2: preámbulo fijo en cada petición del chat
            // normal (identidad The Mystic - Bot, formato WhatsApp,
            // tablas markdown cuando toca y explicación de memoria:
            // sin memoria larga, .ia para eso). Dola no tiene system
            // prompt, así que va dentro del prompt; documentos no lo
            // llevan (arriba, sus prompts quedan como estaban).
            const result = await askAI(buildIa2Prompt({
                persona: tradutor.texto2,
                rules: tradutor.texto16,
                userText: text
            }));
            // Fase 6 estilos: texto normal con personalidad; tarjeta
            // AIRich solo si la respuesta trae código o tabla markdown
            // (Android; Web/iOS lista bonita sin |, ver rich-style).
            // La presencia "escribiendo..." ya va arriba (Fase 2), no
            // se duplica.
            await sendIaAnswer(conn, m, result);
        } finally {
            setPresence('paused');
        }

    } catch (error) {
      import('../src/libraries/errorReport.js').then(({ reportCaughtError }) => reportCaughtError(typeof m !== 'undefined' ? m : null, typeof conn !== 'undefined' ? conn : null, error)).catch(() => {});
        console.error('Error completo:', error);
        m.reply(tradutor?.texto4);
    }
};

handler.help = ['ia2 <texto>', 'openai <texto>'];
handler.tags = ['ai'];
// Fase 3: con el interruptor global activado (.limit on), cada uso cuesta 1 💎.
handler.limit = 1;
// 2026-12-14: la IA actual (Dola + documentos) migra de .ia a .ia2;
// .ia pasa a ser Gemini (plugins/tools-gemini.js). Los alias openai/
// chatgpt/mystic/mysticbot se quedan con esta IA.
handler.command = /^(openai|chatgpt|ia2|mystic|mysticbot)$/i;
export default handler;
