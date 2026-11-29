import fs from "fs"
import { setSubBotStopped } from "../src/libraries/subbot.js"


async function handler(m, {conn, usedPrefix}) {
   const datas = global
   const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
   const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
   const tradutor = _translate.plugins.mipilot_stopbot
  

   if (conn.user.jid == global.conn.user.jid) return m.reply(tradutor.texto1)
   // Esperar a que el aviso se envíe antes de cerrar: antes se hacía
   // conn.ws.close() justo después de un m.reply sin await, y Baileys
   // reventaba los envíos que seguían en curso con "Connection Closed"
   // (Boom 428) como Uncaught Exception en la consola.
   await m.reply(tradutor.texto2)
   conn.fstop = true
   // El aviso promete 5 segundos: dejar que terminen las operaciones
   // en curso y cerrar de forma ordenada. conn.end() limpia los
   // temporizadores y listeners y espera a que el socket se cierre.
   await new Promise((resolve) => setTimeout(resolve, 5000));
   try {
      if (typeof conn.end === 'function') await conn.end();
      else conn.ws.close();
   } catch {}
   // Recordar la decisión: se marca la sesión como detenida para que
   // el arranque automático no la vuelva a conectar al reiniciar el
   // bot. Al reconectar (.serbot o desde el panel) la marca se borra.
   try {
      setSubBotStopped(conn.user?.jid, true);
   } catch {}
}
handler.command = handler.help = ['stop', 'byebot'];
handler.tags = ['jadibot'];
handler.owner = true
export default handler;
