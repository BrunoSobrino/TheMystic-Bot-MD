// Sopa de letras: widget HTML tocable (variante B verificada en vivo el
// 2026-12-25: embedded screen GenAIaeacdsnwHtmlPrimitive), imagen fija con
// sharp como fallback y tablero de texto como último recurso. El widget es
// solo visual: los diamantes se acreditan en el bot al responder las
// coordenadas por chat, así no hay forma de hacer trampa desde el HTML.
import sharp from 'sharp';

export const SOPA_LADO = 12;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

// Genera tablero cuadrado con una palabra en 4 direcciones. Las letras de
// relleno salen del propio vocabulario del idioma para que no desentonen
// (árabe/ruso incluidos). Devuelve grid de letras planas (sin circled).
export function generarSopa(palabras, lado = SOPA_LADO) {
  const validas = (palabras || []).map((p) => String(p).trim().toUpperCase()).filter((p) => p.length >= 3 && p.length <= lado && !/\s/.test(p));
  if (!validas.length) throw new Error('sopa: sin palabras válidas');
  const palabra = validas[Math.floor(Math.random() * validas.length)];
  const direcciones = ['horizontal', 'vertical', 'diagonalDerecha', 'diagonalIzquierda'];
  const direccion = direcciones[Math.floor(Math.random() * direcciones.length)];
  const grid = Array.from({length: lado}, () => Array(lado).fill(null));
  let fila = 0;
  let columna = 0;
  for (;;) {
    fila = Math.floor(Math.random() * lado);
    columna = Math.floor(Math.random() * lado);
    const dr = direccion === 'horizontal' ? 0 : 1;
    const dc = direccion === 'vertical' ? 0 : direccion === 'diagonalIzquierda' ? -1 : 1;
    const fr = fila + dr * (palabra.length - 1);
    const fc = columna + dc * (palabra.length - 1);
    if (fr < lado && fc >= 0 && fc < lado) {
      for (let i = 0; i < palabra.length; i++) grid[fila + dr * i][columna + dc * i] = palabra[i];
      break;
    }
  }
  const alfabeto = [...new Set(validas.join('').split(''))].filter((c) => /\p{L}/u.test(c));
  const relleno = alfabeto.length ? alfabeto : 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
  for (let i = 0; i < lado; i++) {
    for (let j = 0; j < lado; j++) {
      if (!grid[i][j]) grid[i][j] = relleno[Math.floor(Math.random() * relleno.length)];
    }
  }
  return {grid, palabra, fila, columna, direccion, lado};
}

const CIRCLED = 'ⒶⒷⒸⒹⒺⒻⒼⒽⒾⒿⓀⓁⓜⓃⓄⓅⓆⓇⓈⓉⓊⓋⓌⓍⓎⓏ';
const NUMS = ['⓿', '❶', '❷', '❸', '❹', '❺', '❻', '❼', '❽', '❾', '❿', '⓫', '⓬', '⓭', '⓮', '⓯'];

export function sopaTexto({grid, palabra}) {
  const lado = grid.length;
  const circled = (ch) => {
    const i = ch.toUpperCase().charCodeAt(0) - 65;
    return i >= 0 && i < 26 ? CIRCLED[i] : ch;
  };
  let out = '     ' + [...Array(lado).keys()].map((n) => NUMS[n]).join(' ') + '\n';
  for (let i = 0; i < lado; i++) out += NUMS[i] + ' ' + grid[i].map(circled).join(' ') + '\n';
  return `🔠 *${palabra.split('').join(' ')}* 🔠\n\n` + out.trimEnd();
}

export function sopaHtml({grid, palabra}, {titulo = 'SOPA DE LETRAS', encuentra = 'Encuentra', arrastra = 'Arrastra el dedo sobre la palabra para seleccionarla', responde = 'Responde en el chat'} = {}) {
  const lado = grid.length;
  const rows = JSON.stringify(grid.map((r) => r.join('')));
  // Tablero grande y centrado, sin ocupar toda la pantalla: ancho fluido
  // con tope, celdas 1fr y margen alrededor (pedido de Bruno 2026-12-25).
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent;user-select:none}
html,body{margin:0;padding:0;font-family:Arial,sans-serif;background:#0d0721;color:#fff}
body{display:flex;justify-content:center;align-items:flex-start;min-height:100vh}
.wrap{width:min(94vw,440px);margin:14px auto;padding:16px 14px 14px;border-radius:18px;background:linear-gradient(160deg,#2b1454,#120a24);box-shadow:0 10px 34px rgba(0,0,0,.55)}
h1{margin:0;text-align:center;font-size:clamp(19px,5.4vw,26px);letter-spacing:1px}
.sub{text-align:center;font-size:clamp(13px,3.8vw,17px);color:#d8c8ff;margin:5px 0 4px}
.hint{text-align:center;font-size:clamp(12px,3.4vw,15px);color:#ffe58a;margin:0 0 12px;font-weight:700}
#board{display:grid;grid-template-columns:repeat(${lado},1fr);grid-template-rows:repeat(${lado},1fr);width:100%;aspect-ratio:1;margin:auto;touch-action:none;border-radius:10px;overflow:hidden}
.cell{display:flex;align-items:center;justify-content:center;font-size:clamp(14px,4.6vw,23px);font-weight:700;border:1px solid #4b3480;background:#241243}
.cell.sel{background:#f5c542;color:#241243}.cell.found{background:#22c55e;color:#062b14}
#msg{text-align:center;font-size:clamp(13px,3.8vw,17px);font-weight:700;margin-top:12px;color:#ffe58a;min-height:1.3em}
</style></head><body><div class="wrap">
<h1>${esc(titulo)}</h1><div class="sub">${esc(encuentra)}: <b>${esc(palabra)}</b></div>
<div class="hint">👆 ${esc(arrastra)}</div>
<div id="board"></div><div id="msg">👆 ${esc(arrastra)}</div></div>
<script>
var rows=${rows},word=${JSON.stringify(palabra)},start=null,sel=[],done=false;
var board=document.getElementById('board'),msg=document.getElementById('msg');
rows.forEach(function(row,r){row.split('').forEach(function(ch,c){var d=document.createElement('div');d.className='cell';d.textContent=ch;d.dataset.r=r;d.dataset.c=c;board.appendChild(d)})});
function cells(){return Array.prototype.slice.call(board.children)}
function at(x,y){var e=document.elementFromPoint(x,y);return e&&e.classList&&e.classList.contains('cell')?e:null}
function line(a,b){var r1=+a.dataset.r,c1=+a.dataset.c,r2=+b.dataset.r,c2=+b.dataset.c,dr=Math.sign(r2-r1),dc=Math.sign(c2-c1),n=Math.max(Math.abs(r2-r1),Math.abs(c2-c1));if(r1!==r2&&c1!==c2&&Math.abs(r2-r1)!==Math.abs(c2-c1))return[];var out=[];for(var i=0;i<=n;i++)out.push(cells()[(r1+dr*i)*${lado}+c1+dc*i]);return out}
function paint(){cells().forEach(function(e){e.classList.remove('sel')});sel.forEach(function(e){e.classList.add('sel')})}
board.addEventListener('pointerdown',function(e){if(done)return;start=at(e.clientX,e.clientY);sel=start?[start]:[];paint();e.preventDefault()});
board.addEventListener('pointermove',function(e){if(!start)return;var end=at(e.clientX,e.clientY);if(end){sel=line(start,end);paint()}e.preventDefault()});
function finish(){if(!start)return;var text=sel.map(function(e){return e.textContent}).join(''),rev=text.split('').reverse().join('');if(text===word||rev===word){done=true;var first=text===word?sel[0]:sel[sel.length-1];sel.forEach(function(e){e.classList.add('found')});msg.textContent='✅ ${esc(responde)}: '+first.dataset.r+' '+first.dataset.c}else{msg.textContent='❌ '+text}start=null;sel=[];paint()}
board.addEventListener('pointerup',finish);board.addEventListener('pointercancel',finish);
</script></body></html>`;
}

// Variante B: embedded screen con primitiva HTML (la que Bruno verificó que
// deja seleccionar). Se envía como reenvío de Meta AI.
export async function enviarSopaWidget(conn, chat, html, {titulo = 'Presiona para jugar Sopa de Letras 🔮'} = {}) {
  const data = {
    response_id: 'SopaMystic',
    sections: [{__typename: 'GenAIUnifiedResponseSection', view_model: {
      __typename: 'GenAISingleLayoutViewModel',
      primitive: {__typename: 'GenAIBotProgressStatusPrimitive', title: titulo, is_in_progress: true}
    }}],
    embedded_screens: [{title: 'Preview', content: [{
      __typename: 'FOAIDNixelButtonSheets',
      tabs: [{id: 'tab_0', tab_header: 'Widget', sections: [{
        __typename: 'GenAIUnifiedResponseSection', view_model: {
          __typename: 'GenAISingleLayoutViewModel',
          primitive: {__typename: 'GenAIaeacdsnwHtmlPrimitive', payload: html, url: 'https://example.com', trusted_sources: ['example.com']}
        }}], step_entries: []}]
    }]}]
  };
  await conn.relayMessage(chat, {
    messageContextInfo: {deviceListMetadata: {}, deviceListMetadataVersion: 2, botMetadata: {messageDisclaimerText: '', richResponseSourcesMetadata: {}}},
    botForwardedMessage: {message: {richResponseMessage: {
      messageType: 1,
      unifiedResponse: {data: Buffer.from(JSON.stringify(data)).toString('base64')},
      contextInfo: {forwardingScore: 1, isForwarded: true, forwardedAiBotMessageInfo: {botJid: '0@bot'}, forwardOrigin: 4}
    }}}
  }, {messageId: await conn.generateMessageTag()});
}

export async function sopaImagen({grid, palabra}, {titulo = 'SOPA DE LETRAS'} = {}) {
  const lado = grid.length;
  const W = 1200;
  const top = 170;
  const cell = Math.floor((W - 160) / lado);
  const x0 = Math.floor((W - cell * lado) / 2);
  let cells = '';
  for (let i = 0; i < lado; i++) {
    cells += `<text x="${x0 - 34}" y="${top + i * cell + cell * 0.68}" font-size="34" fill="#d8c8ff" text-anchor="middle" font-family="Arial" font-weight="bold">${i}</text>`;
    cells += `<text x="${x0 + i * cell + cell / 2}" y="${top - 18}" font-size="34" fill="#d8c8ff" text-anchor="middle" font-family="Arial" font-weight="bold">${i}</text>`;
    for (let j = 0; j < lado; j++) {
      cells += `<rect x="${x0 + j * cell}" y="${top + i * cell}" width="${cell}" height="${cell}" fill="${(i + j) % 2 ? '#241243' : '#2d1854'}" stroke="#4b3480" stroke-width="2"/>`;
      cells += `<text x="${x0 + j * cell + cell / 2}" y="${top + i * cell + cell * 0.7}" font-size="${Math.floor(cell * 0.52)}" fill="#ffffff" text-anchor="middle" font-family="Arial" font-weight="bold">${esc(grid[i][j])}</text>`;
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${top + cell * lado + 70}">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2b1454"/><stop offset="1" stop-color="#120a24"/></linearGradient></defs>
<rect width="100%" height="100%" fill="url(#g)"/>
<text x="${W / 2}" y="72" font-size="54" fill="#ffffff" text-anchor="middle" font-family="Arial" font-weight="bold">${esc(titulo)}</text>
<text x="${W / 2}" y="126" font-size="40" fill="#ffe58a" text-anchor="middle" font-family="Arial" font-weight="bold">${esc(palabra.split('').join(' '))}</text>
${cells}</svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}
