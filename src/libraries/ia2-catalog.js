// Catálogo de comandos para .ia2 (Fase 1, 2026-12-14).
//
// Generado desde global.plugins (help/tags/command + flags de permiso),
// filtrado a los comandos que el usuario que pide SÍ podría ejecutar en
// ese chat, con los mismos criterios que aplica handler.js (owner/
// rowner/mods/premium/admin/botAdmin/group/private/register/level, con
// la identidad ya resuelta por el handler: m.sender canónico y los
// isROwner/isOwner/isMods/isPrems/isAdmin/isBotAdmin del mensaje).
// No se manda el catálogo entero a Dola: se seleccionan los relevantes
// al pedido por palabras clave (nombre/alias/help/tags/archivo +
// sinónimos de intenciones comunes) con un límite razonable.
//
// SEGURIDAD (refuerzo de Bruno 2026-12-14: que no haya forma de eludir
// la ejecución por IA en fases siguientes). Cada comando queda marcado
// desde ya en una de cuatro clases, por defecto denegar:
//   - 'owner':   Fase 6 opcional: lista blanca owner pequeña
//                (IA2_OWNER_SAFE, nombre+archivo exactos, solo
//                informativos/reversibles) con confirmación
//                reforzada del owner real (ia2-owner.js). En las
//                vías allow/confirm/botones esta clase se rechaza.
//   - 'never':   NUNCA por IA. Todo lo demás owner/rowner/mods, plugins con
//                customPrefix (exec `=>`, `$` y cualquier otro) y la
//                lista de nombres sensibles (sesión/sub-bots/panel...).
//   - 'confirm': solo con confirmación del mismo usuario (Fase 5):
//                admin/botAdmin/grupo y acciones destructivas o de
//                economía (transferir, robar, comprar...).
//   - 'allow':   lista blanca ejecutable por IA en la Fase 2: tags de
//                lectura/info/búsqueda/descarga/juego/RPG benigno.
//   - 'manual':  el resto: solo lo escribe el usuario a mano; la IA
//                puede recomendarlo, no ejecutarlo (incluye la
//                recursión .ia/.ia2/.gemini y nsfw).
// Además, los denegados absolutos (ABSOLUTE_DENY: exec/=>/$/restart/
// update/code de vinculación/serbot/deletebot/panel/stop/token...) ni
// siquiera entran al catálogo que se pasa a Dola, ni para el owner:
// la IA no los conoce como ejecutables ni como recomendables por esta
// vía. En esta fase todavía NO se ejecuta nada; la marca es para que
// las fases 2/3/5 validen contra esta misma clasificación, además de
// reinyectar por el handler completo (permisos reales de quien pide).
// La clasificación es del bot, nunca de la IA: ningún texto del usuario
// ni de Dola puede cambiar la clase de un comando.

// Denegados absolutos: fuera del catálogo para Dola siempre. Se compara
// por nombre/alias exacto (minúsculas, sin prefijo) y por archivo.
export const IA2_ABSOLUTE_DENY_NAMES = new Set([
  'exec', 'exec2', '=>', '>', '$', 'restart', 'reiniciar', 'update',
  'actualizar', 'gitpull', 'code', 'getcode', 'serbot', 'jadibot',
  'rentbot', 'deletebot', 'aa2', 'stop', 'byebot', 'panel', 'token',
  'gettoken', 'serbottoken', 'setvar', 'getplugin', 'gp', 'plg',
  'cleartmp', 'cleartemp', 'probar', 'fetch', 'get', 'addowner',
  'delowner', 'banuser', 'unbanuser', 'banchat', 'unbanchat', 'block',
  'unblock', 'autoadmin', 'setprefix', 'resetprefix', 'broadcast',
  'broadcastall', 'bc', 'bcgc', 'bcgc2', 'bcbot', 'comunicar',
  'comunicado', 'leavegc', 'out', 'join', 'nuevogrupo', 'setppbot',
  'saveimage', 'sp', 'viewimage', 'vi', 'msg'
]);

// Fase 6: lista blanca owner segura (nombre -> archivo exacto).
// Solo informativos o reversibles, con args cerrados en
// ia2-owner.js y confirmación reforzada del owner real. Todo lo
// demás owner (exec/sesión/claves/servidor, economía, ban,
// broadcast, listas con teléfonos o enlaces) sigue never o
// denegado absoluto. 'botones' y 'limit' salieron de los absolutos
// solo para esta vía; en allow/confirm/botones se rechazan igual.
export const IA2_OWNER_SAFE = {
  actualizacion: 'owner-actualizacion.js',
  actualizaciones: 'owner-actualizacion.js',
  cajafuerte: 'menu-caja_fuerte.js',
  botones: 'owner-botones.js',
  limit: 'owner-limit.js'
};
export const IA2_ABSOLUTE_DENY_FILES = new Set([
  'owner-exec.js', 'owner-exec2.js'
]);

// Recursión y sensibles que la IA puede mencionar pero jamás ejecutar.
const NEVER_NAMES = new Set([
  'ia', 'ia2', 'gemini', 'ask', 'openai', 'chatgpt', 'mystic',
  'mysticbot', 'enable', 'disable', 'true', 'false', 'turnon',
  'turnoff', 'setprimary', 'delprimary', 'setbotname', 'delbotname',
  'setmenutext', 'delmenutext', 'setmenuimg', 'delmenuimg', 'mybot',
  // Fase 2: sensibles aunque su tag sea de la lista blanca (tools/ai/
  // downloader): spam a terceros, suplantación, view-once, opciones
  // de yt-dlp, borrado de memoria IA y calc (eval interno).
  'spamwa', 'spam', 'fake', 'rvo', 'readvo', 'readviewonce',
  'exploit', 'delmemoryia', 'dla', 'calc'
]);

// Destructivos / de grupo / de economía: confirmación (Fase 5).
const CONFIRM_NAMES = new Set([
  'kick', 'kick2', 'kicknum', 'add', 'del', 'delete', 'promote',
  'demote', 'warn', 'unwarn', 'hidetag', 'tagall', 'invocar',
  'revoke', 'setname', 'setdesc', 'setwelcome', 'setbye',
  'setppgroup', 'group', 'grupo', 'fantasmas', 'listwarn',
  'transfer', 'rob', 'crime', 'buy', 'buyall', 'vender',
  'depositar', 'retirar', 'unreg', 'resetuser', 'deletedatauser',
  'restablecerdatos',
  // Fase 2: apuestas, borrar partidas y cambios de estado propio o
  // consultas a terceros con tag seguro: confirmación (Fase 5).
  'slot', 'pvp', 'suit', 'suitpvp', 'delttt', 'deltt', 'delxo',
  'deltictactoe', 'lang', 'verificar', 'afk', 'request',
  'dropmail', 'nowa', 'inspect', 'ss', 'ssf', 'gitclone',
  'cofregrupal'
]);

// Tags de la lista blanca ejecutable futura (Fase 2). Todo lo demás
// cae en 'manual' salvo que sea 'never' o 'confirm'.
const ALLOW_TAGS = new Set([
  'info', 'search', 'downloader', 'internet', 'sticker', 'converter',
  'maker', 'img', 'effects', 'random', 'game', 'tools', 'xp', 'ai'
]);

const NAME_RE = /^[\p{L}\p{N}][\p{L}\p{N}_+-]*$/u;

const cleanName = (raw) => {
  const name = String(raw || '').trim().toLowerCase()
    .replace(/^[.#/!]+/, '').replace(/[<>\[\]*()]/g, '');
  return NAME_RE.test(name) ? name : '';
};

// Expande un regex de comando simple a sus alias literales:
// ^(play|play2)$ -> [play, play2]; /^agregar(vn|msg)$/ -> agregarvn...
// /^qr(code)?$/ -> [qr, qrcode]. Si el patrón trae clases, comodines o
// cuantificadores no triviales, devuelve [] y se usa solo el help.
// Cada alias expandido se valida contra el propio regex: si no casa,
// no entra (nada inventado).
export function expandCommandRegex(re) {
  if (!(re instanceof RegExp)) return [];
  let src = re.source.replace(/^\^/, '').replace(/\$$/, '');
  if (/[[\].*+{}|\\]/.test(src.replace(/\((?:\?:)?[^()]*\)/g, ''))) {
    // Hay algo fuera de grupos que no es literal simple (p. ej. \d, .+).
    // Los grupos se revisan abajo; el resto debe ser texto literal.
    const outside = src.replace(/\((?:\?:)?[^()]*\)\??/g, '');
    if (/[[\].*+{}|\\?()]/.test(outside)) return [];
  }
  const parts = [];
  let i = 0;
  while (i < src.length) {
    if (src[i] === '(') {
      const close = src.indexOf(')', i);
      if (close < 0) return [];
      let inner = src.slice(i + 1, close);
      if (inner.startsWith('?:')) inner = inner.slice(2);
      if (/[[\].*+{}()\\]/.test(inner)) return [];
      const optional = src[close + 1] === '?';
      const options = inner.split('|');
      if (options.some((o) => o === '' && !optional)) return [];
      parts.push(optional ? ['', ...options] : options);
      i = close + 1 + (optional ? 1 : 0);
    } else {
      let j = i;
      while (j < src.length && src[j] !== '(') j++;
      const literal = src.slice(i, j);
      if (/[[\].*+{}|\\?]/.test(literal)) return [];
      parts.push([literal]);
      i = j;
    }
  }
  let combos = [''];
  for (const options of parts) {
    const next = [];
    for (const base of combos) {
      for (const opt of options) next.push(base + opt);
    }
    if (next.length > 32) return [];
    combos = next;
  }
  const test = new RegExp(re.source, re.flags.replace(/[gy]/g, ''));
  return [...new Set(combos.map(cleanName).filter(Boolean))]
    .filter((name) => test.test(name));
}

function commandAliases(plugin) {
  const cmd = plugin.command;
  if (typeof cmd === 'string') return [cleanName(cmd)].filter(Boolean);
  if (Array.isArray(cmd)) {
    return [...new Set(cmd.flatMap((c) => c instanceof RegExp
      ? expandCommandRegex(c)
      : [cleanName(c)].filter(Boolean)))];
  }
  if (cmd instanceof RegExp) return expandCommandRegex(cmd);
  return [];
}

function commandAccepts(plugin, name) {
  const cmd = plugin.command;
  if (typeof cmd === 'string') return cmd.toLowerCase() === name;
  if (Array.isArray(cmd)) {
    return cmd.some((c) => c instanceof RegExp
      ? new RegExp(c.source, c.flags.replace(/[gy]/g, '')).test(name)
      : String(c).toLowerCase() === name);
  }
  if (cmd instanceof RegExp) {
    return new RegExp(cmd.source, cmd.flags.replace(/[gy]/g, '')).test(name);
  }
  return false;
}

// Clase de seguridad de un comando (ver cabecera). `entry` trae flags,
// tags, nombres y archivo ya extraídos del plugin.
export function classifyIa2Command(entry) {
  const names = entry.names || [];
  if (IA2_ABSOLUTE_DENY_FILES.has(entry.file)) return 'never';
  if (names.some((n) => IA2_ABSOLUTE_DENY_NAMES.has(n))) return 'never';
  if (entry.customPrefix) return 'never';
  // Fase 6: solo si TODOS los nombres del plugin están en la lista
  // blanca y el archivo es el exacto; un alias extra lo deja never.
  if (names.length && names.every((n) => IA2_OWNER_SAFE[n] === entry.file)) {
    return 'owner';
  }
  if (entry.rowner || entry.owner || entry.mods) return 'never';
  if ((entry.tags || []).includes('owner')) return 'never';
  if ((entry.tags || []).includes('jadibot')) return 'never';
  if (names.some((n) => NEVER_NAMES.has(n))) return 'never';
  if (entry.admin || entry.botAdmin) return 'confirm';
  if ((entry.tags || []).includes('group')) return 'confirm';
  if (names.some((n) => CONFIRM_NAMES.has(n))) return 'confirm';
  if ((entry.tags || []).includes('nsfw')) return 'manual';
  if ((entry.tags || []).length &&
      entry.tags.every((t) => ALLOW_TAGS.has(t))) return 'allow';
  return 'manual';
}

export function isIa2AbsoluteDeny(entry) {
  return IA2_ABSOLUTE_DENY_FILES.has(entry.file) ||
    (entry.names || []).some((n) => IA2_ABSOLUTE_DENY_NAMES.has(n)) ||
    Boolean(entry.customPrefix);
}

// ¿Puede este usuario ejecutar este plugin en este chat? Espejo de los
// filtros de handler.js (mismo orden y misma semántica).
export function ia2UserCanUse(entry, ctx = {}) {
  if (entry.disabled) return false;
  // handler.js: sin --restrict, los plugins con tag 'admin' se saltan.
  if (!ctx.restrict && (entry.tags || []).includes('admin')) return false;
  if (entry.rowner && entry.owner && !(ctx.isROwner || ctx.isOwner)) return false;
  if (entry.rowner && !ctx.isROwner) return false;
  if (entry.owner && !ctx.isOwner) return false;
  if (entry.mods && !ctx.isMods) return false;
  if (entry.premium && !ctx.isPrems) return false;
  if (entry.group && !ctx.isGroup) return false;
  if (entry.botAdmin && !ctx.isBotAdmin) return false;
  if (entry.admin && !ctx.isAdmin) return false;
  if (entry.private && ctx.isGroup) return false;
  if (entry.register === true && ctx.registered === false) return false;
  if (entry.level && entry.level > (ctx.level || 0)) return false;
  return true;
}

// Catálogo completo desde global.plugins. Cacheado por identidad del
// objeto de plugins + cantidad: si se recarga un plugin (cambia la
// cantidad o el objeto), se regenera. Sin help ni alias válidos, el
// plugin no entra (p. ej. exec/=>: sin nombre que recomendar).
let cache = { plugins: null, count: -1, entries: [] };
export function buildIa2Catalog(plugins = {}) {
  const names = Object.keys(plugins || {});
  if (cache.plugins === plugins && cache.count === names.length) {
    return cache.entries;
  }
  const entries = [];
  for (const file of names) {
    const plugin = plugins[file];
    if (!plugin || typeof plugin !== 'function') continue;
    const help = (Array.isArray(plugin.help) ? plugin.help : [])
      .map((h) => String(h || '').trim()).filter(Boolean);
    const aliases = commandAliases(plugin);
    // Nombres: primero los del help (primer token) validados contra el
    // comando real, luego alias del comando que el help no traiga.
    const fromHelp = help.map((h) => cleanName(h.split(/\s+/)[0]))
      .filter(Boolean)
      .filter((n) => !plugin.command || commandAccepts(plugin, n));
    const allNames = [...new Set([...fromHelp, ...aliases])];
    if (!allNames.length) continue;
    const entry = {
      file,
      names: allNames,
      help: help.slice(0, 4),
      tags: (Array.isArray(plugin.tags) ? plugin.tags : [])
        .map((t) => String(t).toLowerCase()),
      rowner: Boolean(plugin.rowner),
      owner: Boolean(plugin.owner),
      mods: Boolean(plugin.mods),
      premium: Boolean(plugin.premium),
      admin: Boolean(plugin.admin),
      botAdmin: Boolean(plugin.botAdmin),
      group: Boolean(plugin.group),
      private: Boolean(plugin.private),
      register: plugin.register === true,
      level: Number(plugin.level) || 0,
      disabled: Boolean(plugin.disabled),
      customPrefix: Boolean(plugin.customPrefix)
    };
    entry.aiClass = classifyIa2Command(entry);
    entry.absoluteDeny = isIa2AbsoluteDeny(entry);
    entries.push(entry);
  }
  cache = { plugins, count: names.length, entries };
  return entries;
}

const normalize = (s) => String(s || '').toLowerCase()
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '');

const STOPWORDS = new Set((
  'que cuales cual como para con sin por los las una uno unos unas del ' +
  'hay tienes tiene puedo puedes quiero quieres hacer hace dime ' +
  'comando comandos bot mystic the and for what which how can you ' +
  'please quiero saber lista todos todas algo algun alguna'
).split(/\s+/));

// Sinónimos de intenciones comunes -> tokens/tags a buscar.
const SYNONYMS = {
  musica: ['play', 'ytmp3', 'audio', 'downloader', 'cancion'],
  cancion: ['play', 'ytmp3', 'audio', 'downloader'],
  canciones: ['play', 'ytmp3', 'audio', 'downloader'],
  descargar: ['downloader', 'play', 'ytmp3', 'ytmp4'],
  baja: ['downloader', 'play', 'ytmp3', 'ytmp4'],
  bajar: ['downloader', 'play', 'ytmp3', 'ytmp4'],
  bajame: ['downloader', 'play', 'ytmp3', 'ytmp4'],
  pon: ['play', 'ytmp3', 'bal', 'daily'],
  ponme: ['play', 'ytmp3', 'bal', 'daily'],
  yt: ['play', 'play2', 'ytmp3', 'ytmp4', 'ytsearch'],
  descargame: ['downloader', 'play', 'ytmp3', 'ytmp4'],
  descargarme: ['downloader', 'play', 'ytmp3', 'ytmp4'],
  descarga: ['downloader', 'play', 'ytmp3', 'ytmp4'],
  download: ['downloader', 'play', 'ytmp3', 'ytmp4'],
  video: ['ytmp4', 'play2', 'downloader', 'tiktok'],
  audio: ['ytmp3', 'play', 'downloader', 'tomp3', 'sa', 'audiosticker'],
  sticker: ['sticker', 's', 'sa', 'audiosticker', 'safull'],
  stickers: ['sticker', 'sa'],
  // Pedidos sobre el mensaje citado ("convierte eso en sticker con
  // audio", "sácale el audio"): que el catálogo traiga los comandos
  // de citado aunque el pedido no los nombre.
  convierte: ['sticker', 's', 'sa', 'audiosticker', 'tomp3', 'converter'],
  convertir: ['sticker', 's', 'sa', 'audiosticker', 'tomp3', 'converter'],
  conviertelo: ['sticker', 's', 'sa', 'tomp3', 'converter'],
  pasalo: ['sticker', 's', 'sa', 'tomp3', 'converter'],
  extrae: ['tomp3', 'toaudio', 'converter'],
  extraer: ['tomp3', 'toaudio', 'converter'],
  saca: ['tomp3', 'toaudio', 'converter', 'kick', 'group'],
  citado: ['sticker', 's', 'sa', 'tomp3', 'toimg', 'tomp4', 'converter'],
  eso: ['sticker', 's', 'sa', 'tomp3', 'converter'],
  mp3: ['tomp3', 'ytmp3', 'converter'],
  gif: ['togifaud', 'tomp4', 'sticker'],
  imagen: ['img', 'maker', 'pinterest', 'search'],
  foto: ['img', 'maker', 'pinterest'],
  buscar: ['search', 'google', 'ytsearch'],
  busqueda: ['search', 'google'],
  search: ['search', 'google'],
  google: ['google', 'search'],
  balance: ['bal', 'balance', 'xp'],
  saldo: ['bal', 'balance', 'xp'],
  dinero: ['bal', 'balance', 'daily', 'work', 'xp'],
  diamantes: ['bal', 'diamantes', 'daily', 'xp'],
  nivel: ['levelup', 'profile', 'xp'],
  juego: ['game'],
  juegos: ['game'],
  jugar: ['game'],
  grupo: ['group', 'admins', 'infogrup'],
  admin: ['admins', 'group'],
  menu: ['menu', 'info'],
  ayuda: ['menu', 'info'],
  help: ['menu', 'info'],
  rpg: ['xp', 'daily', 'profile', 'misiones'],
  misiones: ['misiones', 'xp'],
  diario: ['daily', 'xp'],
  youtube: ['play', 'ytsearch', 'ytmp3', 'ytmp4'],
  tiktok: ['tiktok', 'tiktoksearch', 'downloader'],
  letra: ['letra', 'lirik', 'search'],
  clima: ['clima', 'weather', 'internet'],
  traducir: ['translate', 'traducir', 'tools'],
  ia: ['ia', 'ai'],
  chiste: ['meme', 'random'],
  meme: ['meme', 'random'],
  frase: ['menu', 'info', 'random'],
  // Fase 5: grupo/admin y economía con confirmación. Solo eligen
  // relevancia entre comandos ya usables por quien pide (un no-admin
  // ni ve kick/promote en su catálogo); jamás amplían permisos.
  expulsa: ['kick', 'group'],
  expulsar: ['kick', 'group'],
  echa: ['kick', 'group'],
  echar: ['kick', 'group'],
  sacar: ['kick', 'group', 'tomp3', 'converter'],
  promueve: ['promote', 'group'],
  promover: ['promote', 'group'],
  daradmin: ['promote', 'group'],
  degrada: ['demote', 'group'],
  degradar: ['demote', 'group'],
  quitaradmin: ['demote', 'group'],
  advierte: ['warn', 'group'],
  advertir: ['warn', 'group'],
  advertencia: ['warn', 'group'],
  cierra: ['group', 'grupo'],
  cerrar: ['group', 'grupo'],
  abre: ['group', 'grupo'],
  abrir: ['group', 'grupo'],
  revoca: ['revoke', 'group'],
  transfiere: ['transfer', 'xp'],
  transferir: ['transfer', 'xp'],
  roba: ['rob', 'xp'],
  robar: ['rob', 'xp'],
  compra: ['buy', 'shop', 'xp'],
  comprar: ['buy', 'shop', 'xp'],
  vende: ['vender', 'xp'],
  vender: ['vender', 'xp'],
  deposita: ['depositar', 'banco', 'xp'],
  depositar: ['depositar', 'banco', 'xp'],
  retira: ['retirar', 'banco', 'xp'],
  retirar: ['retirar', 'banco', 'xp'],
  apuesta: ['slot', 'game'],
  apostar: ['slot', 'game'],
  borra: ['del', 'delete', 'group'],
  borrar: ['del', 'delete', 'group'],
  notifica: ['hidetag', 'tagall', 'group'],
  invoca: ['tagall', 'invocar', 'group'],
  kick: ['kick', 'group'],
  promote: ['promote', 'group'],
  demote: ['demote', 'group'],
  warn: ['warn', 'group'],
  // Fase 6: owner seguro. Solo eligen relevancia entre comandos ya
  // usables por quien pide (un normal ni ve estos en su catálogo).
  botones: ['botones'],
  limite: ['limit'],
  limites: ['limit'],
  actualizacion: ['actualizacion'],
  actualizaciones: ['actualizaciones', 'actualizacion'],
  cajafuerte: ['cajafuerte'],
  enciende: ['botones', 'limit'],
  encender: ['botones', 'limit'],
  apaga: ['botones', 'limit'],
  apagar: ['botones', 'limit'],
  activa: ['botones', 'limit'],
  desactiva: ['botones', 'limit']
};

const CORE_NAMES = [
  'menu', 'play', 'ytmp3', 'sticker', 'bal', 'daily', 'google',
  'misiones', 'profile', 'ia', 'ytsearch', 'tiktoksearch'
];

function scoreEntry(entry, tokens, expanded) {
  let score = 0;
  const names = entry.names.map(normalize);
  const helpText = normalize(entry.help.join(' '));
  const fileText = normalize(entry.file.replace(/\.js$/, ''));
  for (const token of tokens) {
    if (names.includes(token)) score += 50;
    else if (names.some((n) => n.includes(token) && token.length >= 3)) score += 18;
    if (entry.tags.includes(token)) score += 14;
    if (helpText.includes(token)) score += 8;
    if (fileText.includes(token)) score += 6;
  }
  for (const token of expanded) {
    if (names.includes(token)) score += 30;
    if (entry.tags.includes(token)) score += 10;
    if (helpText.includes(token)) score += 4;
  }
  return score;
}

// Selecciona los comandos relevantes al pedido entre los que el usuario
// sí puede usar. Los denegados absolutos quedan fuera siempre.
export function selectIa2Catalog(entries, { query = '', ctx = {}, limit = 36 } = {}) {
  const usable = entries.filter((e) => !e.absoluteDeny && ia2UserCanUse(e, ctx));
  const tokens = [...new Set(normalize(query).split(/[^a-z0-9ñ+]+/i)
    .filter((t) => t.length >= 2 && !STOPWORDS.has(t)))];
  const expanded = [...new Set(tokens.flatMap((t) => SYNONYMS[t] || []))];
  const scored = usable
    .map((entry) => ({ entry, score: scoreEntry(entry, tokens, expanded) }))
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score ||
      a.entry.names[0].localeCompare(b.entry.names[0]));
  const generalAsk = /\b(comandos|menu|ayuda|help|commands|que puedes|qué puedes|funciones)\b/i
    .test(normalize(query));
  let selected;
  if (scored.length && !generalAsk) {
    selected = scored.slice(0, limit).map((s) => s.entry);
  } else if (generalAsk) {
    // Panorama: relevantes primero y luego variedad por tag.
    selected = scored.slice(0, limit).map((s) => s.entry);
    const seen = new Set(selected);
    const byTag = new Map();
    for (const entry of usable) {
      const tag = entry.tags[0] || 'otros';
      if (!byTag.has(tag)) byTag.set(tag, []);
      byTag.get(tag).push(entry);
    }
    let round = 0;
    while (selected.length < limit) {
      let added = false;
      for (const list of byTag.values()) {
        const entry = list[round];
        if (entry && !seen.has(entry)) {
          selected.push(entry);
          seen.add(entry);
          added = true;
          if (selected.length >= limit) break;
        }
      }
      if (!added) break;
      round++;
    }
  } else {
    // Sin coincidencias (saludo, quién eres...): núcleo corto para que
    // los ejemplos que dé sean comandos reales, sin inundar el prompt.
    selected = CORE_NAMES
      .map((n) => usable.find((e) => e.names.includes(n)))
      .filter(Boolean)
      .filter((e, i, arr) => arr.indexOf(e) === i)
      .slice(0, 12);
  }
  return { selected, totalUsable: usable.length };
}

const CLASS_MARK = {
  allow: ' [ejecutable por IA]',
  confirm: ' [confirmación]',
  owner: ' [owner reforzada]',
  manual: ' [solo manual]',
  never: ' [solo manual, nunca por IA]'
};

// Texto del catálogo para el prompt. `header` viene de los idiomas
// (texto17); el respaldo en español vive en ia2-prompt.js.
export function formatIa2Catalog(selected, { header = '', totalUsable = 0 } = {}) {
  if (!selected.length) return '';
  const lines = selected.map((entry) => {
    const names = entry.names.slice(0, 4).map((n) => `.${n}`).join(' / ');
    const usage = entry.help[0] ? ` — uso: .${entry.help[0]}` : '';
    const tag = entry.tags.length ? ` [${entry.tags.join(', ')}]` : '';
    return `• ${names}${tag}${usage}${CLASS_MARK[entry.aiClass] || ''}`;
  });
  const note = totalUsable > selected.length
    ? `\n(Hay ${totalUsable} comandos que este usuario puede usar; arriba van solo los relevantes a este pedido. Para la lista completa está .menu.)`
    : '';
  return `${header}\n${lines.join('\n')}${note}`.trim();
}
