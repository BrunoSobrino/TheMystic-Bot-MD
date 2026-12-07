

const handler = async (m, { conn, text }) => {
    const datas = global
    const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
    const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
    const tradutor = _translate.plugins.owner_resetuser


    const numberPattern = /\d+/g;
    let user = '';
    const numberMatches = text.match(numberPattern);
    if (numberMatches) {
        const number = numberMatches.join('');
        user = number + '@s.whatsapp.net';
    } else if (m.quoted && await m?.quoted?.sender) {
        // m.quoted.sender es una promesa cuando el remitente es @lid: hay que
        // esperarla ANTES de usar .match (antes se llamaba .match sobre la
        // promesa y reventaba con TypeError). Si es LID se resuelve a PN.
        let quotedSender = await m?.quoted?.sender;
        if (quotedSender?.endsWith('@lid')) {
            // Resolver el LID a teléfono. Si la caché no lo conoce, intentar
            // la resolución asíncrona; si tampoco se puede, abortar: extraer
            // los dígitos del LID fabricaría un número fantasma (un LID
            // opaco no es el teléfono del usuario) y borraría al equivocado.
            const cached = conn.resolveUser?.(quotedSender)?.jid;
            if (cached) {
                quotedSender = cached;
            } else {
                let asyncResolved = null;
                try {
                    asyncResolved = await conn.lid?.resolveLid?.(quotedSender, m.chat);
                } catch {}
                if (asyncResolved && !String(asyncResolved).endsWith('@lid')) {
                    quotedSender = asyncResolved;
                } else {
                    return conn.sendMessage(m.chat, { text: 'No se pudo resolver el LID del usuario citado a su número de teléfono. Inténtalo de nuevo o escribe el número directamente.' }, { quoted: m });
                }
            }
        }
        const quotedNumberMatches = quotedSender?.match(numberPattern);
        if (quotedNumberMatches) {
            const number = quotedNumberMatches.join('');
            user = number + '@s.whatsapp.net';
        } else {
            return conn.sendMessage(m.chat, { text: tradutor.texto1 }, { quoted: m });
        }
    } else {
        return conn.sendMessage(m.chat, { text: tradutor.texto2 }, { quoted: m });
    }
    const groupMetadata = m.isGroup ? await conn.groupMetadata(m.chat) : {};
    const participants = m.isGroup ? groupMetadata.participants : [];
    // Baileys 7: los participantes no tienen `.jid`; se compara por id/phoneNumber/lid.
    const found = m.isGroup ? participants.find(u => u.id == user || u.phoneNumber == user || u.lid == user) : null;
    // El participante del grupo es la fuente más fiable del teléfono real.
    if (found?.phoneNumber) user = found.phoneNumber;
    const userNumber = user.split('@')[0];
    if (!global.global.db.data.users[user] || global.global.db.data.users[user] == '') {
        return conn.sendMessage(m.chat, { text: `${tradutor.texto3[0]} @${userNumber} ${tradutor.texto3[1]}`, mentions: [user] }, { quoted: m });
    }
    delete global.global.db.data.users[user];
    conn.sendMessage(m.chat, { text: `${tradutor.texto4[0]} @${userNumber} ${tradutor.texto4[1]}`, mentions: [user] }, { quoted: m });
};
handler.tags = ['owner'];
handler.command = /(restablecerdatos|deletedatauser|resetuser)$/i;
handler.rowner = true;
handler.help = ['restablecerdatos', 'deletedatauser', 'resetuser'];
export default handler;
