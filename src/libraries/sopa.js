// Sopa de letras: widget HTML tocable (variante B verificada en vivo el
// 2026-12-25: embedded screen GenAIaeacdsnwHtmlPrimitive), imagen fija con
// sharp como fallback y tablero de texto como último recurso. El widget es
// El WebView de Meta bloquea toda salida del widget (verificado
// 2026-12-25: fetch, beacon, imagen, enlaces, deep-links), así que la
// tarjeta final trae botón para copiar el comando de reclamo y el
// jugador lo pega/envía en el chat; el bot valida y premia.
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

export function sopaHtml({grid, palabra}, {sesion = null, segundos = 180} = {}) {
  const lado = grid.length;
  const rows = JSON.stringify(grid.map((r) => r.join('')));
  // Diseño final aprobado por Bruno (2026-12-25): animado, centrado con
  // márgenes sin ocupar toda la pantalla, sin bloque inferior, final
  // FELICIDADES/FINALIZADO con trofeo y confeti. Al encontrar la palabra
  // muestra botón Copiar con el comando `.sopa fila columna` y el texto
  // seleccionable: el jugador lo pega y envía en el chat para premiar.
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent;user-select:none}
html,body{margin:0;min-height:100%;font-family:Arial,sans-serif;background:#090514;color:#fff}
body{display:flex;justify-content:center;align-items:flex-start;padding:22px 16px 28px}
.wrap{position:relative;overflow:hidden;width:min(92vw,390px);margin:0 auto;padding:18px 16px 20px;border:2px solid #f5c542;border-radius:26px;background:linear-gradient(165deg,#35166d,#1b0d3d 55%,#0d0620);text-align:center;animation:borderGlow 2.4s ease-in-out infinite alternate}
.wrap:before{content:"";position:absolute;inset:0;pointer-events:none;opacity:.32;background-image:radial-gradient(circle,#fff 1px,transparent 1.6px),radial-gradient(circle,#ffe58a 1px,transparent 1.6px),radial-gradient(circle,#c4b5fd 1.2px,transparent 1.8px);background-size:54px 54px,76px 76px,96px 96px;animation:stars 6s linear infinite}
.wrap>*{position:relative;z-index:1}
@keyframes borderGlow{from{box-shadow:0 14px 38px rgba(0,0,0,.55),0 0 12px rgba(245,197,66,.25)}to{box-shadow:0 18px 48px rgba(0,0,0,.65),0 0 30px rgba(168,85,247,.55)}}
@keyframes stars{to{background-position:54px 54px,98px 106px,141px 108px;opacity:.55}}
@keyframes floaty{0%,100%{transform:translateY(0) rotate(-3deg)}50%{transform:translateY(-6px) rotate(3deg)}}
@keyframes shimmer{to{background-position:200% center}}
@keyframes pulseSel{from{transform:scale(1)}to{transform:scale(1.1);box-shadow:0 0 14px rgba(245,197,66,.95)}}
@keyframes foundPop{0%{transform:scale(.75)}55%{transform:scale(1.18)}100%{transform:scale(1)}}
@keyframes confettiFall{0%{opacity:0;transform:translate3d(0,-12px,0)}15%{opacity:1}100%{opacity:0;transform:translate3d(var(--drift),520px,0) rotate(680deg)}}
@keyframes winnerIn{0%{opacity:0;transform:scale(.72) translateY(24px)}55%{opacity:1;transform:scale(1.06)}100%{opacity:1;transform:scale(1)}}
@keyframes trophyBounce{0%,100%{transform:translateY(0) rotate(-4deg)}50%{transform:translateY(-10px) rotate(4deg) scale(1.08)}}
@keyframes glowPulse{from{box-shadow:0 0 18px rgba(245,197,66,.35)}to{box-shadow:0 0 42px rgba(245,197,66,.75)}}
.logo{font-size:32px;line-height:1;animation:floaty 2.6s ease-in-out infinite}
.brand{margin-top:7px;font-size:21px;font-weight:900;letter-spacing:2px;background:linear-gradient(90deg,#ffe58a,#fff,#f5c542,#c4b5fd,#ffe58a);background-size:200% auto;-webkit-background-clip:text;background-clip:text;color:transparent;animation:shimmer 3s linear infinite}
.title{margin-top:3px;font-size:15px;font-weight:800;letter-spacing:3px}
.powered{margin-top:5px;font-size:11px;color:#d8c8ff}
.divider{height:1px;margin:14px 8px;background:linear-gradient(90deg,transparent,#f5c542,transparent)}
.words{display:flex;justify-content:center;gap:6px;flex-wrap:wrap;margin-bottom:6px}
.word{padding:5px 9px;border:1px solid #7c5cc9;border-radius:999px;background:rgba(255,255,255,.08);font-size:11px;font-weight:800;animation:floaty 3.4s ease-in-out infinite}
.word.done{background:#22c55e;border-color:#86efac;color:#052e16;text-decoration:line-through}
#timer{font-size:13px;font-weight:900;color:#ffe58a;margin:4px 0 10px}
#board{display:grid;grid-template-columns:repeat(${lado},1fr);width:100%;max-width:350px;margin:0 auto;overflow:hidden;border:2px solid #6d4bc2;border-radius:16px;background:#170b35;touch-action:none}
.cell{aspect-ratio:1;display:flex;align-items:center;justify-content:center;border:1px solid rgba(124,92,201,.45);background:linear-gradient(145deg,#2a1554,#1c0e3d);font-size:clamp(13px,4.2vw,19px);font-weight:900}
.cell.sel{position:relative;z-index:2;background:#f5c542;color:#241243;animation:pulseSel .42s ease-in-out infinite alternate}
.cell.found{background:#22c55e;color:#052e16;animation:foundPop .5s ease}
#msg{min-height:24px;margin-top:13px;font-size:14px;font-weight:900;color:#ffe58a}
#confetti{position:absolute;inset:0;z-index:6;overflow:hidden;pointer-events:none}
.piece{position:absolute;top:-14px;width:7px;height:11px;border-radius:2px;opacity:0;animation:confettiFall 1.6s ease-in forwards}
#winner{position:absolute;inset:0;z-index:7;display:flex;align-items:center;justify-content:center;padding:24px;background:rgba(9,5,20,.58);opacity:0;visibility:hidden;pointer-events:none;transition:.35s}
#winner.show{opacity:1;visibility:visible;pointer-events:auto}
.winner-card{width:min(88%,320px);padding:26px 18px;border:2px solid #f5c542;border-radius:26px;background:linear-gradient(165deg,rgba(75,33,140,.97),rgba(13,6,32,.98));animation:glowPulse 1.4s ease-in-out infinite alternate}
#winner.show .winner-card{animation:winnerIn .75s cubic-bezier(.2,1.4,.35,1) both,glowPulse 1.4s .75s ease-in-out infinite alternate}
.trophy{font-size:58px;animation:trophyBounce 1.5s ease-in-out infinite}
.congrats{margin-top:12px;font-size:28px;font-weight:1000;background:linear-gradient(90deg,#ffe58a,#fff,#f5c542,#86efac,#ffe58a);background-size:200% auto;-webkit-background-clip:text;background-clip:text;color:transparent;animation:shimmer 2.2s linear infinite}
.finished{margin-top:6px;font-size:17px;font-weight:900;letter-spacing:3px}
.winner-sub{margin-top:10px;font-size:13px;line-height:1.5;color:#e9e2ff}
.stars-line{margin-top:14px;font-size:20px;letter-spacing:5px}
#claim-code{user-select:text;-webkit-user-select:text;margin-top:12px;padding:12px;border:2px dashed #f5c542;border-radius:14px;background:rgba(0,0,0,.35);font-size:20px;font-weight:900;letter-spacing:1px;color:#ffe58a}
#copy-btn{margin-top:12px;width:100%;padding:14px;border:0;border-radius:16px;background:linear-gradient(90deg,#f5c542,#ffe58a);color:#241243;font-size:16px;font-weight:1000;cursor:pointer}
#copy-btn:active{transform:scale(.97)}
#copy-status{min-height:20px;margin-top:8px;font-size:12px;font-weight:800;color:#86efac}
</style></head><body><div class="wrap"><div id="confetti"></div>
<div class="logo">🔮</div><div class="brand">THE MYSTIC BOT</div><div class="title">SOPA DE LETRAS</div>
<div class="powered">Powered by Bruno Sobrino</div><div class="divider"></div>
<div class="words"><span class="word" id="word-chip">${esc(palabra)}</span></div>
<div id="timer">⏱️ --:--</div>
<div id="board"></div><div id="msg">👆 Arrastra sobre la palabra</div>
<div id="winner"><div class="winner-card"><div class="trophy">🏆</div><div class="congrats">¡FELICIDADES!</div><div class="finished">FINALIZADO</div><div class="winner-sub" id="winner-sub">Copia el comando y envíalo en el chat para reclamar tu premio 🎁</div><div id="claim-code">.sopa …</div><button id="copy-btn" type="button">📋 Copiar y enviar</button><div id="copy-status"></div><div class="stars-line">⭐ ✨ ⭐</div></div></div>
</div><script>
var rows=${rows},word=${JSON.stringify(palabra)},start=null,sel=[],done=false;
var sesion=${JSON.stringify(sesion ? {id: sesion.id, token: sesion.token} : null)};
var board=document.getElementById('board'),msg=document.getElementById('msg'),winner=document.getElementById('winner'),wsub=document.getElementById('winner-sub');
var left=${Math.max(0, Math.floor(segundos))},timerEl=document.getElementById('timer');
function tick(){var m=Math.floor(left/60),s=left%60;timerEl.textContent='⏱️ '+(m<10?'0':'')+m+':'+(s<10?'0':'')+s;if(left>0){left--;setTimeout(tick,1000)}}
tick();
rows.forEach(function(row,r){row.split('').forEach(function(ch,c){var d=document.createElement('div');d.className='cell';d.textContent=ch;d.dataset.r=r;d.dataset.c=c;board.appendChild(d)})});
function cells(){return Array.prototype.slice.call(board.children)}
function at(x,y){var e=document.elementFromPoint(x,y);return e&&e.classList&&e.classList.contains('cell')?e:null}
function line(a,b){var r1=+a.dataset.r,c1=+a.dataset.c,r2=+b.dataset.r,c2=+b.dataset.c,dr=Math.sign(r2-r1),dc=Math.sign(c2-c1),n=Math.max(Math.abs(r2-r1),Math.abs(c2-c1));if(r1!==r2&&c1!==c2&&Math.abs(r2-r1)!==Math.abs(c2-c1))return[];var out=[];for(var i=0;i<=n;i++)out.push(cells()[(r1+dr*i)*${lado}+c1+dc*i]);return out}
function paint(){cells().forEach(function(e){e.classList.remove('sel')});sel.forEach(function(e){e.classList.add('sel')})}
function burst(amount){var box=document.getElementById('confetti'),colors=['#f5c542','#22c55e','#a855f7','#38bdf8','#fb7185','#fff'];for(var i=0;i<amount;i++){var p=document.createElement('i');p.className='piece';p.style.left=(Math.random()*100)+'%';p.style.background=colors[i%colors.length];p.style.animationDelay=(Math.random()*.35)+'s';p.style.setProperty('--drift',((Math.random()*110)-55)+'px');box.appendChild(p);setTimeout(function(el){return function(){el.remove()}}(p),2300)}}
function report(fila,columna){
  var code='.sopa '+fila+' '+columna;
  var codeEl=document.getElementById('claim-code'),btn=document.getElementById('copy-btn'),status=document.getElementById('copy-status');
  codeEl.textContent=code;
  function copied(){status.textContent='✅ ¡Copiado! Pégalo y envíalo en el chat 🎉';btn.textContent='✅ Copiado — pégalo en el chat'}
  function manual(){status.textContent='⚠️ No se pudo copiar solo: mantén presionado el comando, cópialo y envíalo en el chat';try{var range=document.createRange();range.selectNodeContents(codeEl);var selObj=window.getSelection();selObj.removeAllRanges();selObj.addRange(range)}catch(e){}}
  btn.onclick=function(){
    function fallback(){
      try{var ta=document.createElement('textarea');ta.value=code;ta.style.position='fixed';ta.style.opacity='0';document.body.appendChild(ta);ta.focus();ta.select();var ok=document.execCommand('copy');ta.remove();if(ok)copied();else manual()}catch(e){manual()}
    }
    if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(code).then(copied).catch(fallback)}else fallback();
  };
}
board.addEventListener('pointerdown',function(e){if(done)return;start=at(e.clientX,e.clientY);sel=start?[start]:[];paint();e.preventDefault()});
board.addEventListener('pointermove',function(e){if(done||!start)return;var end=at(e.clientX,e.clientY);if(end){sel=line(start,end);paint()}e.preventDefault()});
function finish(){if(done||!start)return;var text=sel.map(function(e){return e.textContent}).join(''),rev=text.split('').reverse().join('');
  if(text===word||rev===word){done=true;var first=text===word?sel[0]:sel[sel.length-1];sel.forEach(function(e){e.classList.add('found')});document.getElementById('word-chip').classList.add('done');msg.textContent='🏆 ¡Palabra encontrada!';burst(60);
    setTimeout(function(){winner.classList.add('show');burst(90);setTimeout(function(){burst(70)},450);setTimeout(function(){burst(50)},900)},420);
    report(+first.dataset.r,+first.dataset.c);
  }else{msg.textContent='❌ '+text}
  start=null;sel=[];paint()}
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
          primitive: {__typename: 'GenAIaeacdsnwHtmlPrimitive', payload: html, url: 'https://brunosobrino.tech', trusted_sources: ['brunosobrino.tech']}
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
