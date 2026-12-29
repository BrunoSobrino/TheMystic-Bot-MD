const handler = async (m, {conn, usedPrefix}) => {
  const datas = global
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.info_groupsofc

  const text = `${tradutor.texto1[0]}\n\n${tradutor.texto1[1]}\nhttps://chat.whatsapp.com/L01DpTxagupBsmC794pnTH?s=cl&p=a&iam=2`.trim();
  const buttonMessage = {
    'text': text,
    'contextInfo': {
      'forwardingScore': 200,
      'isForwarded': true,
      'externalAdReply': {
        // La tarjeta decía ser un video (mediaType 2) con vista previa de PDF
        // y una miniatura que es una imagen fija: en el lado del receptor el
        // mensaje no se veía (el bot sí lo veía enviado). Ahora es una vista
        // previa de enlace normal: imagen + título + enlace.
        'mediaType': 1,
        'title': `${tradutor.texto3}`,
        'body': wm,
        'thumbnail': imagen1,
        'sourceUrl': 'https://www.youtube.com/channel/UCSTDMKjbm-EmEovkygX-lCA'}}};
  conn.sendMessage(m.chat, buttonMessage, {quoted: m});
};
handler.command = ['linkgc', 'grupos'];
handler.help = ['linkgc', 'grupos'];
handler.tags = ['info'];
export default handler;
