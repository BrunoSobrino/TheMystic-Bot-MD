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
import { buildIa2Prompt, IA2_CATALOG_HEADER_FALLBACK } from '../src/libraries/ia2-prompt.js';
import { buildIa2Catalog, formatIa2Catalog, selectIa2Catalog } from '../src/libraries/ia2-catalog.js';
import { executeIa2Command, parseIa2Intent } from '../src/libraries/ia2-exec.js';
import { reportError } from '../src/libraries/errorReport.js';

let handler = async (m, { conn, args, usedPrefix, command, text, isROwner, isOwner, isMods, isPrems, isAdmin, isBotAdmin }) => {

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
            // Fase 1 .ia2: catálogo real de comandos generado desde
            // global.plugins, filtrado a los que este usuario sí puede
            // usar en este chat (permisos que el handler ya resolvió,
            // con m.sender canónico/LID resuelto) y reducido a los
            // relevantes al pedido. Los denegados absolutos (exec/=>/$/
            // restart/update/code/serbot/deletebot/panel y todo lo
            // sensible) ni entran al prompt; el resto va marcado
            // [ejecutable por IA]/[solo manual]/[confirmación] según
            // su clase de seguridad (ia2-catalog.js).
            // Fase 2 .ia2: la IA solo propone una intención en bloque
            // ```ia2-action; el bot valida (ia2-exec.js) que sea clase
            // allow, que este usuario pueda usarlo en este chat, que
            // el pedido real suene a acción y que los args vengan
            // saneados (sin JID/menciones/prefijos/saltos), y lo
            // reinyecta clonando la clave real del mensaje por el
            // handler completo: identidad/permisos/LID siempre los de
            // quien pidió, jamás los que diga el texto o el JSON.
            // Confirm/manual/never y todo owner se rechaza por esta
            // vía aunque lo pida el owner. Auditoría al panel
            // (Errores, [IA2-AUDIT]) sin logs en consola. Si el
            // catálogo falla, .ia2 responde igual sin ejecutar nada.
            let catalog = '';
            let catalogEntries = [];
            let catalogCtx = null;
            try {
                const dbUser = datas.db.data.users[m.sender] || {};
                catalogEntries = buildIa2Catalog(global.plugins || {});
                catalogCtx = {
                    isROwner, isOwner, isMods, isPrems, isAdmin,
                    isBotAdmin, isGroup: Boolean(m.isGroup),
                    registered: dbUser.registered,
                    level: dbUser.level || 0,
                    restrict: global.opts?.restrict
                };
                const { selected, totalUsable } = selectIa2Catalog(
                    catalogEntries,
                    { query: text, ctx: catalogCtx }
                );
                catalog = formatIa2Catalog(selected, {
                    header: tradutor.texto17 || IA2_CATALOG_HEADER_FALLBACK,
                    totalUsable
                });
            } catch {}
            const result = await askAI(buildIa2Prompt({
                persona: tradutor.texto2,
                rules: tradutor.texto16,
                catalog,
                execution: tradutor.texto18,
                userText: text
            }));
            const intent = parseIa2Intent(result);
            if (intent.kind === 'question') {
                // Ambiguo: pregunta en texto (botones en la Fase 3).
                await m.reply(intent.question);
                return;
            }
            if (intent.kind === 'command' || intent.kind === 'reject') {
                const audit = ({ event, command, reason, argsLength }) => {
                    try {
                        reportError({
                            bot: conn.user?.id || null,
                            plugin: 'tools-chatgpt.js (.ia2 Fase 2)',
                            command: command ? `.${command}` : '.ia2',
                            user: m.sender,
                            chat: m.chat,
                            message: `[IA2-AUDIT] ${event}${reason ? ` (${reason})` : ''} comando=${command || '-'} argsLen=${argsLength || 0}`,
                            stack: null
                        });
                    } catch {}
                };
                if (intent.kind === 'reject') {
                    audit({ event: 'rejected', command: intent.command, reason: intent.reason, argsLength: 0 });
                    await m.reply(tradutor.texto20 || '⚠️ No ejecuté eso: ese comando no está en mi lista ejecutable o no se puede pedir por la IA. Escríbelo a mano si lo necesitas, o revisa *.menu*.');
                    return;
                }
                const outcome = await executeIa2Command({
                    conn, m, intent,
                    entries: catalogEntries,
                    ctx: catalogCtx || {},
                    userText: text,
                    audit,
                    beforeEmit: async (commandText) => {
                        const shown = commandText.length > 120
                            ? `${commandText.slice(0, 117)}...`
                            : commandText;
                        await m.reply((tradutor.texto19 || '▶️ Ejecutando *{comando}* como si lo escribieras tú...')
                            .replace('{comando}', shown));
                    }
                });
                if (outcome.ok) {
                    // El aviso ya salió en beforeEmit; el resultado lo
                    // manda el propio comando reinyectado.
                } else if (outcome.reason === 'cooldown' || outcome.reason === 'hourly-limit') {
                    await m.reply((tradutor.texto21 || '⏳ Espera {segundos} s antes de pedirme ejecutar otro comando.')
                        .replace('{segundos}', String(outcome.waitSeconds || 20)));
                } else {
                    await m.reply(tradutor.texto20 || '⚠️ No ejecuté eso: ese comando no está en mi lista ejecutable o no se puede pedir por la IA. Escríbelo a mano si lo necesitas, o revisa *.menu*.');
                }
                return;
            }
            // Fase 6 estilos: texto normal con personalidad; tarjeta
            // AIRich solo si la respuesta trae código o tabla markdown
            // (Android; Web/iOS lista bonita sin |, ver rich-style).
            // La presencia "escribiendo..." ya va arriba (Fase 2), no
            // se duplica.
            await sendIaAnswer(conn, m, intent.kind === 'text' ? intent.text : result);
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
