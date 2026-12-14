import { canonicalUserJid, sameUserJid } from '../src/libraries/lid.js';
import { cleanRichLabel, sendAIRichCard, sendRichOrText } from '../src/libraries/rich-style.js';

const handler = async (m, { conn }) => {
  const datas = global
  // LID: el registro del usuario vive bajo la clave canónica (teléfono);
  // `users[m.sender]` directo no lo encuentra cuando el remitente es un
  // LID opaco y `.language` revienta (TypeError). La comparación del bot en
  // la lista de participantes también es LID-aware (isBot compara todas
  // las formas del participante contra todas las del bot) y el comando no
  // muestra números de participantes.
  const idioma = datas.db.data.users[canonicalUserJid(conn, m.sender)]?.language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.owner_grouplist

  let txt = '';
  // En grupos con LID la entrada del bot tiene id=@lid y decodeJid no lo
  // resuelve; además conn.user.lid puede venir undefined (Baileys lo pone
  // desde creds.me y nunca se verificó en el panel). Se comparan TODAS las
  // formas del participante (id, phoneNumber, lid) contra TODAS las del
  // bot, con sameUserJid (dígitos) y canonicalUserJid (LID->teléfono).
  const botForms = [conn.user.id, conn.user.jid, conn.user.lid].filter(Boolean);
  const isBot = (u) => {
    const pForms = [u.id, u.phoneNumber, u.lid].filter(Boolean);
    return pForms.some((p) =>
      botForms.some((b) => sameUserJid(p, b) || canonicalUserJid(conn, p) === canonicalUserJid(conn, b))
    );
  };
  // Fase 5 estilos: filas para la tabla AIRich (Android); Web/iOS el
  // texto plano de siempre. Mismos datos que el texto, sin exponer más.
  const rows = [];
  const sendList = (totalGroups) => sendRichOrText(conn, m, {
    rich: () => rows.length ? sendAIRichCard(conn, m, (rich) => {
      rich.setTitle(cleanRichLabel(tradutor.texto3.split('\n')[0]));
      rich.addText(`${cleanRichLabel(tradutor.texto3.split('\n').pop())} ${totalGroups}`);
      rich.addTable([['#', cleanRichLabel(tradutor.texto2[1]), cleanRichLabel(tradutor.texto2[2]), cleanRichLabel(tradutor.texto2[3]), cleanRichLabel(tradutor.texto2[4]), cleanRichLabel(tradutor.texto2[5]), cleanRichLabel(tradutor.texto2[6])], ...rows]);
    }) : false,
    text: `${tradutor.texto3} ${totalGroups}\n\n${txt}`.trim()
  });
try {
  const groups = Object.entries(conn.chats).filter(([jid, chat]) => jid.endsWith('@g.us') && chat.isChats);
  const totalGroups = groups.length;
  for (let i = 0; i < groups.length; i++) {
    const [jid, chat] = groups[i];
    const groupMetadata = ((conn.chats[jid] || {}).metadata || (await conn.groupMetadata(jid).catch((_) => null))) || {};
    const participants = groupMetadata.participants || [];
    const bot = participants.find(isBot) || {};
    const isBotAdmin = bot?.admin || false;
    const isParticipant = participants.some(isBot);
    const participantStatus = isParticipant ? tradutor.texto1[0] : tradutor.texto1[1];
    const totalParticipants = participants.length;
    const name = await conn.getName(jid);
    const link = isBotAdmin ? `https://chat.whatsapp.com/${await conn.groupInviteCode(jid) || '--- (Error) ---'}` : '--- (No admin) ---';
    rows.push([String(i + 1), String(name), jid, isBotAdmin ? '✔ Sí' : '❌ No', participantStatus, String(totalParticipants), link]);
    txt += `${tradutor.texto2[0]} ${i + 1}
    ${tradutor.texto2[1]} ${name}
    ${tradutor.texto2[2]} ${jid}
    ${tradutor.texto2[3]} ${isBotAdmin ? '✔ Sí' : '❌ No'}
    ${tradutor.texto2[4]} ${participantStatus}
    ${tradutor.texto2[5]} ${totalParticipants}
    ${tradutor.texto2[6]} ${link}\n\n`;
  }
  await sendList(totalGroups);
} catch {
  import('../src/libraries/errorReport.js').then(({ reportCaughtError }) => reportCaughtError(typeof m !== 'undefined' ? m : null, typeof conn !== 'undefined' ? conn : null, null)).catch(() => {});
  rows.length = 0;
  const groups = Object.entries(conn.chats).filter(([jid, chat]) => jid.endsWith('@g.us') && chat.isChats);

  const totalGroups = groups.length;
  for (let i = 0; i < groups.length; i++) {
    const [jid, chat] = groups[i];
    const groupMetadata = ((conn.chats[jid] || {}).metadata || (await conn.groupMetadata(jid).catch((_) => null))) || {};
    const participants = groupMetadata.participants || [];
    const bot = participants.find(isBot) || {};
    const isBotAdmin = bot?.admin || false;
    const isParticipant = participants.some(isBot);
    const participantStatus = isParticipant ? tradutor.texto1[0] : tradutor.texto1[1];
    const totalParticipants = participants.length;    
    const name = await conn.getName(jid);
    const link = isBotAdmin ? '--- (Error) ---' : '--- (No admin) ---';
    rows.push([String(i + 1), String(name), jid, isBotAdmin ? '✔ Sí' : '❌ No', participantStatus, String(totalParticipants), link]);
    txt += `${tradutor.texto2[0]} ${i + 1}
    ${tradutor.texto2[1]} ${name}
    ${tradutor.texto2[2]} ${jid}
    ${tradutor.texto2[3]} ${isBotAdmin ? '✔ Sí' : '❌ No'}
    ${tradutor.texto2[4]} ${participantStatus}
    ${tradutor.texto2[5]} ${totalParticipants}
    ${tradutor.texto2[6]} ${link}\n\n`;
  }
  await sendList(totalGroups);
 }    
};
handler.help = ['groups', 'grouplist'];
handler.tags = ['info'];
handler.command = /^(groups|grouplist|listadegrupo|gruposlista|listagrupos|listgroup)$/i;
handler.rowner = true;
handler.private = true
export default handler;
