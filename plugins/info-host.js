

const handler = async (m, {conn, usedPrefix}) => {
  const datas = global
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.info_host

  const text = `${tradutor.texto1[0]}
  
${tradutor.texto1[1]}

${tradutor.texto1[2]}

${tradutor.texto1[3]}
${tradutor.texto1[4]}

${tradutor.texto1[5]}
${tradutor.texto1[6]}

${tradutor.texto1[7]}
${tradutor.texto1[8]}

${tradutor.texto1[9]}
${tradutor.texto1[10]}

${tradutor.texto1[11]}
${tradutor.texto1[12]}

${tradutor.texto1[13]}
${tradutor.texto1[14]}

${tradutor.texto1[15]}
${tradutor.texto1[16]}
`.trim();
  // La tarjeta externalAdReply hacía que el mensaje no se viera en el
  // lado del receptor (el bot sí lo veía enviado en su chat): primero
  // por la miniatura imagen1 (menu.png, 1.5 MB en PNG) y después por la
  // propia tarjeta. Se manda texto plano con el enlace al canal al
  // final, que sí se ve en todos los dispositivos.
  const buttonMessage = {
    'text': `${text}\n\nhttps://whatsapp.com/channel/0029VaFVSkRCMY0KFmCMDX2q`};
  await conn.sendMessage(m.chat, buttonMessage, {quoted: m}).catch((e) => console.error('[host] no se pudo enviar:', e?.message || e));
}; 
handler.command = ['host', 'cafirexos'];
handler.help = ['host', 'cafirexos'];
handler.tags = ['info'];
export default handler;
