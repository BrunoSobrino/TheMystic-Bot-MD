import fs from 'fs';
import { askDola } from '../src/libraries/dola.js';
import { detectDocumentRequest, generateIaDocument, IaDocsConfigError } from '../src/libraries/ia-docs.js';
import { sendIaAnswer } from '../src/libraries/rich-style.js';

let handler = async (m, { conn, args, usedPrefix, command, text }) => {

        const datas = global;
        const idioma = datas.db.data.users[m.sender]?.language || global.defaultLenguaje;
        const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`));
        const tradutor = _translate.plugins.herramientas_chatgpt;

    try {
        if (!text) return m.reply(Array.isArray(tradutor.texto1) ? tradutor.texto1.join('\n') : tradutor.texto1);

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

            // Si el pedido es un documento ("hazme un PDF de..."), la IA
            // escribe el código, se ejecuta aislado en Vercel
            // (mystic-ia-docs) y se envía el archivo. Si el código falla,
            // el error vuelve a la IA una vez para corregirlo.
            const format = detectDocumentRequest(text);
            if (format) {
                try {
                    const doc = await generateIaDocument({ askAI, userText: text, format });
                    await conn.sendFile(m.chat, doc.buffer, doc.filename, tradutor.texto7 || '📄 Documento generado por la IA', m, false, { mimetype: doc.mime });
                    return;
                } catch (docError) {
                    if (docError instanceof IaDocsConfigError) {
                        return m.reply(tradutor.texto8 || '⚠️ Los documentos de la IA aún no están configurados: falta la variable IA_DOCS_KEY en el panel y en Vercel.');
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
            const result = await askAI(text);
            // Fase 6 estilos: texto normal con personalidad; tarjeta
            // AIRich solo si la respuesta trae código o tabla markdown
            // (Android; Web/iOS texto completo). La presencia
            // "escribiendo..." ya va arriba (Fase 2), no se duplica.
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

handler.help = ['openai <texto>'];
handler.tags = ['ai'];
// Fase 3: con el interruptor global activado (.limit on), cada uso cuesta 1 💎.
handler.limit = 1;
handler.command = /^(openai|chatgpt|ia|mystic|mysticbot)$/i;
export default handler;
