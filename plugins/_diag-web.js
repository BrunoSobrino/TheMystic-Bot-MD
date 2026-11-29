// Diagnóstico temporal: bot no responde desde WhatsApp Web.
//
// El diagnóstico en handler.js (PR #488) no se ve en la consola porque
// handler.js es una librería y solo se recarga con reinicio completo.
// Este plugin SÍ se recarga solo (hot-reload) al cambiar el archivo,
// así que el log aparece sin reiniciar.
//
// Su `before` corre para cada mensaje antes del despacho y muestra el
// texto tal cual llega (JSON, así se ven los caracteres invisibles),
// el id del mensaje, si se marcó como Baileys, el chat y el remitente.
// Solo loguea mensajes que empiezan con un prefijo de comando.
// No hace nada más: devuelve false para que el despacho siga normal.
//
// Se borra cuando se encuentre la causa.
const handler = async (m, { conn }) => {};
handler.before = async function (m, { conn }) {
  try {
    const t = m.text || '';
    if (/^[#!/.]/.test(t)) {
      console.log('[DIAG-WEB] text=' + JSON.stringify(t) + ' id=' + JSON.stringify(m.id) + ' isBaileys=' + m.isBaileys + ' chat=' + m.chat + ' sender=' + m.sender);
    }
  } catch {}
  return false;
};
// Sin `command`: isAccept es false y el plugin nunca se ejecuta ni
// corta el despacho; solo el `before` de arriba loguea. (Con un
// RegExp vacío aceptaba TODOS los comandos y los tragaba.)
export default handler;
