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
import {
    ambiguousDownloadOptions,
    cancelIa2SequenceByText,
    dropIa2Sequence,
    extractIa2ButtonId,
    ia2NoticeAllowed,
    ia2SenderForms,
    registerIa2Sequence,
    resolveIa2ButtonTap,
    resolveIa2NumberChoice,
    setIa2SequenceMessageId,
    validateIa2Options
} from '../src/libraries/ia2-buttons.js';
import { getButtonMode, sendButtonCard } from '../src/libraries/buttons-policy.js';
import { lidMap } from '../src/libraries/lid.js';
import { reportError } from '../src/libraries/errorReport.js';

// Auditoría .ia2 al panel (Errores, [IA2-AUDIT]): comando, motivo y
// longitud de args; sin args, sin teléfonos/claves, sin logs en
// consola. La identidad (user/chat) sale solo del mensaje real.
function makeIa2Audit(conn, m) {
    return ({ event, command, reason, argsLength }) => {
        try {
            reportError({
                bot: conn.user?.id || null,
                plugin: 'tools-chatgpt.js (.ia2)',
                command: command ? `.${command}` : '.ia2',
                user: m.sender,
                chat: m.chat,
                message: `[IA2-AUDIT] ${event}${reason ? ` (${reason})` : ''} comando=${command || '-'} argsLen=${argsLength || 0}`,
                stack: null
            });
        } catch {}
    };
}

function ia2Tradutor(m) {
    try {
        const idioma = global.db.data.users[m.sender]?.language || global.defaultLenguaje;
        return JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`)).plugins.herramientas_chatgpt;
    } catch {
        return {};
    }
}

// Contexto de permisos para validar catálogo/opciones: SOLO lo que
// handler.js ya resolvió del mensaje real (identidad LID incluida).
function ia2Ctx(m, { isROwner, isOwner, isMods, isPrems, isAdmin, isBotAdmin }) {
    const dbUser = global.db?.data?.users?.[m.sender] || {};
    return {
        isROwner, isOwner, isMods, isPrems, isAdmin, isBotAdmin,
        isGroup: Boolean(m.isGroup),
        registered: dbUser.registered,
        level: dbUser.level || 0,
        restrict: global.opts?.restrict
    };
}

// Ejecuta la opción elegida (botón o número) reinyectando por el
// handler completo con la identidad real de quien tocó: se revalida
// clase allow/permisos/cooldown en executeIa2Command (Fase 2).
async function runIa2ChosenOption(conn, m, option, perms, tradutor) {
    const audit = makeIa2Audit(conn, m);
    if (option.cancel) {
        audit({ event: 'button-cancelled', command: null, reason: null, argsLength: 0 });
        await m.reply(tradutor.texto25 || '❌ Cancelado. No ejecuté nada.');
        return;
    }
    let entries = [];
    try { entries = buildIa2Catalog(global.plugins || {}); } catch {}
    const outcome = await executeIa2Command({
        conn, m,
        intent: { command: option.command, args: option.args },
        entries,
        ctx: ia2Ctx(m, perms),
        userText: '',
        fromButton: true,
        audit,
        beforeEmit: async (commandText) => {
            const shown = commandText.length > 120 ? `${commandText.slice(0, 117)}...` : commandText;
            await m.reply((tradutor.texto19 || '▶️ Ejecutando *{comando}* como si lo escribieras tú...')
                .replace('{comando}', shown));
        }
    });
    if (outcome.ok) return;
    if (outcome.reason === 'cooldown' || outcome.reason === 'hourly-limit') {
        await m.reply((tradutor.texto21 || '⏳ Espera {segundos} s antes de pedirme ejecutar otro comando.')
            .replace('{segundos}', String(outcome.waitSeconds || 20)));
    } else {
        await m.reply(tradutor.texto20 || '⚠️ No ejecuté eso: ese comando no está en mi lista ejecutable o no se puede pedir por la IA. Escríbelo a mano si lo necesitas, o revisa *.menu*.');
    }
}

// Secuencia de dos mensajes (Fase 3): mensaje 1 la respuesta de la
// IA; mensaje 2 SOLO si queda una elección cerrada válida tras
// validar cada comando allow/permisos de quien pidió. Grupo CTA
// citado, privado quick sin cita, iOS/texto opciones numeradas
// (política vigente buttons-policy). El registro efímero (~5 min,
// una secuencia por usuario+chat) vive en ia2-buttons.js; los IDs
// los genera el bot, jamás la IA.
async function sendIa2Options(conn, m, { text, options, entries, ctx, userText, tradutor, audit }) {
    const validated = validateIa2Options({ options, entries, ctx, userText });
    if (!validated) {
        audit({ event: 'rejected', command: null, reason: 'options-invalid', argsLength: 0 });
        await m.reply(tradutor.texto20 || '⚠️ No ejecuté eso: ese comando no está en mi lista ejecutable o no se puede pedir por la IA. Escríbelo a mano si lo necesitas, o revisa *.menu*.');
        return;
    }
    const validOptions = validated.options;
    await sendIaAnswer(conn, m, text);
    let mode = 'text';
    try { mode = getButtonMode(m); } catch {}
    const { seq, buttonIds } = registerIa2Sequence({
        botId: conn.user?.id || '',
        chat: m.chat,
        sender: m.sender,
        senderForms: ia2SenderForms(m),
        options: validOptions,
        mode
    });
    const body = tradutor.texto22 || '👇 Elige una opción:';
    const sendNumbered = async () => {
        const lines = validOptions.map((option, i) => `*${i + 1}.* ${option.label}`);
        const plain = [body, ...lines, tradutor.texto23 || 'Responde con el número de la opción.', tradutor.texto24 || '⌛ Vence en 5 minutos; si escribes otra cosa, se cancela.'].join('\n');
        const sent = await conn.sendMessage(m.chat, { text: plain }, { quoted: m });
        setIa2SequenceMessageId(seq, sent?.key?.id, 'text');
    };
    try {
        if (mode === 'text') {
            await sendNumbered();
        } else {
            const sent = await sendButtonCard(conn, m, {
                body,
                footer: tradutor.texto24 || '⌛ Vence en 5 minutos; si escribes otra cosa, se cancela.',
                buttons: validOptions.map((option, i) => [option.label, buttonIds[i]])
            });
            setIa2SequenceMessageId(seq, sent?.key?.id, sent?.mode || mode);
        }
    } catch {
        // Si la tarjeta de botones falla, opciones numeradas; si
        // también falla, fuera registro: sin mensaje 2 no hay toque
        // que valga y el usuario puede pedirlo de nuevo.
        try { await sendNumbered(); } catch { dropIa2Sequence(seq); }
    }
    audit({
        event: 'options-shown',
        command: validOptions.filter((o) => o.command).map((o) => o.command).join('+') || null,
        reason: mode,
        argsLength: 0
    });
}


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
            // vía aunque lo pida el owner. Fase 3: elección cerrada
            // (accion "opciones", máx. 3) sale como secuencia de dos
            // mensajes con botones validados antes de mostrarse
            // (sendIa2Options); el toque se atiende en handler.before
            // con la identidad real de quien tocó. Auditoría al panel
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
            let intent = parseIa2Intent(result);
            const audit = makeIa2Audit(conn, m);
            // Fase 3: descarga ambigua sin formato (audio o video) no
            // se adivina: botones Audio/Video con los mismos args,
            // aunque la IA propusiera ejecutar play/ytmp* directo o
            // solo preguntara. Cada opción se valida antes de verse.
            if (intent.kind === 'command' || intent.kind === 'question') {
                const ambiguous = ambiguousDownloadOptions({
                    intent, userText: text, entries: catalogEntries
                });
                if (ambiguous) {
                    intent = {
                        kind: 'options',
                        text: intent.kind === 'question'
                            ? intent.question
                            : (tradutor.texto28 || '¿Lo descargo en audio o en video?'),
                        options: ambiguous
                    };
                }
            }
            if (intent.kind === 'options') {
                await sendIa2Options(conn, m, {
                    text: intent.text,
                    options: intent.options,
                    entries: catalogEntries,
                    ctx: catalogCtx || {},
                    userText: text,
                    tradutor,
                    audit
                });
                return;
            }
            if (intent.kind === 'question') {
                await m.reply(intent.question);
                return;
            }
            if (intent.kind === 'command' || intent.kind === 'reject') {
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

// Fase 3: toque de botón .ia2, elección por número (iOS/texto) y
// cancelación por texto libre. La identidad es SOLO la del mensaje
// real (m.sender canónico/LID resuelto por handler.js y formas del
// JID tal cual llegaron); ningún ID/texto fija sender/jid/chat.
// Botón de otro usuario, vencido o inventado: no ejecuta y avisa
// (con límite de avisos). Texto libre del dueño cancela su secuencia
// y sigue como petición nueva (return false).
handler.before = async function (m, { conn, isROwner, isOwner, isMods, isPrems, isAdmin, isBotAdmin }) {
    try {
        if (!m?.chat || !m?.sender || m.isBaileys) return false;
        const perms = { isROwner, isOwner, isMods, isPrems, isAdmin, isBotAdmin };
        const botId = conn.user?.id || '';
        const senderForms = ia2SenderForms(m);
        let lidMapping = {};
        try { lidMapping = lidMap(); } catch {}
        const buttonId = extractIa2ButtonId(m);
        if (buttonId) {
            if (!buttonId.startsWith('ia2btn:')) return false;
            const tradutor = ia2Tradutor(m);
            const audit = makeIa2Audit(conn, m);
            const verdict = resolveIa2ButtonTap({
                buttonId, botId, chat: m.chat, sender: m.sender, senderForms, lidMapping
            });
            if (verdict.status === 'ok' || verdict.status === 'cancel') {
                audit({
                    event: verdict.status === 'ok' ? 'button-tap' : 'button-cancel',
                    command: verdict.option.command || null,
                    reason: null,
                    argsLength: verdict.option.args?.length || 0
                });
                await runIa2ChosenOption(conn, m, verdict.option, perms, tradutor);
                return true;
            }
            audit({ event: 'rejected', command: null, reason: `button-${verdict.status}`, argsLength: 0 });
            if (ia2NoticeAllowed(`${botId}|${m.chat}|${m.sender}`)) {
                await m.reply(verdict.status === 'other-user'
                    ? (tradutor.texto27 || '⚠️ Ese botón es de otro usuario; pídelo tú con *.ia2* para tener tus opciones.')
                    : (tradutor.texto26 || '⌛ Esa opción ya venció o no es válida. Pídemelo de nuevo con *.ia2*.'));
            }
            return true;
        }
        const text = typeof m.text === 'string' ? m.text.trim() : '';
        if (!text) return false;
        // Mensaje reinyectado por la propia .ia2: no cancela nada.
        if (String(m.key?.id || '').startsWith('IA2')) return false;
        const choice = resolveIa2NumberChoice({
            text, botId, chat: m.chat, sender: m.sender, senderForms, lidMapping
        });
        if (choice) {
            const tradutor = ia2Tradutor(m);
            makeIa2Audit(conn, m)({
                event: choice.status === 'ok' ? 'button-tap' : 'button-cancel',
                command: choice.option.command || null,
                reason: 'number',
                argsLength: choice.option.args?.length || 0
            });
            await runIa2ChosenOption(conn, m, choice.option, perms, tradutor);
            return true;
        }
        const cancelled = cancelIa2SequenceByText({
            botId, chat: m.chat, sender: m.sender, senderForms, lidMapping
        });
        if (cancelled) {
            makeIa2Audit(conn, m)({
                event: 'options-cancelled', command: null, reason: 'free-text', argsLength: 0
            });
        }
        return false;
    } catch {
        return false;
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
