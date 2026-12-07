import ws from 'ws';


const handler = async (m, {conn, usedPrefix, text}) => {
  const datas = global
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.mipilot_serbot_broadcast

  if (conn.user.jid !== global.conn.user.jid) throw false;
  const users = [...new Set([...global.conns.filter((conn) => conn.user && conn.ws.socket && conn.ws.socket.readyState !== ws.CLOSED).map((conn) => conn.user.jid)])];
  const cc = text ? m : m.quoted ? await m.getQuotedObj() : false || m;
  const teks = text ? text : cc.text;
  const content = conn.cMod(m.chat, cc, /bc|broadcast/i.test(teks) ? teks : tradutor.texto1 + teks);
  for (const id of users) {
    await delay(1500);
    await conn.copyNForward(id, content, true);
  }
  conn.reply(m.chat, `${tradutor.texto2[0]} ${users.length} ${tradutor.texto2[1]}
    
  // B12: quitar el :N antes de sacar dígitos: con un JID crudo
  // (521...:5@lid) el replace pegaba el 5 al número y el wa.me/
  // salía inválido. Hoy user.jid viene decodificado, pero se deja
  // a prueba de un cambio en Baileys.
  ${users.map((v) => '👉🏻 wa.me/' + String(v || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '') + `?text=${encodeURIComponent(usedPrefix)}estado`).join('\n')}
  \n${tradutor.texto3[0]} ${users.length * 1.5} ${tradutor.texto3[1]}`.trim(), m);
};
handler.command = /^bcbot$/i;
handler.rowner = true;
handler.mods = false;
handler.premium = false;
handler.group = false;
handler.private = false;

handler.admin = false;
handler.botAdmin = false;

handler.fail = null;

handler.help = ['bcbot'];
handler.tags = ['jadibot'];
export default handler;

const more = String.fromCharCode(8206);
const readMore = more.repeat(4001);

const delay = (time) => new Promise((res) => setTimeout(res, time));
