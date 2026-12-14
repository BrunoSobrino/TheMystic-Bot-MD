// Aviso de reinicio editable: al ejecutar .restart se guarda la
// clave del mensaje de aviso (chat + id + idioma) en un archivo de
// sesión que sobrevive al reinicio; al volver a conectar, main.js
// edita ese mismo mensaje a "reinicio terminado" y limpia el
// registro. Si la edición falla (mensaje viejo o borrado), se
// limpia igual y el arranque no se rompe.
import fs from 'fs';
import path from 'path';

const noticeFile = () => path.join(global.authFile || './src/session', 'restart-notice.json');

export function saveRestartNotice({ chat, id, language } = {}) {
  if (!chat || !id) return false;
  try {
    const file = noticeFile();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ chat, id, language: language || null, at: Date.now() }));
    return true;
  } catch {
    return false;
  }
}

export function readRestartNotice() {
  try {
    const data = JSON.parse(fs.readFileSync(noticeFile(), 'utf8'));
    return data?.chat && data?.id ? data : null;
  } catch {
    return null;
  }
}

export function clearRestartNotice() {
  try {
    fs.unlinkSync(noticeFile());
  } catch {}
}

const restartDoneText = (language) => {
  try {
    const translate = JSON.parse(fs.readFileSync(`./src/languages/${language || global.defaultLenguaje || 'es'}.json`, 'utf8'));
    return translate.plugins.owner_restart.texto3;
  } catch {
    return '*[ ✅ ] Reinicio terminado.*';
  }
};

// Edita el aviso guardado a "reinicio terminado" y limpia el
// registro pase lo que pase. Devuelve true solo si editó.
export async function editRestartNotice(conn) {
  const notice = readRestartNotice();
  if (!notice) return false;
  clearRestartNotice();
  try {
    await conn.sendMessage(notice.chat, {
      text: restartDoneText(notice.language),
      edit: { remoteJid: notice.chat, fromMe: true, id: notice.id }
    });
    return true;
  } catch {
    return false;
  }
}

export default { saveRestartNotice, readRestartNotice, clearRestartNotice, editRestartNotice };
