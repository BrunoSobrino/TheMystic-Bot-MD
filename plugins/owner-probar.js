// Plugin de pruebas (solo owner) para lo nuevo de Baileys2027 (PR #5: AIRich + HTML apps)
// y lo existente (botones, listas, encuestas, carrusel).
//
// Uso (solo owner):
//   .probar            -> muestra la ayuda
//   .probar airich     -> mensaje AIRich (texto + píldoras + acción de pie)
//   .probar html       -> mini-app HTML (sendHtmlApp)
//   .probar htmldoc    -> HTML como documento (sendHtmlDocument)
//   .probar htmlart    -> HTML como artefacto (sendHtmlArtifact)
//   .probar metaai     -> quiz estilo Meta AI (quizSection)
//   .probar botones    -> botones quick-reply
//   .probar lista      -> lista single-select
//   .probar encuesta   -> encuesta (poll)
//   .probar carrusel   -> carrusel
//
// Cada prueba comprueba que la función exista en el Baileys instalado antes
// de llamarla: si el panel aún no actualizó Baileys, responde que no está
// disponible en vez de romper.
import fs from 'fs';

const handler = async (m, { conn, text }) => {
  const idioma = global.db.data.users[m.sender]?.language || global.defaultLenguaje;
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`));
  const tradutor = _translate.plugins.owner_probar;

  const sub = (text || '').trim().toLowerCase().split(/\s+/)[0] || 'ayuda';
  if (sub === 'ayuda' || sub === 'help' || sub === 'menu') {
    return m.reply(tradutor.texto1);
  }

  // Importa Baileys de forma dinámica: si el Baileys instalado aún no trae
  // lo nuevo, el import no rompe; las funciones simplemente no existen.
  let baileys = {};
  try {
    baileys = await import('baileys');
  } catch {
    baileys = {};
  }

  const notAvailable = (fn) => m.reply(`${tradutor.texto2} (${fn})`);
  const ok = (que) => m.reply(`${tradutor.texto4} ${que}`);

  try {
    // ── NUEVO (Baileys2027 PR #5) ──────────────────────────────────────────
    if (sub === 'airich') {
      if (typeof baileys.AIRich !== 'function') return notAvailable('AIRich');
      const rich = new baileys.AIRich(conn);
      rich.setTitle('Prueba AIRich');
      rich.addText('Esto es un mensaje AIRich de prueba desde el bot.');
      rich.addSuggest(['¿Qué es AIRich?', 'Probar HTML', 'Ver botones']);
      rich.addFooterAction({ text: 'Ver Baileys2027', type: 'OPEN_FULL_VIEW', url: 'https://github.com/BrunoSobrino/Baileys2027' });
      await rich.send(m.chat);
      return ok('AIRich (texto + píldoras + acción de pie)');
    }

    if (sub === 'html') {
      if (typeof baileys.sendHtmlApp !== 'function') return notAvailable('sendHtmlApp');
      const html = '<!doctype html><html><head><meta charset="utf-8"><style>body{font-family:sans-serif;text-align:center;padding:24px}button{padding:10px 18px;font-size:16px}</style></head><body><h1>Mini-app de prueba</h1><p>Esto es una mini-app HTML enviada por el bot.</p><button onclick="document.getElementById(\'r\').textContent=\'¡Funciona!\'">Tócame</button><p id="r"></p></body></html>';
      await baileys.sendHtmlApp(conn, m.chat, html, { title: 'Prueba HTML' });
      return ok('mini-app HTML (sendHtmlApp)');
    }

    if (sub === 'htmldoc') {
      if (typeof baileys.sendHtmlDocument !== 'function') return notAvailable('sendHtmlDocument');
      const html = '<!doctype html><html><head><meta charset="utf-8"><title>Prueba</title></head><body><h1>Documento HTML de prueba</h1><p>Enviado por el bot con sendHtmlDocument.</p></body></html>';
      await baileys.sendHtmlDocument(conn, m.chat, html, { fileName: 'prueba.html', caption: 'Documento HTML de prueba' });
      return ok('HTML como documento (sendHtmlDocument)');
    }

    if (sub === 'htmlart') {
      if (typeof baileys.sendHtmlArtifact !== 'function') return notAvailable('sendHtmlArtifact');
      const html = '<!doctype html><html><head><meta charset="utf-8"><title>Prueba</title></head><body><h1>Artefacto HTML de prueba</h1><p>Enviado por el bot con sendHtmlArtifact.</p></body></html>';
      await baileys.sendHtmlArtifact(conn, m.chat, html, { fileName: 'prueba.html', title: 'Prueba HTML' });
      return ok('HTML como artefacto (sendHtmlArtifact)');
    }

    if (sub === 'metaai') {
      if (typeof baileys.sendAIRichMessage !== 'function' || typeof baileys.quizSection !== 'function' || typeof baileys.quizQuestion !== 'function') return notAvailable('sendAIRichMessage/quizSection');
      const quiz = baileys.quizSection({
        title: 'Quiz de prueba',
        subject: 'Baileys2027',
        questions: [
          baileys.quizQuestion({
            question: '¿Qué librería usa el bot?',
            options: ['Baileys2027', 'Otra', 'Ninguna'],
            correctIndices: [0],
            explanation: 'El bot usa Baileys2027.'
          })
        ]
      });
      await baileys.sendAIRichMessage(conn, m.chat, { sections: [quiz] });
      return ok('quiz estilo Meta AI (quizSection)');
    }

    // ── EXISTENTE (Baileys2027) ─────────────────────────────────────────────
    if (sub === 'botones') {
      await conn.sendMessage(m.chat, {
        text: 'Prueba de botones quick-reply.',
        footer: 'Botones de prueba',
        buttons: [
          { id: 'probar_btn_1', displayText: 'Opción 1' },
          { id: 'probar_btn_2', displayText: 'Opción 2' }
        ]
      }, { quoted: m });
      return ok('botones quick-reply');
    }

    if (sub === 'lista') {
      await conn.sendMessage(m.chat, {
        text: 'Prueba de lista single-select.',
        footer: 'Lista de prueba',
        list: {
          title: 'Prueba de lista',
          buttonText: 'Ver opciones',
          sections: [
            { title: 'Opciones', rows: [
              { title: 'Opción A', description: 'Primera opción', id: 'probar_lista_a' },
              { title: 'Opción B', description: 'Segunda opción', id: 'probar_lista_b' }
            ] }
          ]
        }
      }, { quoted: m });
      return ok('lista single-select');
    }

    if (sub === 'encuesta') {
      await conn.sendMessage(m.chat, {
        poll: { name: '¿Funciona la encuesta?', values: ['Sí', 'No', 'No sé'], selectableOptionsCount: 1 }
      }, { quoted: m });
      return ok('encuesta (poll)');
    }

    if (sub === 'carrusel') {
      if (typeof baileys.Carousel !== 'function') return notAvailable('Carousel');
      const carousel = new baileys.Carousel(conn);
      carousel.setCaption('Prueba de carrusel');
      carousel.setFooter('Carrusel de prueba');
      carousel.card({ text: 'Tarjeta 1', id: 'probar_card_1' });
      carousel.card({ text: 'Tarjeta 2', id: 'probar_card_2' });
      await carousel.send(m.chat);
      return ok('carrusel');
    }

    return m.reply(tradutor.texto3);
  } catch (e) {
    return m.reply(`❌ Error en la prueba *${sub}*: ${e?.message || e}`);
  }
};

handler.help = ['probar [subcomando]'];
handler.tags = ['owner'];
handler.command = /^(probar)$/i;
handler.rowner = true;

export default handler;
