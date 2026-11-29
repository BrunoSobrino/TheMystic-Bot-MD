// Diagnóstico + fix temporal: bot no responde desde WhatsApp Web.
//
// El diagnóstico del PR #488 (handler.js) y el fix del PR #487
// (simple.js) son librerías: solo se recargan con reinicio completo,
// y el reinicio del panel no los está recargando de forma fiable.
// Este plugin SÍ se recarga solo (hot-reload) al cambiar el archivo.
//
// Su `before` corre para cada mensaje antes del despacho:
// 1. Loguea el texto tal cual llega (JSON, así se ven los caracteres
//    invisibles), el id, si se marcó como Baileys, el chat y el remitente.
// 2. Quita los caracteres invisibles de formato del inicio del texto
//    (mismo fix del PR #487: \u200B-\u200F, \uFEFF, \u2060), para que
//    el prefijo coincida aunque simple.js no traiga el fix.
// Solo loguea/arregla mensajes que, tras limpiar, empiezan con prefijo.
// No tiene `command`, así que nunca acepta ni corta el despacho.
//
// Se borra cuando se encuentre la causa y el fix quede en simple.js.
const handler = async (m, { conn }) => {};
handler.before = async function (m, { conn }) {
  try {
    const raw = m.text || '';
    const cleaned = raw.replace(/^[\u200B-\u200F\uFEFF\u2060]+/, '');
    if (/^[#!/.]/.test(cleaned)) {
      console.log('[DIAG-WEB] raw=' + JSON.stringify(raw) + ' cleaned=' + JSON.stringify(cleaned) + ' id=' + JSON.stringify(m.id) + ' isBaileys=' + m.isBaileys + ' chat=' + m.chat + ' sender=' + m.sender);
      if (cleaned !== raw) m.text = cleaned;
    }
  } catch {}
  return false;
};
export default handler;
