import { spawn } from 'node:child_process';

const SIZE = 512;
const MAX_TEXT = 120;
const FONT = "'DejaVu Sans','Noto Sans','Noto Color Emoji',Arial,sans-serif";

const escapeXml = (value) => String(value)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&apos;');

// Ancho aproximado en em: suficiente para partir líneas sin depender de
// una API/canvas. Los caracteres anchos (CJK/emoji) cuentan doble.
function textWidth(value) {
  let width = 0;
  for (const char of value) {
    if (/\s/.test(char)) width += 0.32;
    else if (/[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]|\p{Extended_Pictographic}/u.test(char)) width += 1;
    else if (/[ilIjtfr.,:;|'!]/.test(char)) width += 0.34;
    else if (/[mwMW@#%]/.test(char)) width += 0.92;
    else width += 0.62;
  }
  return width;
}

function wrapText(text, maxWidth) {
  const lines = [];
  for (const paragraph of text.split(/\n+/)) {
    let line = '';
    for (const word of paragraph.trim().split(/\s+/).filter(Boolean)) {
      const candidate = line ? `${line} ${word}` : word;
      if (line && textWidth(candidate) > maxWidth) {
        lines.push(line);
        line = word;
      } else {
        line = candidate;
      }
      // Palabra sola demasiado larga: se parte por caracteres.
      while (textWidth(line) > maxWidth && [...line].length > 1) {
        let cut = '';
        for (const char of line) {
          if (cut && textWidth(cut + char) > maxWidth) break;
          cut += char;
        }
        lines.push(cut);
        line = line.slice(cut.length);
      }
    }
    if (line) lines.push(line);
  }
  return lines.slice(0, 8);
}

function layout(text) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT);
  if (!clean) throw new Error('texto vacío');
  // Busca el tamaño más grande que quepa en 512x512 con margen.
  for (let fontSize = 112; fontSize >= 30; fontSize -= 4) {
    const maxWidth = 452 / fontSize;
    const lines = wrapText(clean, maxWidth);
    const joined = lines.join(' ');
    if (joined.replace(/\s+/g, ' ').length < clean.length && fontSize > 30) continue;
    if (lines.length * fontSize * 1.16 <= 452) return { lines, fontSize };
  }
  const lines = wrapText(clean, 452 / 30);
  return { lines, fontSize: 30 };
}

export function textStickerSvg(text, { color = '#111111', stroke = '#ffffff', scale = 1, rotate = 0 } = {}) {
  const { lines, fontSize } = layout(text);
  const lineHeight = fontSize * 1.16;
  const firstY = SIZE / 2 - ((lines.length - 1) * lineHeight) / 2;
  const tspans = lines.map((line, index) =>
    `<tspan x="256" y="${(firstY + index * lineHeight).toFixed(1)}">${escapeXml(line)}</tspan>`,
  ).join('');
  const strokeWidth = Math.max(2, fontSize / 14);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">
  <g transform="translate(256 256) rotate(${rotate}) scale(${scale}) translate(-256 -256)">
    <text text-anchor="middle" dominant-baseline="central" font-family="${FONT}" font-size="${fontSize}" font-weight="800" fill="${color}" stroke="${stroke}" stroke-width="${strokeWidth}" paint-order="stroke" stroke-linejoin="round">${tspans}</text>
  </g>
</svg>`;
}

async function sharpPng(svg) {
  const { default: sharp } = await import('sharp');
  return sharp(Buffer.from(svg)).png().toBuffer();
}

export async function createTextSticker(text, { color = '#111111' } = {}) {
  const { default: sharp } = await import('sharp');
  return sharp(Buffer.from(textStickerSvg(text, { color })))
    .webp({ quality: 90, alphaQuality: 100 })
    .toBuffer();
}

const RAINBOW = ['#ff2d55', '#ff9500', '#ffcc00', '#34c759', '#00c7be', '#007aff', '#af52de', '#ff2d95'];

function ffmpegAnimatedWebp(frames) {
  return new Promise((resolve, reject) => {
    const ff = spawn('ffmpeg', [
      '-y', '-framerate', '10', '-f', 'image2pipe', '-i', 'pipe:0',
      '-vf', 'scale=512:512:flags=lanczos,format=rgba',
      '-c:v', 'libwebp_anim', '-loop', '0', '-lossless', '0', '-q:v', '75',
      '-compression_level', '4', '-f', 'webp', 'pipe:1',
    ], { stdio: ['pipe', 'pipe', 'pipe'] });
    const out = [];
    let err = '';
    ff.stdout.on('data', (chunk) => out.push(chunk));
    ff.stderr.on('data', (chunk) => { err = (err + chunk).slice(-2000); });
    ff.on('error', reject);
    ff.on('close', (code) => {
      const buffer = Buffer.concat(out);
      if (code === 0 && buffer.length) resolve(buffer);
      else reject(new Error(`ffmpeg attp (${code}): ${err.slice(-300)}`));
    });
    for (const frame of frames) ff.stdin.write(frame);
    ff.stdin.end();
  });
}

export async function createAnimatedTextSticker(text) {
  const frames = [];
  for (let i = 0; i < 16; i++) {
    const wave = Math.sin((i / 16) * Math.PI * 2);
    frames.push(await sharpPng(textStickerSvg(text, {
      color: RAINBOW[i % RAINBOW.length],
      scale: 1 + wave * 0.045,
      rotate: wave * 2.5,
    })));
  }
  return ffmpegAnimatedWebp(frames);
}
