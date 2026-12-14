import { join, dirname } from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import { setupMaster, fork } from 'cluster';
import cfonts from 'cfonts';
import readline from 'readline';
import yargs from 'yargs';
import chalk from 'chalk'; 
// Cargar .env raíz ANTES que config.js: el proceso principal forkea
// main.js y el hijo hereda estas variables; main.js también lo importa.
import './src/libraries/loadenv.js';
import './config.js';
import { hasExistingSession, SINGLE_FILE } from './src/libraries/auth-state.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const require = createRequire(__dirname);
const { say } = cfonts;
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
let isRunning = false;
let childProcess = null;

const question = (texto) => new Promise((resolver) => rl.question(texto, resolver));

console.log(chalk.yellow.bold('—◉ㅤIniciando sistema...'));

function verificarSesion() {
  // Hay sesión registrada si existe el archivo único (MysticSession.json).
  // Con el archivo único ya no hace falta preguntar por QR/código al arrancar.
  return hasExistingSession(SINGLE_FILE);
}

function formatearNumeroTelefono(numero) {
  let formattedNumber = numero.replace(/[^\d+]/g, '');
  if (formattedNumber.startsWith('+52') && !formattedNumber.startsWith('+521')) {
    formattedNumber = formattedNumber.replace('+52', '+521');
  } else if (formattedNumber.startsWith('52') && !formattedNumber.startsWith('521')) {
    formattedNumber = `+521${formattedNumber.slice(2)}`;
  } else if (formattedNumber.startsWith('52') && formattedNumber.length >= 12) {
    formattedNumber = `+${formattedNumber}`;
  } else if (!formattedNumber.startsWith('+')) {
    formattedNumber = `+${formattedNumber}`;
  }
  return formattedNumber;
}

function esNumeroValido(numeroTelefono) {
  const regex = /^\+\d{7,15}$/;
  return regex.test(numeroTelefono);
}

async function start(file) {
  if (isRunning) return;
  isRunning = true;

  say('The Mystic\nBot', {
    font: 'chrome',
    align: 'center',
    gradient: ['red', 'magenta'],
  });

  say(`Bot creado por Bruno Sobrino`, {
    font: 'console',
    align: 'center',
    gradient: ['red', 'magenta'],
  });

  if (verificarSesion()) {
    const args = [join(__dirname, file), ...process.argv.slice(2)];
    setupMaster({ exec: args[0], args: args.slice(1) });
    forkProcess(file);
    return;
  }

  // Los scripts `npm run qr` / `npm run code` pasan el método como argumento
  // (`node index.js qr` / `node index.js code`). Antes se ignoraba y siempre
  // se preguntaba de forma interactiva; ahora el flag manda y solo se pregunta
  // el número cuando hace falta. También se acepta --method=qr|code y --phone=.
  const argv = process.argv.slice(2);
  const flagMethod = argv.includes('code') || argv.includes('--method=code') ? 'code'
    : argv.includes('qr') || argv.includes('--method=qr') ? 'qr' : null;
  const hasMethodFlag = argv.some((a) => a.startsWith('--method='));
  const hasPhoneFlag = argv.some((a) => a.startsWith('--phone='));

  if (flagMethod === 'qr') {
    if (!hasMethodFlag) process.argv.push('--method=qr');
  } else if (flagMethod === 'code') {
    let numeroTelefono = formatearNumeroTelefono((argv.find((a) => a.startsWith('--phone=')) || '').slice('--phone='.length));
    if (!hasPhoneFlag || !esNumeroValido(numeroTelefono)) {
      const phoneNumber = await question(chalk.yellowBright.bold('\n—◉ㅤEscriba su número de WhatsApp:\n') + chalk.white.bold('◉ㅤEjemplo: +5219996125657\n—> '));
      numeroTelefono = formatearNumeroTelefono(phoneNumber);
      if (!esNumeroValido(numeroTelefono)) {
        console.log(chalk.bgRed(chalk.white.bold('[ ERROR ] Número inválido. Asegúrese de haber escrito su numero en formato internacional y haber comenzado con el código de país.\n—◉ㅤEjemplo:\n◉ +5219996125657\n')));
        process.exit(0);
      }
      process.argv = process.argv.filter((a) => !a.startsWith('--phone='));
      process.argv.push('--phone=' + numeroTelefono);
    }
    if (!hasMethodFlag) process.argv.push('--method=code');
  } else {
    const opcion = await question(chalk.yellowBright.bold('—◉ㅤSeleccione una opción (solo el numero):\n') + chalk.white.bold('1. Con código QR\n2. Con código de texto de 8 dígitos\n—> '));

    if (opcion === '2') {
      const phoneNumber = await question(chalk.yellowBright.bold('\n—◉ㅤEscriba su número de WhatsApp:\n') + chalk.white.bold('◉ㅤEjemplo: +5219996125657\n—> '));
      const numeroTelefono = formatearNumeroTelefono(phoneNumber);

      if (!esNumeroValido(numeroTelefono)) {
        console.log(chalk.bgRed(chalk.white.bold('[ ERROR ] Número inválido. Asegúrese de haber escrito su numero en formato internacional y haber comenzado con el código de país.\n—◉ㅤEjemplo:\n◉ +5219996125657\n')));
        process.exit(0);
      }

      process.argv = process.argv.filter((a) => !a.startsWith('--phone='));
      process.argv.push('--phone=' + numeroTelefono);
      process.argv.push('--method=code');
    } else if (opcion === '1') {
      process.argv.push('--method=qr');
    }
  }
  
  const args = [join(__dirname, file), ...process.argv.slice(2)];
  setupMaster({ exec: args[0], args: args.slice(1) });
  forkProcess(file);
}

function forkProcess(file) {
  childProcess = fork();

  childProcess.on('message', (data) => {
    console.log(chalk.green.bold('—◉ㅤRECIBIDO:'), data);
    switch (data) {
      case 'reset':
        console.log(chalk.yellow.bold('—◉ㅤSolicitud de reinicio recibida...'));
        childProcess.removeAllListeners();
        childProcess.kill('SIGTERM');
        isRunning = false;
        setTimeout(() => start(file), 1000);
        break;
      case 'uptime':
        childProcess.send(process.uptime());
        break;
    }
  });

  childProcess.on('exit', (code, signal) => {
    console.log(chalk.yellow.bold(`—◉ㅤProceso secundario terminado (${code || signal})`));
    isRunning = false;
    childProcess = null;
    
    if (code !== 0 || signal === 'SIGTERM') {
      console.log(chalk.yellow.bold('—◉ㅤReiniciando proceso...'));
      setTimeout(() => start(file), 1000);
    }
  });

  const opts = yargs(process.argv.slice(2)).argv;
  if (!opts.test) {
    // forkProcess se vuelve a ejecutar en cada reinicio y cada vez se
    // registraba otro listener en 'line' sin quitar el anterior: los
    // mensajes de consola se emitían duplicados (uno por reinicio).
    rl.removeAllListeners('line');
    rl.on('line', (line) => {
      childProcess.emit('message', line.trim());
    });
  }
}

try {
  start('main.js');
} catch (error) {
  console.error(chalk.red.bold('[ ERROR CRÍTICO ]:'), error);
  process.exit(1);
}
