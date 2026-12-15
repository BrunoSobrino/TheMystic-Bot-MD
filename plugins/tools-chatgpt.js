import fs from 'fs';
import { askDola, isDolaServiceErrorText } from '../src/libraries/dola.js';
import { detectIa2QuotedRequest, extractIa2QuotedMedia } from '../src/libraries/ia2-quoted.js';
import {
    assertIaDocsConfigured,
    buildDocumentNoticePrompt,
    detectDocumentRequest,
    generateIaDocument,
    IaDocsConfigError,
    parseDocumentStyle,
    sanitizeDocumentNotice
} from '../src/libraries/ia-docs.js';
import { sendIaAnswer, sanitizeWhatsAppText } from '../src/libraries/rich-style.js';
import { buildIa2Prompt, IA2_CATALOG_HEADER_FALLBACK, resolveConfiguredLanguage } from '../src/libraries/ia2-prompt.js';
import { buildIa2Catalog, formatIa2Catalog, selectIa2Catalog } from '../src/libraries/ia2-catalog.js';
import { buildIa2ReinjectedMessage, executeIa2Command, parseIa2Intent } from '../src/libraries/ia2-exec.js';
import {
    canToggleIa2Wake,
    detectIa2Wake,
    ia2WakeGuard,
    ia2WakeSenderIsBot,
    isIa2WakeEnabled,
    parseIa2WakeToggle,
    tryAcquireIa2WakeCooldown
} from '../src/libraries/ia2-wake.js';
import {
    ambiguousDownloadOptions,
    cancelIa2SequenceByText,
    detectNaturalDownloadRequest,
    dropIa2Sequence,
    extractIa2ButtonId,
    ia2NoticeAllowed,
    ia2SameUser,
    ia2SenderForms,
    registerIa2Sequence,
    resolveIa2ButtonTap,
    resolveIa2NumberChoice,
    setIa2SequenceMessageId,
    validateIa2Options
} from '../src/libraries/ia2-buttons.js';
import {
    checkIa2ConfirmCooldown,
    executeIa2ConfirmedCommand,
    extractIa2RealTarget,
    ia2ConfirmKind,
    validateIa2ConfirmCommand
} from '../src/libraries/ia2-confirm.js';
import {
    checkIa2OwnerCooldown,
    executeIa2OwnerCommand,
    ia2OwnerKind,
    validateIa2OwnerCommand
} from '../src/libraries/ia2-owner.js';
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
        const idioma = resolveConfiguredLanguage(m) || global.defaultLenguaje || 'es';
        return JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`)).plugins.herramientas_chatgpt;
    } catch {
        return {};
    }
}

// Anuncio en primera persona antes de ejecutar: la IA responde
// como el bot ("Claro, ahora descargo..."), jamás "como si lo
// escribieras tú". Si la IA no trae anuncio, texto19 de respaldo,
// también en primera persona.
function ia2DoingText(tradutor, commandText, reply = '') {
    const clean = sanitizeWhatsAppText(String(reply || '')).trim();
    if (clean) return clean;
    return (tradutor.texto19 || 'Claro, ahora lo hago: *{comando}*...')
        .replace('{comando}', commandText);
}
function ia2DownloadText(tradutor, busqueda, formato) {
    const formatoTexto = formato === 'video'
        ? (tradutor.texto48 || 'video')
        : (tradutor.texto47 || 'audio');
    return (tradutor.texto46 || 'Claro, ahora te descargo *{busqueda}* en {formato}...')
        .replace('{busqueda}', busqueda)
        .replace('{formato}', formatoTexto);
}
function ia2DownloadQuestion(tradutor, busqueda) {
    return (tradutor.texto28 || 'Claro, te descargo *{busqueda}*. ¿Lo quieres en audio o en video?')
        .replace('{busqueda}', busqueda || '');
}
// Anuncio en primera persona del pedido sobre el citado, en el
// idioma del usuario (texto50-58): "Claro, te hago el sticker con
// audio de ese mensaje...". Sin comando crudo ni texto de Dola.
function ia2QuotedDoingText(tradutor, kind) {
    const byKind = {
        'sticker': tradutor.texto50 || 'Claro, te hago el sticker de ese mensaje...',
        'sticker-audio': tradutor.texto51 || 'Claro, te hago el sticker con audio de ese mensaje...',
        'sticker-audio-full': tradutor.texto52 || 'Claro, te hago el sticker con audio completo, sin recorte, de ese mensaje...',
        'audio': tradutor.texto53 || 'Claro, te extraigo el audio de ese mensaje...',
        'voice': tradutor.texto54 || 'Claro, te lo paso a nota de voz...',
        'image': tradutor.texto55 || 'Claro, te convierto ese sticker en imagen...',
        'video': tradutor.texto56 || 'Claro, te convierto ese sticker en video...',
        'gif': tradutor.texto57 || 'Claro, te lo paso a gif con audio...',
        'wm': tradutor.texto58 || 'Claro, te cambio el wm de ese sticker...'
    };
    return byKind[kind] || ia2DoingText(tradutor, '');
}

// Sugerencias cuando la IA no entendió o su intención no validó:
// 1-3 comandos de la lista blanca relevantes al pedido, filtrados
// por permisos de quien pidió. Nada se ejecuta sin toque del mismo
// usuario (secuencia de dos mensajes, expira igual que botones).
function ia2SuggestedOptions(entries, ctx, userText) {
    try {
        const { selected } = selectIa2Catalog(entries || [], { query: userText, ctx: ctx || {}, limit: 12 });
        const cleanArgs = String(userText || '')
            .replace(/^\s*(mystic|mysitc|opti)[,\s]+/i, '')
            .replace(/\s+/g, ' ').trim().slice(0, 120);
        const seen = new Set();
        const options = [];
        for (const entry of selected || []) {
            if (entry.aiClass !== 'allow' || entry.absoluteDeny) continue;
            const command = (entry.names || [])[0];
            if (!command || seen.has(command)) continue;
            seen.add(command);
            const needsArgs = (entry.help || []).join(' ').includes('<');
            options.push({
                label: `▶️ .${command}`.slice(0, 25),
                command,
                args: needsArgs ? cleanArgs : '',
                suggested: true
            });
            if (options.length >= 3) break;
        }
        return options;
    } catch { return []; }
}
async function sendIa2Suggestions(conn, m, { entries, ctx, userText, tradutor, audit }) {
    const options = ia2SuggestedOptions(entries, ctx, userText);
    if (!options.length) return false;
    const pedido = String(userText || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    audit({ event: 'suggested', command: options.map((o) => o.command).join('+'), reason: 'ambiguous', argsLength: 0 });
    await sendIa2Options(conn, m, {
        text: (tradutor.texto49 || 'No pude entender bien qué quieres. Entendí que buscas algo como *{pedido}*; toca una opción y lo hago:')
            .replace('{pedido}', pedido),
        options: [...options, { label: tradutor.texto40 || '❌ Cancelar', cancel: true }],
        entries, ctx, userText, tradutor, audit, noSuggestionFallback: true
    });
    return true;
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

// Fase 4: ajustes de ESTE bot en settings[botId] (el handler los
// rellena con los defaults de constants.js: ia2WakeEnabled false).
// Cada sub-bot tiene el suyo apagado hasta que el owner lo encienda
// en ese bot; el toggle persiste en la base de datos.
function ia2WakeSettings(conn, create = false) {
    const dbSettings = global.db?.data?.settings;
    if (!dbSettings || !conn?.user?.id) return {};
    if (create && (typeof dbSettings[conn.user.id] !== 'object' || dbSettings[conn.user.id] === null)) {
        dbSettings[conn.user.id] = {};
    }
    return dbSettings[conn.user.id] || {};
}

// Identidades (id/lid/jid) de un bot conectado, tal cual las trae
// la conexión. Sirven para no despertar al propio bot ni a un
// sub-bot y para comparar el bot primario del chat, con LID.
function ia2BotForms(bot) {
    return [bot?.user?.id, bot?.user?.lid, bot?.user?.jid]
        .filter((f) => typeof f === 'string' && f.includes('@'));
}
function ia2AllBotForms(conn) {
    const bots = [conn, global.conn, ...(global.conns || [])].filter(Boolean);
    return [...new Set(bots.flatMap((bot) => ia2BotForms(bot)))];
}
// Formas del owner real (global.owner, solo números de config) para
// protegerlo como objetivo de kick/warn/demote/rob por IA (Fase 5).
// Jamás salen del texto, la IA o un JSON.
function ia2OwnerForms() {
    return (global.owner || [])
        .map((entry) => String(Array.isArray(entry) ? entry[0] : entry).replace(/[^0-9]/g, ''))
        .filter((digits) => digits.length >= 5)
        .map((digits) => `${digits}@s.whatsapp.net`);
}
// Bot primario del chat frente a ESTE bot: sin primario, soy el
// primario, el primario es otro y está activo, o es otro pero no
// está activo (atiende este bot, igual que el handler).
function ia2PrimaryState(conn, m, lidMapping) {
    const primary = global.db?.data?.chats?.[m.chat]?.setPrimaryBot;
    if (!primary) return 'none';
    if (ia2SameUser(ia2BotForms(conn), [primary], lidMapping)) return 'self';
    const bots = [global.conn, ...(global.conns || [])].filter(Boolean);
    const active = bots.some((bot) => ia2SameUser(ia2BotForms(bot), [primary], lidMapping));
    return active ? 'other-active' : 'other-inactive';
}

// Ejecuta la opción elegida (botón o número) reinyectando por el
// handler completo con la identidad real de quien tocó: se revalida
// clase allow/permisos/cooldown en executeIa2Command (Fase 2).
async function runIa2ChosenOption(conn, m, option, perms, tradutor, participants) {
    const audit = makeIa2Audit(conn, m);
    if (option.cancel) {
        // Fase 5/6: cancelar una confirmación audita confirm-/
        // owner-cancelled y no ejecuta nada; el resto, button-cancelled.
        audit({
            event: option.ownerCancel ? 'owner-cancelled'
                : option.confirmCancel ? 'confirm-cancelled' : 'button-cancelled',
            command: option.command || null, reason: null, argsLength: 0
        });
        await m.reply(tradutor.texto25 || '❌ Cancelado. No ejecuté nada.');
        return;
    }
    if (option.ownerConfirm) {
        // Fase 6: al confirmar se revalida TODO con la identidad real
        // de quien tocó (isROwner obligatorio, lista blanca nombre+
        // archivo, args cerrados, cooldown estricto) en
        // executeIa2OwnerCommand; la reinyección clona la clave real
        // del mensaje original, sin menciones ni citado.
        let entries = [];
        try { entries = buildIa2Catalog(global.plugins || {}); } catch {}
        const outcome = await executeIa2OwnerCommand({
            conn, m,
            original: option.original,
            intent: { command: option.command, args: option.args },
            entries,
            ctx: ia2Ctx(m, perms),
            audit,
            beforeEmit: async () => {
                await m.reply(ia2DoingText(tradutor, `.${option.command}${option.args ? ` ${option.args}` : ''}`));
            }
        });
        if (outcome.ok) return;
        if (['cooldown', 'hourly-limit', 'owner-cooldown', 'owner-hourly-limit'].includes(outcome.reason)) {
            await m.reply((tradutor.texto21 || '⏳ Espera {segundos} s antes de pedirme ejecutar otro comando.')
                .replace('{segundos}', String(outcome.waitSeconds || 120)));
        } else {
            await m.reply(tradutor.texto44 || '🔒 Ya no pude confirmar eso: solo el owner real puede pedirlo por la IA y con confirmación reforzada. No ejecuté nada.');
        }
        return;
    }
    if (option.confirm) {
        // Fase 5: al confirmar se revalida TODO con la identidad real
        // de quien tocó (el registro ya comprobó que es el mismo
        // usuario que pidió): permisos admin/botAdmin/grupo de ahora,
        // objetivo protegido y sigue en el grupo, args y cooldowns.
        // La reinyección clona la clave real del mensaje original.
        let entries = [];
        try { entries = buildIa2Catalog(global.plugins || {}); } catch {}
        let lidMapping = {};
        try { lidMapping = lidMap(); } catch {}
        const outcome = await executeIa2ConfirmedCommand({
            conn, m,
            original: option.original,
            intent: {
                command: option.command, args: option.args,
                target: option.target, source: option.source,
                quoted: option.quoted
            },
            entries,
            ctx: ia2Ctx(m, perms),
            audit,
            senderForms: ia2SenderForms(m),
            botForms: ia2AllBotForms(conn),
            ownerForms: ia2OwnerForms(),
            lidMapping,
            participants,
            beforeEmit: async () => {
                await m.reply(ia2DoingText(tradutor, `.${option.command}`));
            }
        });
        if (outcome.ok) return;
        if (['cooldown', 'hourly-limit', 'confirm-cooldown', 'confirm-hourly-limit'].includes(outcome.reason)) {
            await m.reply((tradutor.texto21 || '⏳ Espera {segundos} s antes de pedirme ejecutar otro comando.')
                .replace('{segundos}', String(outcome.waitSeconds || 60)));
        } else {
            await m.reply(tradutor.texto41 || '⚠️ Ya no pude confirmar eso: tus permisos o el objetivo cambiaron, o esa acción no se puede pedir por la IA. No ejecuté nada.');
        }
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
            await m.reply(ia2DoingText(tradutor, shown));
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
async function sendIa2Options(conn, m, { text, options, entries, ctx, userText, tradutor, audit, noSuggestionFallback = false }) {
    const withCancel = (options || []).length === 1 && !options[0]?.cancel
        ? [...options, { label: tradutor.texto40 || '❌ Cancelar', cancel: true }]
        : options;
    const validated = validateIa2Options({ options: withCancel, entries, ctx, userText });
    if (!validated) {
        audit({ event: 'rejected', command: null, reason: 'options-invalid', argsLength: 0 });
        if (!noSuggestionFallback && await sendIa2Suggestions(conn, m, { entries, ctx, userText, tradutor, audit })) return;
        await m.reply(tradutor.texto20 || '⚠️ No ejecuté eso: ese comando no está en mi lista ejecutable o no se puede pedir por la IA. Escríbelo a mano si lo necesitas, o revisa *.menu*.');
        return;
    }
    const validOptions = validated.options;
    const cleanText = sanitizeWhatsAppText(text);
    try { await sendIaAnswer(conn, m, cleanText); } catch { await m.reply(cleanText); }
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


// Confirmación Fase 5: secuencia de dos mensajes. Mensaje 1, resumen
// claro generado por el bot (acción + args + objetivo de la mención/
// citado real; la IA no escribe este resumen ni las etiquetas).
// Mensaje 2, botones Confirmar/Cancelar (grupo CTA citado, privado
// quick sin cita, iOS/texto numerado) con IDs del bot y registro
// efímero ~5 min: solo el mismo usuario confirma; otro usuario,
// vencido, cancelar o texto libre no ejecuta nada.
async function sendIa2Confirmation(conn, m, { validation, tradutor, audit, owner = false, reply = '' }) {
    const { command, args, kind, target, source, quoted } = validation;
    const objetivo = target
        ? `@${String(target).split('@')[0].split(':')[0]}`
        : kind === 'quoted'
            ? (tradutor.texto36 || 'el mensaje citado')
            : m.isGroup
                ? (tradutor.texto37 || 'este grupo')
                : (tradutor.texto38 || 'tu cuenta');
    // Fase 6: resumen reforzado owner (texto43), sin objetivo: la
    // lista blanca no lleva target y solo el owner real confirma.
    const summary = owner
        ? (tradutor.texto43 || '🔒 Voy a hacer esto: *.{comando}*{args}\nEs de mi lista owner segura y reversible. ¿Me confirmas? Solo tú, el owner real, puedes hacerlo; si no confirmas en 5 minutos, no hago nada.')
            .replace('{comando}', command)
            .replace('{args}', args ? ` ${args}` : '')
        : (tradutor.texto35 || '⚠️ Voy a hacer esto: *.{comando}*{args}\nObjetivo: {objetivo}\n¿Me confirmas? Solo tú puedes hacerlo; si no confirmas en 5 minutos, no hago nada.')
            .replace('{comando}', command)
            .replace('{args}', args ? ` ${args}` : '')
            .replace('{objetivo}', objetivo);
    const summaryWithReply = reply ? `${sanitizeWhatsAppText(String(reply)).trim()}\n\n${sanitizeWhatsAppText(summary)}` : sanitizeWhatsAppText(summary);
    const options = [
        {
            label: tradutor.texto39 || '✅ Confirmar',
            ...(owner
                ? { ownerConfirm: true, command, args }
                : { confirm: true, command, args, target, source, quoted }),
            original: {
                key: m.key, chat: m.chat, sender: m.sender,
                pushName: m.pushName, isGroup: Boolean(m.isGroup)
            }
        },
        {
            label: tradutor.texto40 || '❌ Cancelar', cancel: true, command,
            ...(owner ? { ownerCancel: true } : { confirmCancel: true })
        }
    ];
    let mode = 'text';
    try { mode = getButtonMode(m); } catch {}
    const { seq, buttonIds } = registerIa2Sequence({
        botId: conn.user?.id || '',
        chat: m.chat,
        sender: m.sender,
        senderForms: ia2SenderForms(m),
        options,
        mode
    });
    const body = tradutor.texto22 || '👇 Elige una opción:';
    const sendNumbered = async () => {
        const lines = options.map((option, i) => `*${i + 1}.* ${option.label}`);
        const plain = [body, ...lines, tradutor.texto23 || 'Responde con el número de la opción.', tradutor.texto24 || '⌛ Vence en 5 minutos; si escribes otra cosa, se cancela.'].join('\n');
        const sent = await conn.sendMessage(m.chat, { text: plain }, { quoted: m });
        setIa2SequenceMessageId(seq, sent?.key?.id, 'text');
    };
    try {
        await conn.sendMessage(m.chat, {
            text: summaryWithReply,
            ...(target ? { mentions: [target] } : {})
        }, { quoted: m });
        if (mode === 'text') {
            await sendNumbered();
        } else {
            const sent = await sendButtonCard(conn, m, {
                body,
                footer: tradutor.texto24 || '⌛ Vence en 5 minutos; si escribes otra cosa, se cancela.',
                buttons: options.map((option, i) => [option.label, buttonIds[i]])
            });
            setIa2SequenceMessageId(seq, sent?.key?.id, sent?.mode || mode);
        }
    } catch {
        try { await sendNumbered(); } catch {
            dropIa2Sequence(seq);
            audit({ event: owner ? 'owner-rejected' : 'confirm-rejected', command, reason: 'send-failed', argsLength: args.length });
            await m.reply(owner
                ? (tradutor.texto44 || '🔒 Ya no pude confirmar eso: solo el owner real puede pedirlo por la IA y con confirmación reforzada. No ejecuté nada.')
                : (tradutor.texto41 || '⚠️ Ya no pude confirmar eso: tus permisos o el objetivo cambiaron, o esa acción no se puede pedir por la IA. No ejecuté nada.'));
            return;
        }
    }
    audit({ event: owner ? 'owner-shown' : 'confirm-shown', command, reason: owner ? 'owner' : kind, argsLength: args.length });
}

let handler = async (m, { conn, args, usedPrefix, command, text, isROwner, isOwner, isMods, isPrems, isAdmin, isBotAdmin }) => {

        const datas = global;
        const idioma = resolveConfiguredLanguage(m) || global.defaultLenguaje || 'es';
        const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`));
        const tradutor = _translate.plugins.herramientas_chatgpt;

    try {
        if (!text) return m.reply(tradutor.texto10 || (Array.isArray(tradutor.texto1) ? tradutor.texto1.join('\n') : tradutor.texto1));

        // Fase 4: toggle de la palabra de activación (.ia2 wake
        // on|off, .ia2 wake = estado). Solo owner/rowner REALES del
        // handler (identidad LID ya resuelta): un normal que lo pida
        // a mano o vía wake ("Mystic, wake on" llega reinyectado con
        // SU identidad) es rechazado y nada cambia. Persiste en
        // settings[bot].ia2WakeEnabled (default off en constants.js).
        const wakeToggle = parseIa2WakeToggle(text);
        if (wakeToggle) {
            const audit = makeIa2Audit(conn, m);
            if (!canToggleIa2Wake({ isROwner, isOwner })) {
                audit({ event: 'wake-toggle-rejected', command: 'ia2', reason: 'not-owner', argsLength: 0 });
                return m.reply(tradutor.texto29 || '🔒 Solo el owner puede cambiar o consultar la palabra de activación de *.ia2*.');
            }
            const settings = ia2WakeSettings(conn, true);
            if (wakeToggle.action === 'usage') {
                return m.reply(tradutor.texto34 || 'Uso: *.ia2 wake on* para activar, *.ia2 wake off* para desactivar, *.ia2 wake* para ver el estado. Solo owner.');
            }
            if (wakeToggle.action === 'status') {
                audit({ event: 'wake-status', command: 'ia2', reason: isIa2WakeEnabled(settings) ? 'on' : 'off', argsLength: 0 });
                return m.reply(isIa2WakeEnabled(settings)
                    ? (tradutor.texto32 || '🔔 La palabra de activación de *.ia2* está *activada* (Mystic / Mysitc / opti temporal). Apágala con *.ia2 wake off*.')
                    : (tradutor.texto33 || '🔕 La palabra de activación de *.ia2* está *desactivada*. Enciéndela con *.ia2 wake on*.'));
            }
            settings.ia2WakeEnabled = wakeToggle.action === 'on';
            try { if (typeof global.db.write === 'function') global.db.write(); } catch {}
            audit({ event: settings.ia2WakeEnabled ? 'wake-on' : 'wake-off', command: 'ia2', reason: null, argsLength: 0 });
            return m.reply(settings.ia2WakeEnabled
                ? (tradutor.texto30 || '✅ Palabra de activación *activada*: llámame *Mystic*, *Mysitc* u *opti* (temporal) con una petición y respondo como *.ia2*.')
                : (tradutor.texto31 || '⏸️ Palabra de activación *desactivada*: solo respondo con *.ia2*.'));
        }

        // Fase 2 estilos/IA: "escribiendo..." mientras la IA piensa, y se
        // quita al responder (también si hay error).
        const setPresence = (state) => {
            try { conn.sendPresenceUpdate(state, m.chat); } catch {}
        };
        setPresence('composing');
        try {
            const askAI = async (prompt) => {
                // Un reintento con conversación nueva: la sesión
                // compartida de Dola a veces muere en el panel
                // (límite/IP) y sin esto todo .ia2 caía al error
                // genérico. Si el reintento también falla, error
                // marcado para responder útil, no genérico.
                let lastError = null;
                for (const opts of [{}, { isNew: true }]) {
                    try {
                        const res = await askDola(prompt, opts);
                        const result = res?.text?.trim();
                        // Error de servicio guest/límite de Dola
                        // como texto (a veces en otro idioma): no es
                        // respuesta y jamás se reenvía crudo; cuenta
                        // como fallo y se reintenta con conversación
                        // nueva, igual que un error de red.
                        if (result && isDolaServiceErrorText(result)) {
                            lastError = new Error('Dola: respuesta de servicio (guest/limite)');
                            continue;
                        }
                        if (result) return result;
                        lastError = new Error('Dola: respuesta vacía');
                    } catch (err) { lastError = err; }
                }
                const error = lastError || new Error('Dola: sin respuesta');
                error.ia2DolaFailed = true;
                throw error;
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
            // Manual/never y todo owner fuera de la lista blanca de
            // la Fase 6 se rechaza por esta vía aunque lo pida el
            // owner. Fase 5: clase confirm (grupo/
            // admin/economía) no se ejecuta directo: resumen +
            // botones Confirmar/Cancelar del mismo usuario
            // (sendIa2Confirmation), objetivo solo de la mención/
            // citado real del mensaje original, revalidación al
            // confirmar y auditoría confirm-*. Fase 3: elección cerrada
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
            // Pedido natural sobre el mensaje citado ("convierte eso
            // en sticker con audio" citando un video, "extrae el
            // audio de eso"...): se resuelve SIN Dola, igual que la
            // descarga natural de abajo, porque a Dola nunca se le
            // decía que había un citado y su error guest en otro
            // idioma se reenviaba tal cual. El detector
            // (ia2-quoted.js) solo mapea a comandos cerrados de la
            // lista blanca con args vacíos; executeIa2Command
            // revalida clase allow/permisos de quien pide y reinyecta
            // por el handler completo conservando el citado real
            // saneado (sin menciones: una mención/JID en el texto no
            // secuestra el objetivo). Sin citado o con citado que no
            // sirve, se pide citar en el idioma del usuario. Va antes
            // de la descarga natural: "descarga el audio de eso"
            // citando un video es .tomp3 del citado, no YouTube.
            const quotedMedia = extractIa2QuotedMedia(m);
            const quotedRequest = detectIa2QuotedRequest(text, quotedMedia, catalogEntries);
            if (quotedRequest) {
                const audit = makeIa2Audit(conn, m);
                if (quotedRequest.error) {
                    audit({ event: 'rejected', command: null, reason: quotedRequest.error, argsLength: 0 });
                    await m.reply(quotedRequest.error === 'wrong-type'
                        ? (tradutor.texto60 || 'Ese mensaje citado no sirve para eso. Cita un mensaje válido y pídemelo otra vez.')
                        : (tradutor.texto59 || 'Claro, te lo hago, pero necesito que cites el mensaje (video, imagen, sticker o audio) en el mismo pedido.'));
                    return;
                }
                const outcome = await executeIa2Command({
                    conn, m,
                    intent: { command: quotedRequest.command, args: '' },
                    entries: catalogEntries,
                    ctx: catalogCtx || {},
                    userText: text,
                    audit,
                    beforeEmit: async () => {
                        await m.reply(ia2QuotedDoingText(tradutor, quotedRequest.kind));
                    }
                });
                if (!outcome.ok) {
                    if (outcome.reason === 'cooldown' || outcome.reason === 'hourly-limit') {
                        await m.reply((tradutor.texto21 || '⏳ Espera {segundos} s antes de pedirme ejecutar otro comando.')
                            .replace('{segundos}', String(outcome.waitSeconds || 20)));
                    } else {
                        await m.reply(tradutor.texto20 || '⚠️ No ejecuté eso: ese comando no está en mi lista ejecutable o no se puede pedir por la IA. Escríbelo a mano si lo necesitas, o revisa *.menu*.');
                    }
                }
                return;
            }
            // Descarga natural de YouTube ("descargarme X en yt"):
            // se resuelve sin Dola (botones Audio/Video o directo si
            // dijeron formato), validando igual clase allow/permisos
            // de quien pide. Si Dola está caído en el panel, este
            // pedido ya no muere con el error genérico.
            const naturalDownload = detectNaturalDownloadRequest(text, catalogEntries);
            if (naturalDownload) {
                const audit = makeIa2Audit(conn, m);
                if (naturalDownload.format) {
                    const outcome = await executeIa2Command({
                        conn, m,
                        intent: { command: naturalDownload.command, args: naturalDownload.args },
                        entries: catalogEntries,
                        ctx: catalogCtx || {},
                        userText: text,
                        audit,
                        beforeEmit: async () => {
                            await m.reply(ia2DownloadText(tradutor, naturalDownload.args, naturalDownload.format));
                        }
                    });
                    if (!outcome.ok) {
                        await m.reply(tradutor.texto20 || '⚠️ No ejecuté eso: ese comando no está en mi lista ejecutable o no se puede pedir por la IA. Escríbelo a mano si lo necesitas, o revisa *.menu*.');
                    }
                    return;
                }
                await sendIa2Options(conn, m, {
                    text: ia2DownloadQuestion(tradutor, naturalDownload.args),
                    options: naturalDownload.options,
                    entries: catalogEntries,
                    ctx: catalogCtx || {},
                    userText: text,
                    tradutor,
                    audit
                });
                return;
            }
            const result = await askAI(buildIa2Prompt({
                persona: tradutor.texto2,
                language: idioma,
                rules: tradutor.texto16,
                catalog,
                execution: tradutor.texto18,
                userText: text,
                // Solo el tipo del citado real (video/imagen/...),
                // nunca su contenido ni quién lo mandó: sin esto,
                // "eso" no tiene referente para Dola.
                quotedKind: quotedMedia?.kind
            }));
            let intent = parseIa2Intent(result);
            const audit = makeIa2Audit(conn, m);
            // Ningún texto que salga de Dola (respuesta, pregunta,
            // anuncio u opciones) puede ser su error de servicio
            // guest/límite en otro idioma: se sustituye por el error
            // corto en el idioma del usuario y no se ejecuta nada.
            const intentText = intent.reply || intent.question || intent.text || '';
            if (isDolaServiceErrorText(result) || isDolaServiceErrorText(intentText)) {
                audit({ event: 'rejected', command: intent.command || null, reason: 'dola-service-error', argsLength: 0 });
                await m.reply(tradutor.texto45 || '⚠️ La IA no respondió ahorita. Inténtalo otra vez en un momento, o escribe el comando a mano.');
                return;
            }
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
                            : ia2DownloadQuestion(tradutor, intent.args || ''),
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
                await m.reply(sanitizeWhatsAppText(intent.question));
                return;
            }
            if (intent.kind === 'command' || intent.kind === 'reject') {
                if (intent.kind === 'reject') {
                    audit({ event: 'rejected', command: intent.command, reason: intent.reason, argsLength: 0 });
                    if (await sendIa2Suggestions(conn, m, { entries: catalogEntries, ctx: catalogCtx || {}, userText: text, tradutor, audit })) return;
                    await m.reply(tradutor.texto20 || '⚠️ No ejecuté eso: ese comando no está en mi lista ejecutable o no se puede pedir por la IA. Escríbelo a mano si lo necesitas, o revisa *.menu*.');
                    return;
                }
                // Fase 5: si el comando propuesto es clase confirm
                // (o de la lista confirm aunque el catálogo lo marque
                // igual), nunca se ejecuta directo: se valida con
                // permisos reales de quien pide y objetivo de la
                // mención/citado real, y se muestra confirmación.
                const intentMatches = catalogEntries.filter(
                    (entry) => (entry.names || []).includes(intent.command)
                );
                // Fase 6: lista blanca owner segura, nunca directa:
                // solo isROwner real del handler (texto/JSON/wake no
                // fijan identidad), args cerrados y confirmación
                // reforzada del mismo owner antes de reinyectar.
                const isOwnerIntent = ia2OwnerKind(intent.command) ||
                    (intentMatches.length > 0 &&
                        intentMatches.every((entry) => entry.aiClass === 'owner'));
                if (isOwnerIntent) {
                    const validation = validateIa2OwnerCommand({
                        command: intent.command, args: intent.args,
                        entries: catalogEntries, ctx: catalogCtx || {},
                        userText: text
                    });
                    if (!validation.ok) {
                        audit({ event: 'owner-rejected', command: validation.command, reason: validation.reason, argsLength: 0 });
                        await m.reply(tradutor.texto44 || '🔒 Ya no pude confirmar eso: solo el owner real puede pedirlo por la IA y con confirmación reforzada. No ejecuté nada.');
                        return;
                    }
                    const ownerCooldown = checkIa2OwnerCooldown(`${m.sender}|${m.chat}`);
                    if (!ownerCooldown.ok) {
                        audit({ event: 'owner-rejected', command: validation.command, reason: ownerCooldown.reason, argsLength: 0 });
                        await m.reply((tradutor.texto21 || '⏳ Espera {segundos} s antes de pedirme ejecutar otro comando.')
                            .replace('{segundos}', String(ownerCooldown.waitSeconds || 120)));
                        return;
                    }
                    await sendIa2Confirmation(conn, m, { validation, tradutor, audit, owner: true, reply: intent.reply });
                    return;
                }
                const isConfirmIntent = ia2ConfirmKind(intent.command) ||
                    (intentMatches.length > 0 &&
                        intentMatches.every((entry) => entry.aiClass === 'confirm'));
                if (isConfirmIntent) {
                    let lidMapping = {};
                    try { lidMapping = lidMap(); } catch {}
                    const validation = validateIa2ConfirmCommand({
                        command: intent.command, args: intent.args,
                        entries: catalogEntries, ctx: catalogCtx || {},
                        userText: text,
                        targetInfo: extractIa2RealTarget(m, lidMapping),
                        senderForms: ia2SenderForms(m),
                        botForms: ia2AllBotForms(conn),
                        ownerForms: ia2OwnerForms(),
                        lidMapping
                    });
                    if (!validation.ok) {
                        audit({ event: 'confirm-rejected', command: validation.command, reason: validation.reason, argsLength: 0 });
                        await m.reply(['no-real-target', 'ambiguous-target', 'no-quoted-message', 'quoted-other-chat'].includes(validation.reason)
                            ? (tradutor.texto42 || '⚠️ Para eso necesito que *menciones* a la persona o *cites su mensaje* en el mismo pedido. No ejecuté nada.')
                            : (tradutor.texto20 || '⚠️ No ejecuté eso: ese comando no está en mi lista ejecutable o no se puede pedir por la IA. Escríbelo a mano si lo necesitas, o revisa *.menu*.'));
                        return;
                    }
                    const confirmCooldown = checkIa2ConfirmCooldown(`${m.sender}|${m.chat}`);
                    if (!confirmCooldown.ok) {
                        audit({ event: 'confirm-rejected', command: validation.command, reason: confirmCooldown.reason, argsLength: 0 });
                        await m.reply((tradutor.texto21 || '⏳ Espera {segundos} s antes de pedirme ejecutar otro comando.')
                            .replace('{segundos}', String(confirmCooldown.waitSeconds || 60)));
                        return;
                    }
                    await sendIa2Confirmation(conn, m, { validation, tradutor, audit, reply: intent.reply });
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
                        await m.reply(ia2DoingText(tradutor, shown, intent.reply));
                    }
                });
                if (outcome.ok) {
                    // El aviso ya salió en beforeEmit; el resultado lo
                    // manda el propio comando reinyectado.
                } else if (outcome.reason === 'cooldown' || outcome.reason === 'hourly-limit') {
                    await m.reply((tradutor.texto21 || '⏳ Espera {segundos} s antes de pedirme ejecutar otro comando.')
                        .replace('{segundos}', String(outcome.waitSeconds || 20)));
                } else if (!await sendIa2Suggestions(conn, m, { entries: catalogEntries, ctx: catalogCtx || {}, userText: text, tradutor, audit })) {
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
        m.reply(error?.ia2DolaFailed
            ? (tradutor?.texto45 || '⚠️ La IA no respondió ahorita. Inténtalo otra vez en un momento, o escribe el comando a mano (ej. *.play nombre de la canción*).')
            : tradutor?.texto4);
    }
};

// Fase 3: toque de botón .ia2, elección por número (iOS/texto) y
// cancelación por texto libre. Fase 4: palabra de activación
// Mystic/Mysitc/opti (toggle owner, default off) reinyectada como
// .ia2 por el handler completo. La identidad es SOLO la del mensaje
// real (m.sender canónico/LID resuelto por handler.js y formas del
// JID tal cual llegaron); ningún ID/texto fija sender/jid/chat.
// Botón de otro usuario, vencido o inventado: no ejecuta y avisa
// (con límite de avisos). Texto libre del dueño cancela su secuencia
// y sigue como petición nueva (return false).
handler.before = async function (m, { conn, isROwner, isOwner, isMods, isPrems, isAdmin, isBotAdmin, participants }) {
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
                // Fase 5: confirmar/cancelar audita confirm-* en
                // runIa2ChosenOption, sin duplicar button-tap.
                if (!verdict.option.confirm && !verdict.option.confirmCancel &&
                    !verdict.option.ownerConfirm && !verdict.option.ownerCancel) {
                    audit({
                        event: verdict.status === 'ok' ? 'button-tap' : 'button-cancel',
                        command: verdict.option.command || null,
                        reason: null,
                        argsLength: verdict.option.args?.length || 0
                    });
                }
                await runIa2ChosenOption(conn, m, verdict.option, perms, tradutor, participants);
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
            if (!choice.option.confirm && !choice.option.confirmCancel &&
                !choice.option.ownerConfirm && !choice.option.ownerCancel) {
                makeIa2Audit(conn, m)({
                    event: choice.status === 'ok' ? 'button-tap' : 'button-cancel',
                    command: choice.option.command || null,
                    reason: 'number',
                    argsLength: choice.option.args?.length || 0
                });
            }
            await runIa2ChosenOption(conn, m, choice.option, perms, tradutor, participants);
            return true;
        }
        const cancelled = cancelIa2SequenceByText({
            botId, chat: m.chat, sender: m.sender, senderForms, lidMapping
        });
        if (cancelled) {
            const confirmOption = (cancelled.options || []).find((o) => o.confirm || o.ownerConfirm);
            makeIa2Audit(conn, m)({
                event: confirmOption?.ownerConfirm ? 'owner-cancelled'
                    : confirmOption ? 'confirm-cancelled' : 'options-cancelled',
                command: confirmOption?.command || null,
                reason: 'free-text', argsLength: 0
            });
        }
        // Fase 4: palabra de activación. Solo con el toggle del
        // owner encendido en ESTE bot y solo solicitud dirigida
        // (detectIa2Wake: abre con vocativo opcional o cierra una
        // petición clara; mención casual, prefijo de comando o duda
        // = callar). El texto libre ya canceló la secuencia de
        // botones viva arriba, también cuando es wake. Guardas con
        // la identidad real del mensaje (nunca el texto): propio
        // bot/sub-bots, baneados, modoadmin y bot primario; la
        // reinyección como ".ia2 <petición>" por el handler completo
        // las recalcula todas (LID, límite, registro) y hereda
        // identidad/tablas/catálogo/ejecución allow/botones con los
        // permisos de quien llamó, sin permiso extra por el nombre.
        const wake = detectIa2Wake(text);
        if (!wake) return false;
        const dbUser = global.db?.data?.users?.[m.sender] || {};
        const dbChat = global.db?.data?.chats?.[m.chat] || {};
        const guard = ia2WakeGuard({
            enabled: isIa2WakeEnabled(ia2WakeSettings(conn)),
            fromMe: m.fromMe,
            isBaileys: m.isBaileys,
            senderIsBot: ia2WakeSenderIsBot(senderForms, ia2AllBotForms(conn), lidMapping),
            chat: m.chat,
            isGroup: Boolean(m.isGroup),
            userBanned: dbUser.banned,
            chatBanned: dbChat.isBanned,
            modoadmin: dbChat.modoadmin,
            isAdmin, isOwner, isROwner,
            primary: ia2PrimaryState(conn, m, lidMapping)
        });
        // Apagada o con guarda en contra: silencio total, como una
        // plática normal (sin auditoría que se pueda usar de spam).
        if (!guard.ok) return false;
        const audit = makeIa2Audit(conn, m);
        const cooldown = tryAcquireIa2WakeCooldown({
            botId, chat: m.chat, sender: m.sender, isGroup: Boolean(m.isGroup)
        });
        if (!cooldown.ok) {
            // Un solo aviso por usuario+chat (ia2NoticeAllowed): el
            // resto de la ráfaga calla y no llena el panel.
            if (ia2NoticeAllowed(`wake|${botId}|${m.chat}|${m.sender}`)) {
                audit({ event: 'wake-cooldown', command: 'ia2', reason: cooldown.reason, argsLength: wake.request.length });
                const tradutor = ia2Tradutor(m);
                await m.reply((tradutor.texto21 || '⏳ Espera {segundos} s antes de pedirme ejecutar otro comando.')
                    .replace('{segundos}', String(cooldown.waitSeconds || 20)));
            }
            return true;
        }
        // Fase 5: la mención/citado REAL del mensaje wake viaja a la
        // .ia2 reinyectada (objetivo validado del contextInfo crudo);
        // sin esto, "Mystic, expulsa a @x" perdería el objetivo. Un
        // objetivo ambiguo no viaja: la .ia2 lo rechazará igual.
        const wakeTarget = extractIa2RealTarget(m, lidMapping);
        const wakeContext = {
            ...(wakeTarget.quoted ? {
                stanzaId: wakeTarget.quoted.stanzaId,
                ...(wakeTarget.quoted.participant ? { participant: wakeTarget.quoted.participant } : {}),
                remoteJid: wakeTarget.quoted.remoteJid,
                quotedMessage: wakeTarget.quoted.quotedMessage
            } : {}),
            ...(wakeTarget.target ? { mentionedJid: [wakeTarget.target] } : {})
        };
        const reinjected = buildIa2ReinjectedMessage(
            m, `.ia2 ${wake.request}`, Date.now(),
            Object.keys(wakeContext).length ? wakeContext : undefined
        );
        if (!reinjected || !conn.ev?.emit) {
            audit({ event: 'wake-rejected', command: 'ia2', reason: 'reinject-failed', argsLength: wake.request.length });
            return true;
        }
        audit({ event: 'wake', command: 'ia2', reason: wake.word, argsLength: wake.request.length });
        conn.ev.emit('messages.upsert', { messages: [reinjected], type: 'append' });
        return true;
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
