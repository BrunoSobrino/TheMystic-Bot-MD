import fs from 'fs';
/* ⚠ POR FAVOR NO MODIFIQUES NADA DE AQUÍ ⚠ */

const handler = async (m, { conn, usedPrefix, command }) => {
 try {
  const idioma = global.db.data.users[m.sender]?.language || global.defaultLenguaje;
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.info_donate
   const donar = `${tradutor.texto1[0]}${m?.name}${tradutor.texto1[1]}`.trim();

   // La tarjeta externalAdReply hacía que el mensaje no se viera en el
   // lado del receptor (el bot sí lo veía enviado): primero por la
   // miniatura imagen1 (menu.png, 1.5 MB en PNG) y después por la propia
   // tarjeta. Se manda texto plano con el enlace al final, que sí se ve
   // en todos los dispositivos.
   const text = `${donar}\n\nhttps://www.youtube.com/channel/UCSTDMKjbm-EmEovkygX-lCA`;
   await conn.sendMessage(m.chat, { text }, { quoted: m }).catch((e) => console.error('[donate] no se pudo enviar:', e?.message || e));
   
 } catch {
   import('../src/libraries/errorReport.js').then(({ reportCaughtError }) => reportCaughtError(typeof m !== 'undefined' ? m : null, typeof conn !== 'undefined' ? conn : null, null)).catch(() => {});
   const simpleMsg = `${tradutor.texto2[0]}${m?.name}${tradutor.texto2[1]}`;
   
   m.reply(simpleMsg);
 }
};
handler.help = ['donate'];
handler.tags = ['info'];
handler.command = /^(donate|donar|apoyar|donación|donacion|apoyo|ayuda|colaborar|contribuir)$/i
export default handler;
