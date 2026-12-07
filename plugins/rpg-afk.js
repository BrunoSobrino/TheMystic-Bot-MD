import { canonicalUserJid } from '../src/libraries/lid.js';

const handler = async (m, {conn, text}) => {
 const datas = global
 const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
 const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
 const tradutor = _translate.plugins.afk_afk

 // Guardar el AFK bajo la clave canónica del usuario (no m.sender crudo):
 // si se guarda bajo el LID y luego se busca bajo el PN (o al revés), el
 // aviso no salta y el AFK no se limpia (ver rpg-_afk.js).
 const user = global.db.data.users[canonicalUserJid(conn, m.sender)] || global.db.data.users[m.sender];
 user.afk = + new Date;
 user.afkReason = text;
 m.reply(`${tradutor.texto1[0]} ${await conn.getName(m.sender)} ${tradutor.texto1[1]} ${text ? ': ' + text : ''}*
`);
};
handler.help = ['afk'];
handler.tags = ['xp'];
handler.command = ['afk']

export default handler;
