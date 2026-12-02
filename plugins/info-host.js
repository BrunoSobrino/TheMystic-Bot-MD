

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
  // Antes se mandaba como documento falso (una URL de GitHub como
  // "documento", con mimetype aleatorio y fileLength inventado): en varios
  // dispositivos no se veía nada. Ahora es un mensaje de texto normal con
  // la misma tarjeta de vista previa (externalAdReply), que sí se ve en
  // todos los dispositivos.
  // La miniatura NO se manda: imagen1 es el menu.png (1.5 MB en PNG) y
  // WhatsApp no muestra el mensaje cuando la tarjeta trae una miniatura
  // tan grande y en PNG (espera un JPEG pequeño). Sin miniatura la
  // tarjeta se ve igual: título + texto + enlace al canal.
  const buttonMessage = {
    'text': text,
    'contextInfo': {
      'forwardingScore': 200,
      'isForwarded': true,
      'externalAdReply': {
        'mediaType': 1,
        'title': tradutor.texto2,
        'body': wm,
        'sourceUrl': 'https://whatsapp.com/channel/0029VaFVSkRCMY0KFmCMDX2q'}}};
  await conn.sendMessage(m.chat, buttonMessage, {quoted: m}).catch((e) => console.error('[host] no se pudo enviar:', e?.message || e));
}; 
handler.command = ['host', 'cafirexos'];
handler.help = ['host', 'cafirexos'];
handler.tags = ['info'];
export default handler;
