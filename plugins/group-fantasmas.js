import {canonicalUserJid, resolveDisplayUsers} from '../src/libraries/lid.js';
import { cleanRichLabel, sendAIRichCard, sendRichOrText } from '../src/libraries/rich-style.js';

const handler = async (m, {conn, text, participants}) => {
  const datas = global
  const idioma = datas.db.data.users[canonicalUserJid(conn, m.sender)]?.language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.gc_fantasmas

  // El número pedido se limita a los miembros del grupo: antes un
  // número mayor (o no numérico) recorría índices inexistentes y
  // reventaba al leer las propiedades del participante undefined.
  const sum = !text ? participants.length : Math.min(parseInt(text) || 0, participants.length);
  const sider = [];
  for (let i = 0; i < sum; i++) {
    const users = participants[i] || {};
    // M6 (LID): participants[].id en grupo LID es el LID, mientras la DB
    // está claveada por el teléfono resuelto; buscar por el id crudo
    // daba 'undefined' y contaba como fantasma a quien habla a diario.
    // Resolver a la clave canónica (phoneNumber del participante o
    // teléfono mapeado) antes de la lookup.
    const dbKey = canonicalUserJid(conn, users.phoneNumber || users.id);
    const entry = global.db.data.users[dbKey] || global.db.data.users[users.id] || global.db.data.users[users.lid];
    // En Baileys 7 el participante trae `admin` ('admin' /
    // 'superadmin' / null), no .isAdmin/.isSuperAdmin (siempre
    // undefined, así que hasta el creador salía como fantasma).
    if ((typeof entry == 'undefined' || entry.chat == 0) && !users.admin) {
      if (typeof entry !== 'undefined') {
        if (entry.whitelist == false) sider.push(users);
      } else {
        sider.push(users);
      }
    }
  }
  if (sider.length == 0) return conn.reply(m.chat, tradutor.texto1, m);
  // Etiquetas legibles: teléfono resuelto (phoneNumber/caché/mapeo),
  // username del store, nombre de contacto/registro o genérico del
  // idioma. Nunca el LID crudo: en la tabla AIRich las celdas son texto
  // plano y la mención no lo reemplaza (salían puros @LID largos).
  // Las menciones reales van en mentions del texto (Web/iOS); en
  // Android la tabla lleva la misma etiqueta legible.
  const rows = await resolveDisplayUsers(conn, sider, { generic: tradutor.texto3 });
  const groupName = await conn.getName(m.chat);
  const captionText = `${tradutor.texto2[0]} ${groupName}\n${tradutor.texto2[1]} ${sum}\n\n${tradutor.texto2[2]}\n${rows.map((r) => '  👉🏻 ' + r.label).join('\n')}\n\n${tradutor.texto2[3]}`;
  // Fase 5 estilos: Android tabla AIRich; Web/iOS el texto de siempre
  // con menciones.
  await sendRichOrText(conn, m, {
    rich: () => sendAIRichCard(conn, m, (rich) => {
      rich.setTitle(cleanRichLabel(tradutor.texto2[0].split('\n')[0]));
      rich.addText(`${cleanRichLabel(tradutor.texto2[0].split('\n').pop())} ${groupName}`);
      rich.addText(`${cleanRichLabel(tradutor.texto2[1])} ${sum}`);
      rich.addTable([['#', '👻'], ...rows.map((r, i) => [String(i + 1), r.label])]);
      rich.addText(cleanRichLabel(tradutor.texto2[3]));
    }),
    text: captionText,
    mentions: rows.map((r) => r.mentionJid).filter(Boolean)
  });
};
handler.help = ['fantasmas'];
handler.tags = ['group'];
handler.command = /^(verfantasmas|fantasmas|sider)$/i;
handler.admin = true;
handler.botAdmin = true;
export default handler;
