
import { canonicalUserJid } from '../src/libraries/lid.js';

const handler = async (m, {conn, usedPrefix}) => {
  const datas = global
  // Idioma del registro canónico: con LID frío `users[m.sender]` no
  // existe y leer `.language` rompería el comando antes del lookup
  // canónico de abajo. `?.` cae al idioma por defecto si no hay registro.
  const idioma = datas.db.data.users[canonicalUserJid(conn, m.sender)]?.language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.rpg_balance

  let who;
  if (m.isGroup) who = (await m.mentionedJid)[0] || m.sender;
  else who = m.sender;
  // Canonizar antes del lookup: con LID sin resolver el registro (bajo el
  // teléfono) no se encontraba y el `|| {}` tragaba el fallo mostrando 0.
  who = canonicalUserJid(conn, who);
  const user = global.db.data.users[who];
  if (!user) return m.reply('Ese aventurero no está inscrito en el gremio.');
  const name = await conn.getName(who);
  m.reply(`
${tradutor.texto1[0]}
${tradutor.texto1[1]} ${name}
${tradutor.texto1[2]} ${(user.limit || 0)}💎
${tradutor.texto1[7]} ${(user.money || 0)}
${tradutor.texto1[8]} ${(user.bank || 0)}
${tradutor.texto1[9]} ${(user.exp || 0)}
${tradutor.texto1[3]}
${tradutor.texto1[4]} 
${tradutor.texto1[5]}
${tradutor.texto1[10]}
❏ *${usedPrefix}buy ${tradutor.texto1[6]}
❏ *${usedPrefix}buyall*
${tradutor.texto2}`);
};
handler.help = ['bal'];
handler.tags = ['xp'];
handler.command = ['bal', 'diamantes', 'diamond', 'balance'];
export default handler;
