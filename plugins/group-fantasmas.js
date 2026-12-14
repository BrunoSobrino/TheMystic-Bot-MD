import {canonicalUserJid, numOf} from '../src/libraries/lid.js';
import { cleanRichLabel, sendAIRichCard, sendRichOrText } from '../src/libraries/rich-style.js';

const handler = async (m, {conn, text, participants}) => {
  const datas = global
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.gc_fantasmas

  const member = participants.map((u) => u.id);
  // El número pedido se limita a los miembros del grupo: antes un
  // número mayor (o no numérico) recorría índices inexistentes y
  // reventaba al leer las propiedades del participante undefined.
  const sum = !text ? member.length : Math.min(parseInt(text) || 0, member.length);
  let total = 0;
  const sider = [];
  for (let i = 0; i < sum; i++) {
    const users = m.isGroup ? participants.find((u) => u.id == member[i]) || {} : {};
    // M6 (LID): participants[].id en grupo LID es el LID ('521...:5@lid'),
    // mientras la DB está claveada por el teléfono resuelto; buscar por el
    // id crudo daba 'undefined' y contaba como fantasma a quien habla a
    // diario. Resolver a la clave canónica (teléfono si hay mapeo, o la
    // clave que ya existe en la DB para ese usuario) antes de la lookup.
    const dbKey = canonicalUserJid(conn, member[i]);
    const entry = global.db.data.users[dbKey];
    // En Baileys 7 el participante trae `admin` ('admin' /
    // 'superadmin' / null), no .isAdmin/.isSuperAdmin (siempre
    // undefined, así que hasta el creador salía como fantasma).
    if ((typeof entry == 'undefined' || entry.chat == 0) && !users.admin) {
      if (typeof entry !== 'undefined') {
        if (entry.whitelist == false) {
          total++;
          sider.push(member[i]);
        }
      } else {
        total++;
        sider.push(member[i]);
      }
    }
  }
  if (total == 0) return conn.reply(m.chat, tradutor.texto1, m);
  const groupName = await conn.getName(m.chat);
  const captionText = `${tradutor.texto2[0]} ${groupName}\n${tradutor.texto2[1]} ${sum}\n\n${tradutor.texto2[2]}\n${sider.map((v) => '  👉🏻 @' + numOf(v)).join('\n')}\n\n${tradutor.texto2[3]}`;
  // Fase 5 estilos: Android tabla AIRich; Web/iOS el texto de siempre
  // con menciones.
  await sendRichOrText(conn, m, {
    rich: () => sendAIRichCard(conn, m, (rich) => {
      rich.setTitle(cleanRichLabel(tradutor.texto2[0].split('\n')[0]));
      rich.addText(`${cleanRichLabel(tradutor.texto2[0].split('\n').pop())} ${groupName}`);
      rich.addText(`${cleanRichLabel(tradutor.texto2[1])} ${sum}`);
      rich.addTable([['#', '👻'], ...sider.map((v, i) => [String(i + 1), '@' + numOf(v)])]);
      rich.addText(cleanRichLabel(tradutor.texto2[3]));
    }),
    text: captionText,
    mentions: sider
  });
};
handler.help = ['fantasmas'];
handler.tags = ['group'];
handler.command = /^(verfantasmas|fantasmas|sider)$/i;
handler.admin = true;
handler.botAdmin = true;
export default handler;
