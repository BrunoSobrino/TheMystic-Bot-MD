const handler = async (m, {conn, usedPrefix}) => {
 const datas = global
 const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
 const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
 const tradutor = _translate.plugins.info_creador

 const text = `${tradutor.texto1[0]}\n\n${tradutor.texto1[1]}\n\n${tradutor.texto1[2]}\n\n${tradutor.texto1[3]}\n\n${tradutor.texto1[4]}\n\n${tradutor.texto1[5]}\n\n${tradutor.texto1[6]}\n\n${tradutor.texto1[7]}\n\n${tradutor.texto1[8]}\n\n${tradutor.texto1[9]}\n\n${tradutor.texto1[10]}\n\n${tradutor.texto1[11]}\n\n${tradutor.texto1[12]}\n\n${tradutor.texto1[13]}\n\nhttps://www.youtube.com/channel/UCSTDMKjbm-EmEovkygX-lCA`.trim();
 // La tarjeta externalAdReply hacía que el mensaje no se viera en el
 // lado del receptor (el bot sí lo veía enviado): primero por la
 // miniatura imagen1 (menu.png, 1.5 MB en PNG) y después por la propia
 // tarjeta. Se manda texto plano con el enlace al final, que sí se ve
 // en todos los dispositivos.
 await conn.sendMessage(m.chat, { text }, { quoted: m }).catch((e) => console.error('[owner] no se pudo enviar:', e?.message || e));
};

handler.help = ['owner'];
handler.tags = ['info'];
handler.command = /^(owner|creator|creador|propietario)$/i;

export default handler;
