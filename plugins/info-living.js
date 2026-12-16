import fs from 'fs';

// #living / .living — tiempo activo del bot (uptime del proceso).
// El prefijo global por defecto es /^[#!/.]/ (main.js), así que el
// comando responde con # y con . sin prefijo personalizado.
// Los textos salen de src/languages/<idioma>.json
// (plugins.info_living: texto1 título, texto2 etiqueta de tiempo
// activo, texto3 etiqueta de ejemplos, texto4 error) si esa clave
// existe; si no, se usan los textos incluidos aquí para los 6
// idiomas del bot, igual que el resto de plugins leen el idioma
// del usuario con global.defaultLenguaje como respaldo.
const TEXTOS = {
  es: {
    titulo: '*_< INFO - TIEMPO ACTIVO />_*',
    activo: 'Tiempo activo',
    ejemplos: 'Ejemplos',
    error: 'Ocurrió un error al consultar el tiempo activo.',
    unidades: [['día', 'días'], ['hora', 'horas'], ['minuto', 'minutos'], ['segundo', 'segundos']],
  },
  en: {
    titulo: '*_< INFO - UPTIME />_*',
    activo: 'Uptime',
    ejemplos: 'Examples',
    error: 'An error occurred while checking the uptime.',
    unidades: [['day', 'days'], ['hour', 'hours'], ['minute', 'minutes'], ['second', 'seconds']],
  },
  'pt-br': {
    titulo: '*_< INFO - TEMPO ATIVO />_*',
    activo: 'Tempo ativo',
    ejemplos: 'Exemplos',
    error: 'Ocorreu um erro ao consultar o tempo ativo.',
    unidades: [['dia', 'dias'], ['hora', 'horas'], ['minuto', 'minutos'], ['segundo', 'segundos']],
  },
  fr: {
    titulo: '*_< INFO - TEMPS ACTIF />_*',
    activo: 'Temps actif',
    ejemplos: 'Exemples',
    error: 'Une erreur est survenue lors de la consultation du temps actif.',
    unidades: [['jour', 'jours'], ['heure', 'heures'], ['minute', 'minutes'], ['seconde', 'secondes']],
  },
  ru: {
    titulo: '*_< ИНФО - ВРЕМЯ РАБОТЫ />_*',
    activo: 'Время работы',
    ejemplos: 'Примеры',
    error: 'Произошла ошибка при проверке времени работы.',
    unidades: [['день', 'дня', 'дней'], ['час', 'часа', 'часов'], ['минута', 'минуты', 'минут'], ['секунда', 'секунды', 'секунд']],
  },
  ar: {
    titulo: '*_< معلومات - وقت التشغيل />_*',
    activo: 'وقت التشغيل',
    ejemplos: 'أمثلة',
    error: 'حدث خطأ أثناء التحقق من وقت التشغيل.',
    unidades: [['يوم', 'أيام'], ['ساعة', 'ساعات'], ['دقيقة', 'دقائق'], ['ثانية', 'ثوانٍ']],
  },
};

function unidad(valor, formas) {
  if (formas.length === 3) {
    // Ruso: 1 день, 2-4 дня, 5+ дней (con la excepción del 11-14).
    const mod10 = valor % 10;
    const mod100 = valor % 100;
    if (mod10 === 1 && mod100 !== 11) return formas[0];
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return formas[1];
    return formas[2];
  }
  return valor === 1 ? formas[0] : formas[1];
}

// Segundos -> "2 días, 3 horas, 4 minutos, 5 segundos".
// Desde la primera unidad mayor que cero salen todas las
// siguientes, aunque vayan en cero; los segundos siempre salen.
function formatoUptime(totalSegundos, unidades) {
  const total = Math.max(0, Math.floor(totalSegundos));
  const valores = [
    Math.floor(total / 86400),
    Math.floor(total / 3600) % 24,
    Math.floor(total / 60) % 60,
    total % 60,
  ];
  const primero = valores.findIndex((valor) => valor > 0);
  const inicio = primero === -1 ? valores.length - 1 : primero;
  const partes = valores
    .slice(inicio)
    .map((valor, i) => `${valor} ${unidad(valor, unidades[inicio + i])}`);
  return partes.join(', ');
}

const handler = async (m, { conn }) => {
  const idioma = global.db?.data?.users?.[m.sender]?.language || global.defaultLenguaje || 'es';
  const base = TEXTOS[idioma] || TEXTOS.es;
  let tradutor = base;
  try {
    const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`));
    const desdeJson = _translate.plugins?.info_living;
    if (desdeJson) {
      tradutor = {
        ...base,
        titulo: desdeJson.texto1 || base.titulo,
        activo: desdeJson.texto2 || base.activo,
        ejemplos: desdeJson.texto3 || base.ejemplos,
        error: desdeJson.texto4 || base.error,
      };
    }
  } catch {}
  try {
    const texto = [
      tradutor.titulo,
      '',
      `▢ *${tradutor.activo}:* ${formatoUptime(process.uptime(), base.unidades)}`,
      '',
      `▢ *${tradutor.ejemplos}:*`,
      '• #living',
      '• .living',
    ].join('\n');
    await m.reply(texto);
  } catch (error) {
    import('../src/libraries/errorReport.js').then(({ reportCaughtError }) => reportCaughtError(m, conn, error)).catch(() => {});
    await m.reply(tradutor.error).catch(() => {});
  }
};

handler.help = ['living'];
handler.tags = ['info'];
handler.command = /^(living)$/i;

export default handler;
