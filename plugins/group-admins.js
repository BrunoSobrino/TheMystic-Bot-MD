import { cleanRichLabel, sendAIRichCard, sendRichOrText } from '../src/libraries/rich-style.js';
import { canonicalUserJid, resolveDisplayUser, resolveDisplayUsers } from '../src/libraries/lid.js';
const handler = async (m, { conn, participants, groupMetadata, args }) => {
 const datas = global
 const idioma = datas.db.data.users[canonicalUserJid(conn, m.sender)]?.language || global.defaultLenguaje
 const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
 const tradutor = _translate.plugins.gc_admins

 try {
 const pp = await conn.profilePictureUrl(m.chat, 'image').catch((_) => null) || './src/assets/images/menu/main/administracion.png';
 const groupAdmins = participants.filter((p) => p.admin);
 // LID: v.id puede ser el LID opaco; etiqueta legible (teléfono
 // resuelto/username/nombre/genérico), nunca el LID crudo en tabla/texto.
 const adminRows = await resolveDisplayUsers(conn, groupAdmins, { generic: tradutor.texto2 });
 const listAdmin = adminRows.map((r, i) => `${i + 1}. ${r.label}`).join('\n');
 const ownerParticipant = groupAdmins.find((p) => p.admin === 'superadmin');
 const owner = (await resolveDisplayUser(conn, ownerParticipant || groupMetadata.owner || m.chat.split`-`[0] + '@s.whatsapp.net', { generic: tradutor.texto2 })).mentionJid;
 const message = args.join(` `);
 const headers = `${tradutor.texto1[3]} ${message}`;
 const body = `${tradutor.texto1[0]}\n\n${headers ? headers : '-'}\n\n${tradutor.texto1[1]}\n${listAdmin}\n\n${tradutor.texto1[2]}`.trim();
 // Fase 5 estilos: Android tabla AIRich de admins; Web/iOS la imagen
 // con caption de siempre (fallback), con sus menciones.
 await sendRichOrText(conn, m, {
   rich: () => groupAdmins.length ? sendAIRichCard(conn, m, (rich) => {
     rich.setTitle(cleanRichLabel(tradutor.texto1[0]));
     if (message) rich.addText(`${cleanRichLabel(tradutor.texto1[3])} ${message}`);
     rich.addTable([['#', cleanRichLabel(tradutor.texto1[1]), '⭐'],
       ...adminRows.map((r, i) => [String(i + 1), r.label, groupAdmins[i].admin])]);
     rich.addText(cleanRichLabel(tradutor.texto1[2]));
   }) : false,
   fallback: () => conn.sendFile(m.chat, pp, 'error.jpg', body, m, false, { mentions: [...adminRows.map((r) => r.mentionJid), owner].filter(Boolean) })
 });
 } catch (error) {
 import('../src/libraries/errorReport.js').then(({ reportCaughtError }) => reportCaughtError(m, conn, error)).catch(() => {});
 }
};

handler.help = ["admins"];
handler.tags = ["group"];
handler.command = ["admins", "staff"];
handler.group = true;

export default handler;
