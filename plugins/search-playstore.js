// Fase 3 estilos: carrusel citado con icono de la app y botones
// (📥 APK -> .apk <nombre>, el descargador existente; 🔗 Play Store
// cta_url a la ficha), patrón .tiktoksearch. En Web los botones se
// ven; iOS/unknown/sin botones: texto plano con enlaces e ID escrito.
// Arreglo incluido: faltaba el import de fs y el comando tronaba con
// ReferenceError antes de buscar.
import gplay from 'google-play-scraper';
import fs from 'fs';
import { sendSearchCarousel } from '../src/libraries/rich-style.js';

let handler = async (m, { conn, text, usedPrefix }) => {
  const idioma = global.db.data.users[m.sender]?.language || global.defaultLenguaje;
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`));
  const tradutor = _translate.plugins.buscador_playstore;

  if (!text) throw `*${tradutor.texto1}*`;
  let res = await gplay.search({ term: text, num: 10 });
  if (!res?.length) throw `*${tradutor.texto2}*`;
  res = res.slice(0, 10);

  const priceOf = (v) => v.priceText || (v.free ? 'Free' : `${v.price ?? ''} ${v.currency || ''}`.trim() || '-');
  const cards = res.map((v) => ({
    title: v.title,
    imageUrl: v.icon,
    body: [
      `*${v.title}*`,
      `${tradutor.texto3[1]} ${v.developer || '-'}`,
      `${tradutor.texto3[2]} ${priceOf(v)}`,
      `${tradutor.texto3[3]} ${v.scoreText || '-'}`,
      ...(v.summary ? [`📝 ${String(v.summary).slice(0, 120)}`] : [])
    ].join('\n'),
    buttons: [
      [`📥 APK`, `${usedPrefix}apk ${v.title}`],
      {
        name: 'cta_url',
        buttonParamsJson: JSON.stringify({
          display_text: '🔗 Play Store',
          url: v.url,
          merchant_url: v.url
        })
      }
    ]
  }));

  const sent = await sendSearchCarousel(conn, m, {
    body: `*< PlayStore Search />*\n\n📌 ${text}`,
    footer: `*❧ By ${global.wm}*`,
    cards
  }).catch(() => false);
  if (sent) return;

  // Texto plano: resultados con enlace y el ID de descarga escrito.
  const lines = res.map((v) => [
    `${tradutor.texto3[0]} ${v.title}`,
    `${tradutor.texto3[1]} ${v.developer || '-'}`,
    `${tradutor.texto3[2]} ${priceOf(v)}`,
    `${tradutor.texto3[3]} ${v.scoreText || '-'}`,
    `${tradutor.texto3[4]} ${v.url}`,
    `📥 APK: ${usedPrefix}apk ${v.title}`
  ].join('\n')).join('\n\n');
  await conn.sendMessage(m.chat, { text: lines }, { quoted: m });
};
handler.help = ['playstore <aplicacion>'];
handler.tags = ['internet'];
handler.command = /^(playstore)$/i;
export default handler;
