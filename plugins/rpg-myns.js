import {createHash} from 'crypto';
import { canonicalUserJid, phoneOf } from '../src/libraries/lid.js';


const handler = async function(m, {conn, text, usedPrefix}) {
  const datas = global
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.rpg_myns

  // Mismo SN canónico que en .verificar: dígitos del teléfono resuelto,
  // no el JID tal cual (md5(PN) != md5(LID)).
  const sn = createHash('md5').update(phoneOf(canonicalUserJid(conn, m.sender))).digest('hex');
  m.reply(`┏┅ ━━━━━━━━━━━━ ┅ ━
┃${tradutor.texto1} 
┃ ${sn}
┗┅ ━━━━━━━━━━━━ ┅ ━`.trim());
};
handler.help = ['myns'];
handler.tags = ['xp'];
handler.command = /^(myns|ceksn)$/i;
handler.register = true;
export default handler;
