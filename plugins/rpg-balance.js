
import { canonicalUserJid } from '../src/libraries/lid.js';
import { cleanRichLabel, sendAIRichCard, sendRichOrText } from '../src/libraries/rich-style.js';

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
  const textoBalance = `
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
${tradutor.texto2}`;
  // Fase 4 estilos: Android tarjeta AIRich (infos en tabla + imagen
  // Buffer del menú); Web/iOS/unknown el texto plano de siempre.
  await sendRichOrText(conn, m, {
    rich: () => sendAIRichCard(conn, m, (rich) => {
      rich.setTitle(cleanRichLabel(tradutor.texto1[0]));
      rich.addTable([
        [cleanRichLabel(tradutor.texto1[1]), String(name)],
        [cleanRichLabel(tradutor.texto1[2]), `${user.limit || 0}💎`],
        [cleanRichLabel(tradutor.texto1[7]), String(user.money || 0)],
        [cleanRichLabel(tradutor.texto1[8]), String(user.bank || 0)],
        [cleanRichLabel(tradutor.texto1[9]), String(user.exp || 0)]
      ]);
      rich.addText(`${tradutor.texto1[10]}\n❏ *${usedPrefix}buy ${tradutor.texto1[6]}\n❏ *${usedPrefix}buyall*\n${tradutor.texto2}`);
      if (Buffer.isBuffer(global.imagen1) && global.imagen1.length) rich.addImage(global.imagen1);
    }),
    fallback: () => m.reply(textoBalance)
  });
};
handler.help = ['bal'];
handler.tags = ['xp'];
handler.command = ['bal', 'diamantes', 'diamond', 'balance'];
export default handler;
