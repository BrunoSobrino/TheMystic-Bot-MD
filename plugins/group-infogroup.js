import { cleanRichLabel, sendAIRichCard, sendRichOrText } from '../src/libraries/rich-style.js';
const handler = async (m, {conn, participants, groupMetadata}) => {
  const datas = global
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.gc_infogroup

  const pp = await conn.profilePictureUrl(m.chat, 'image') || imagen1 ||'./src/avatar_contact.png';
  const {antiToxic, antiTraba, antidelete, antiviewonce, isBanned, welcome, detect, detect2, sWelcome, sBye, sPromote, sDemote, antiLink, antiLink2, modohorny, autosticker, modoadmin, audios, delete: del} = global.db.data.chats[m.chat];
  const groupAdmins = participants.filter((p) => p.admin);
  const listAdmin = groupAdmins.map((v, i) => `${i + 1}. @${v.id.split('@')[0].split(':')[0]}`).join('\n');
  const owner = groupMetadata.ownerJid || groupMetadata.owner
  const text = `${tradutor.texto1[0]}\n
  ${tradutor.texto1[1]}* 
${groupMetadata.id}

${tradutor.texto1[2]}
${groupMetadata.subject}

${tradutor.texto1[3]} 
${groupMetadata.desc?.toString() || tradutor.texto1[22]}


${tradutor.texto1[4]} 
${participants.length} ${tradutor.texto1[5]} 

${tradutor.texto1[6]}  
@${owner.split('@')[0].split(':')[0]}

${tradutor.texto1[7]}  
${listAdmin}

${tradutor.texto1[8]} 
${tradutor.texto1[9]}  ${welcome ? '✅' : '❌'}
${tradutor.texto1[10]}  ${detect ? '✅' : '❌'} 
${tradutor.texto1[11]}  ${detect2 ? '✅' : '❌'} 
${tradutor.texto1[12]}  ${antiLink ? '✅' : '❌'} 
${tradutor.texto1[13]}  ${antiLink2 ? '✅' : '❌'} 
${tradutor.texto1[14]}  ${modohorny ? '✅' : '❌'} 
${tradutor.texto1[15]}  ${autosticker ? '✅' : '❌'} 
${tradutor.texto1[16]}  ${audios ? '✅' : '❌'} 
${tradutor.texto1[17]}  ${antiviewonce ? '✅' : '❌'} 
${tradutor.texto1[18]}  ${antidelete ? '✅' : '❌'} 
${tradutor.texto1[19]}  ${antiToxic ? '✅' : '❌'} 
${tradutor.texto1[20]}  ${antiTraba ? '✅' : '❌'} 
${tradutor.texto1[21]}  ${modoadmin ? '✅' : '❌'} 
`.trim();
  // Fase 5 estilos: Android tablas AIRich (datos/admins/opciones);
  // Web/iOS la imagen con caption de siempre (fallback), con menciones.
  await sendRichOrText(conn, m, {
    rich: () => sendAIRichCard(conn, m, (rich) => {
      rich.setTitle(cleanRichLabel(tradutor.texto1[0]));
      rich.addTable([
        [cleanRichLabel(tradutor.texto1[1]), String(groupMetadata.id)],
        [cleanRichLabel(tradutor.texto1[2]), String(groupMetadata.subject)],
        [cleanRichLabel(tradutor.texto1[3]), String(groupMetadata.desc?.toString() || tradutor.texto1[22])],
        [cleanRichLabel(tradutor.texto1[4]), `${participants.length} ${tradutor.texto1[5]}`],
        [cleanRichLabel(tradutor.texto1[6]), '@' + owner.split('@')[0].split(':')[0]]
      ]);
      rich.addText(cleanRichLabel(tradutor.texto1[7]));
      rich.addTable([['#', '👤'], ...groupAdmins.map((v, i) => [String(i + 1), '@' + v.id.split('@')[0].split(':')[0]])]);
      rich.addText(cleanRichLabel(tradutor.texto1[8]));
      rich.addTable([
        [cleanRichLabel(tradutor.texto1[9]), welcome ? '✅' : '❌'],
        [cleanRichLabel(tradutor.texto1[10]), detect ? '✅' : '❌'],
        [cleanRichLabel(tradutor.texto1[11]), detect2 ? '✅' : '❌'],
        [cleanRichLabel(tradutor.texto1[12]), antiLink ? '✅' : '❌'],
        [cleanRichLabel(tradutor.texto1[13]), antiLink2 ? '✅' : '❌'],
        [cleanRichLabel(tradutor.texto1[14]), modohorny ? '✅' : '❌'],
        [cleanRichLabel(tradutor.texto1[15]), autosticker ? '✅' : '❌'],
        [cleanRichLabel(tradutor.texto1[16]), audios ? '✅' : '❌'],
        [cleanRichLabel(tradutor.texto1[17]), antiviewonce ? '✅' : '❌'],
        [cleanRichLabel(tradutor.texto1[18]), antidelete ? '✅' : '❌'],
        [cleanRichLabel(tradutor.texto1[19]), antiToxic ? '✅' : '❌'],
        [cleanRichLabel(tradutor.texto1[20]), antiTraba ? '✅' : '❌'],
        [cleanRichLabel(tradutor.texto1[21]), modoadmin ? '✅' : '❌']
      ]);
    }),
    fallback: () => conn.sendFile(m.chat, pp, 'error.jpg', text, m, false, {mentions: [...groupAdmins.map((v) => v.id), owner]})
  });
};
handler.help = ['infogrup'];
handler.tags = ['group'];
handler.command = /^(infogrupo|gro?upinfo|info(gro?up|gc))$/i;
handler.group = true;
export default handler;
