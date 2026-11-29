import cp, {exec as _exec} from 'child_process';
import {promisify} from 'util';

const exec = promisify(_exec).bind(cp);
const handler = async (m, {conn, isOwner, command, text, usedPrefix, args, isROwner}) => {
  if (!isROwner) return;
  const datas = global
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.owner_exec2

  // El comando de shell es TODO lo que viene después del prefijo `$`.
  // Antes se usaba `text`, que es solo lo que viene DESPUÉS de la
  // primera palabra, así que el binario se perdía: `$ git log` corría
  // `log` (log: not found) y `$ grep -c ...` corría `-c ...`
  // (Illegal option -). Se reconstruye desde m.text.
  const cmd = (m.text || '').slice((usedPrefix || '').length).trim();
  if (!cmd) return;
  m.reply(tradutor.texto1);
  let o;
  try {
    o = await exec(cmd);
  } catch (e) {
    o = e;
  } finally {
    const stdout = (o?.stdout || '').toString();
    const stderr = (o?.stderr || (o?.message && !stdout ? o.message : '')).toString();
    if (stdout.trim()) m.reply(stdout);
    if (stderr.trim()) m.reply(stderr);
  }
};
handler.customPrefix = /^[$]/;
handler.command = new RegExp;
export default handler;

