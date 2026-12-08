import {createHash} from 'crypto';
import fs from 'fs';
import { canonicalUserJid, phoneOf } from '../src/libraries/lid.js';


const handler = async function(m, {args, conn}) {
  const datas = global
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.rpg_unreg

  if (!args[0]) throw tradutor.texto1;
  const user = global.db.data.users[m.sender];
  // SN canónico: dígitos del teléfono resuelto (igual que .verificar y
  // .myns). Migración: se acepta UNA vez el SN viejo — md5 del JID en
  // cualquiera de sus formas (PN, LID con/sin :N) — y se re-emite el
  // nuevo para que el usuario lo tenga; si no, quien se registró con
  // una forma ya no podría darse de baja con la otra.
  const canon = canonicalUserJid(conn, m.sender);
  const digits = phoneOf(canon) || phoneOf(m.sender);
  const sn = createHash('md5').update(digits).digest('hex');
  const snViejos = new Set([
    createHash('md5').update(m.sender).digest('hex'),
    createHash('md5').update(canon).digest('hex'),
    createHash('md5').update(digits + '@s.whatsapp.net').digest('hex'),
    createHash('md5').update(digits + '@lid').digest('hex'),
  ]);
  if (args[0] !== sn && !snViejos.has(args[0])) throw tradutor.texto2;
  user.registered = false;
  m.reply(tradutor.texto3 + (args[0] !== sn ? `\nSN: ${sn}` : ''));
};
handler.help = ['unreg <numero de serie>'];
handler.tags = ['xp'];
handler.command = /^unreg(ister)?$/i;
handler.register = true;
export default handler;
