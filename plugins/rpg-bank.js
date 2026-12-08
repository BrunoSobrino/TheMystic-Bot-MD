import { canonicalUserJid } from '../src/libraries/lid.js';

// Banco del gremio (Fase 2): guarda mysticcoins en `bank` (campo que ya
// existe en constants.js, default 0). Sin interés por ahora: el banco
// solo guarda, no genera. Solo owners y rowners están exentos de
// límites; los premium SÍ tienen límites, pero el banco no cobra nada.
const handler = async (m, {conn, command, args}) => {
  const datas = global
  const who = canonicalUserJid(conn, m.sender);
  const user = datas.db.data.users[who];
  const idioma = user?.language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.rpg_bank

  const cmd = String(command).toLowerCase();
  const cantidad = (texto) => {
    if (/^all$/i.test(String(texto || '').trim())) return 'all';
    const n = parseInt(texto);
    return isNaN(n) || n <= 0 ? null : n;
  };

  // `.banco` / `.bank`: muestra en mano y guardado.
  if (cmd === 'banco' || cmd === 'bank') {
    return conn.reply(m.chat, `${tradutor.texto1[0]}\n${tradutor.texto1[1]} ${user.money} mysticcoins\n${tradutor.texto1[2]} ${user.bank} mysticcoins\n${tradutor.texto1[3]}`, m);
  }

  // `.depositar <cantidad|all>`: de `money` a `bank`.
  if (cmd === 'depositar' || cmd === 'deposit') {
    const n = cantidad(args[0]);
    if (n === null) return conn.reply(m.chat, tradutor.texto6, m);
    const total = n === 'all' ? user.money : n;
    if (total <= 0 || user.money < total) return conn.reply(m.chat, `${tradutor.texto4} ${user.money} mysticcoins.`, m);
    user.money -= total;
    user.bank += total;
    return conn.reply(m.chat, `${tradutor.texto2} *${total}* mysticcoins. ${tradutor.texto1[2]} ${user.bank} mysticcoins.`, m);
  }

  // `.retirar <cantidad|all>`: de `bank` a `money`.
  if (cmd === 'retirar' || cmd === 'withdraw') {
    const n = cantidad(args[0]);
    if (n === null) return conn.reply(m.chat, tradutor.texto6, m);
    const total = n === 'all' ? user.bank : n;
    if (total <= 0 || user.bank < total) return conn.reply(m.chat, `${tradutor.texto5} ${user.bank} mysticcoins.`, m);
    user.bank -= total;
    user.money += total;
    return conn.reply(m.chat, `${tradutor.texto3} *${total}* mysticcoins. ${tradutor.texto1[1]} ${user.money} mysticcoins.`, m);
  }
};
handler.help = ['depositar', 'retirar', 'banco'];
handler.tags = ['xp'];
handler.command = ['depositar', 'deposit', 'retirar', 'withdraw', 'banco', 'bank'];

handler.disabled = false;

export default handler;
