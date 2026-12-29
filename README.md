<p align="center">
 <img width="180px" src="https://i.ibb.co/Qn1W6cP/image.png" align="center"/>
 <h2 align="center">TheMystic-Bot-MD</h2>
 <p align="center">v2.0 2027 · Baileys2027</p>
 <p align="center">Un bot para la plataforma de WhatsApp automatizado, basado especialmente en Node.js, que permite realizar múltiples funciones y personalizaciones en la plataforma. Ahora en su versión <strong>v2.0 2027</strong>, con <strong>Baileys2027</strong>.</p>
</p>

<p align="center">
  <a href="https://github.com/BrunoSobrino/TheMystic-Bot-MD/graphs/contributors">
    <img alt="GitHub Contributors" src="https://img.shields.io/github/contributors/BrunoSobrino/TheMystic-Bot-MD?style=for-the-badge" />
  </a>
  <a href="https://github.com/BrunoSobrino/TheMystic-Bot-MD/issues">
    <img alt="GitHub Issues" src="https://img.shields.io/github/issues/BrunoSobrino/TheMystic-Bot-MD?style=for-the-badge" />
  </a>
  <a href="https://github.com/BrunoSobrino/TheMystic-Bot-MD/pulls">
    <img alt="GitHub Pull Requests" src="https://img.shields.io/github/issues-pr/BrunoSobrino/TheMystic-Bot-MD?style=for-the-badge" />
  </a>
  <a href="https://github.com/BrunoSobrino/TheMystic-Bot-MD/commits">
    <img alt="GitHub Commits" src="https://img.shields.io/github/commit-activity/m/BrunoSobrino/TheMystic-Bot-MD?style=for-the-badge" />
  </a>
  <a href="https://github.com/BrunoSobrino/TheMystic-Bot-MD">
    <img alt="GitHub Stars" src="https://img.shields.io/github/stars/BrunoSobrino/TheMystic-Bot-MD?style=for-the-badge" />
  </a>
  <a href="https://github.com/BrunoSobrino/TheMystic-Bot-MD/fork">
    <img alt="GitHub Forks" src="https://img.shields.io/github/forks/BrunoSobrino/TheMystic-Bot-MD?style=for-the-badge" />
  </a>
</p>

<p align="center">
  <a href="https://api.whatsapp.com/send?phone=5219999960767&text=.menu">Demostración</a>
  ·
  <a href="https://github.com/BrunoSobrino/TheMystic-Bot-MD/issues/new?assignees=&labels=Bug">Reportar un error</a>
  ·
  <a href="https://github.com/BrunoSobrino/TheMystic-Bot-MD/issues/new?assignees=&labels=Enhancement">Solicitar una característica</a>
</p>

<!-- <p align="center">
  <a href="/src/docs/README_en.md">English</a>
  ·
  <a href="/src/docs/README_pt-br.md">Português</a>
</p> -->

<p align="center">¡Ayuda a mantener nuestro proyecto activo con tu <a href="https://www.paypal.me/BrunoSob">donación</a> y contribuye la mejora de las funciones del bot para todos!</p>

# Despliegue, Soporte y Comunidad
- [Instalación y Ejecución Local](#instalación-y-ejecución-local)

  - [Instalación en Termux](#instalación-en-termux-android)
- [Contribuir](#contribuir)
- [Opciones de Despliegue](#opciones-de-despliegue)
  - [Despliegue en Cafirexos](#despliegue-en-cafirexos)
  - [Despliegue en BoxMineWorld](#despliegue-en-boxmineworld)
  - [Despliegue en Otros](#despliegue-en-otros)
- [Soporte y Comunidad](#soporte-y-comunidad)
  - [Comunidades de Ayuda](#guía-de-uso)
  - [Colaboradores](#colaboradores)
  - [Agradecimientos](#agradecimientos)
  - [Desarollador Principal](#desarollador-principal)

> ◇ **Nota:** estamos conscientes de que **existen** diferentes lugares que **no son oficiales** o **no tienen relación ni participación** de nuestro proyecto, para mantener la **seguridad** de nuestros **usuarios**, compartimos los lugares **oficiales** donde podrás ser uso de **nuestro bot**, **recibir asistencia**, entre otros términos de **utilidad o funcionalidad** del bot.

# Avisos Importantes

> [!IMPORTANT]\
> Este proyecto **no está afiliado, respaldado ni asociado de ninguna manera** con la plataforma de `WhatsApp`. la plataforma de `WhatsApp` es una subsidiaria registrada por `Meta Platforms Inc.`. Este bot es un **desarrollo independiente** y **no tiene ninguna relación oficial con la compañía**.

> [!IMPORTANT]\
> Este proyecto está **activo** como **v2.0 2027**, ahora con [Baileys2027](https://github.com/BrunoSobrino/Baileys2027), el fork de [Bruno Sobrino](https://github.com/BrunoSobrino). Las actualizaciones las publican Bruno y los **colaboradores**; si quieres aportar, revisa la [Guía de Contribución](CONTRIBUTING.md).


# Instalación y Ejecución Local

### Requisitos previos

- **Node.js** 18 o superior (con npm incluido).
- **ffmpeg** instalado en el sistema (necesario para conversiones de audio y vídeo). En Windows se instala con `winget install ffmpeg`; en Linux/Debian con `sudo apt install ffmpeg`; en Android/Termux con `pkg install ffmpeg`.

### Paso a paso

1. Clona el repositorio:

   ```bash
   git clone https://github.com/BrunoSobrino/TheMystic-Bot-MD.git
   cd TheMystic-Bot-MD
   ```

2. Instala las dependencias:

   ```bash
   npm install
   ```

   > Si aparecen errores relacionados con `puppeteer` puedes ignorarlos: es una dependencia opcional.

3. Configura el bot editando el archivo `config.js` (owner, packname, API keys, etc.).

4. Inicia el bot para generar el código QR de sesión:

   ```bash
   npm start
   ```

   Escanea el QR con WhatsApp > Dispositivos vinculados. Para reconectar en el futuro, basta con volver a ejecutar `npm start`.

   Métodos de conexión alternativos:

   | Comando | Descripción |
   | --- | --- |
   | `npm start` | Conexión por código QR |
   | `npm run qr` | Fuerza la conexión por código QR |
   | `npm run code` | Conexión por código de 8 dígitos |

5. ¡Listo! Envía `.menu` al número del bot para ver los comandos disponibles.

> [!TIP]\
> Si tu bot se cae al reiniciar o por inactividad, revisa los issues abiertos o consulta las [comunidades de asistencia](#comunidades-de-asistencia): muchos problemas de sesión ya tienen solución documentada.

### Instalación en Termux (Android)

En Android el instalador es una sola línea, 100% automático (sin preguntas de sí/no). Solo copia y pega esto en Termux:

```bash
curl -fsSL https://raw.githubusercontent.com/BrunoSobrino/TheMystic-Bot-MD/master/Termux.sh | bash
```

Al final elige cómo vincular WhatsApp: **1** con código QR (funciona con WhatsApp Business) o **2** con código de texto personalizado **MYSTIC** de 8 dígitos. Si el menú 1/2 no responde, pulsa **Ctrl+C** y corre `bash ~/mystic.sh` directamente desde el prompt.

Para volver a arrancar el bot usa `bash ~/mystic.sh` (o `bash ~/mystic-pm2.sh` para segundo plano con PM2). Para borrar la sesión y re-vincular, `rm -f ~/mystic/MysticSession.json`: la sesión es un solo archivo (`MysticSession.json`).

Guía completa con solución de errores en [GitHub Pages](https://brunosobrino.github.io/TheMystic-Bot-MD/).

### Comandos de uso diario en Termux

Cada comando va en su propio bloque, con su botón de copiar.

**Iniciar el bot:**

```bash
bash ~/mystic.sh
```

**Iniciar con PM2 (segundo plano):**

```bash
bash ~/mystic-pm2.sh
```

Al cerrar y volver a abrir Termux, PM2 no revive solo: corre de nuevo `bash ~/mystic-pm2.sh`.

**Ver si está vivo:**

```bash
pm2 list
```

**Ver los logs:**

```bash
pm2 logs mystic
```

**Actualizar el bot:**

```bash
cd ~/mystic && git pull
```

Y luego:

```bash
pm2 restart mystic
```

O vuelve a correr el instalador:

```bash
curl -fsSL https://raw.githubusercontent.com/BrunoSobrino/TheMystic-Bot-MD/master/Termux.sh | bash
```

**Si cambió Baileys:**

```bash
cd ~/mystic
```

```bash
rm -rf node_modules/baileys && npm install
```

```bash
pm2 restart mystic
```

**Borrar la sesión:**

```bash
bash ~/mystic-reset.sh
```

Te pide escribir **SI**. Después vincula de nuevo:

```bash
bash ~/mystic.sh
```

O a mano (con el bot parado):

```bash
rm -f ~/mystic/MysticSession.json
```

**Parar el bot:**

```bash
pm2 stop mystic
```

**Ver la consola en vivo:**

```bash
bash ~/mystic.sh
```

Si el bot está corriendo con PM2, primero páralo con `pm2 stop mystic` para no tener dos bots a la vez.

# Contribuir

¿Quieres aportar al proyecto? Revisa la [Guía de Contribución](CONTRIBUTING.md) donde encontrarás:

- Cómo reportar bugs y solicitar características.
- El flujo completo de pull requests (fork, ramas, commits convencionales).
- La estructura del proyecto y cómo crear plugins correctamente.
- El checklist para que tu PR sea aceptada.

# Opciones de despliegue

## Despliegue en Cafirexos

<a href="https://cafirexos.com">
  <img width="180px" src="https://cdn.cafirexos.com/logos/logo_cfros_2000x2000.png"/>
</a>

<details>
 <summary><b>:paperclip: Enlaces Importantes</b></summary>

- [Sitio web](https://cafirexos.com/)
- [Portal de facturación](https://billing.cafirexos.com)
- [Panel de control](https://panel.cafirexos.com)
- [Centro de ayuda](https://help.cafirexos.com)
- [Estado de infraestructura](https://status.cafirexos.com)
- [Canal de WhatsApp](https://links.cafirexos.com/whatsapp/canal)
- [WhatsApp +504 3335-8771](https://wa.me/50433358771)
- [Otros medios](https://cafirexos.com/contacto)

</details>

## Despliegue en BoxMineWorld

<a href="https://boxmineworld.com">
  <img width="180px" src="https://i.ibb.co/sFygw8p/favicon.png"/>
</a>

<details>
 <summary><b>:paperclip: Enlaces Importantes</b></summary>

- **Sitio Web:** [boxmineworld.com](https://boxmineworld.com)
- **Área de Clientes:** [dash.boxmineworld.com](https://dash.boxmineworld.com)
- **Panel de Control:** [panel.boxmineworld.com](https://panel.boxmineworld.com)
- **Documentación:** [docs.boxmineworld.com](https://docs.boxmineworld.com)
- **Comunidad de Discord:** [¡Únete aquí!](https://discord.gg/84qsr4v)

</details>

## Despliegue en otras plataformas

En esta sección encontrarás **botones de despliegue** que te permitirán implementar el proyecto en distintos entornos con un solo clic. Este proceso es **automático** y no requiere configuraciones manuales adicionales. Simplemente selecciona la plataforma deseada y haz clic en el botón correspondiente para **desplegar** tu proyecto de manera rápida y sencilla.

[![Open in Codespaces](https://github.com/codespaces/badge.svg)](https://github.com/codespaces/new?skip_quickstart=true&machine=basicLinux32gb&repo=514876515&ref=master&geo=EuropeWest)
[![Deploy to Glitch](https://binbashbanana.github.io/deploy-buttons/buttons/remade/glitch.svg)](https://glitch.com/edit/#!/import/github/BrunoSobrino/TheMystic-Bot-MD)
[![Deploy to Koyeb](https://binbashbanana.github.io/deploy-buttons/buttons/remade/koyeb.svg)](https://app.koyeb.com/deploy?type=git&name=themystic-bot-md&repository=https://github.com/BrunoSobrino/TheMystic-Bot-MD)
[![Run on Repl.it](https://binbashbanana.github.io/deploy-buttons/buttons/remade/replit.svg)](https://repl.it/github/BrunoSobrino/TheMystic-Bot-MD)
[![Deploy to Render](https://binbashbanana.github.io/deploy-buttons/buttons/remade/render.svg)](https://dashboard.render.com/blueprint/new?repo=https://github.com/BrunoSobrino/TheMystic-Bot-MD)
[![Deploy to Termux](https://img.shields.io/badge/Android-3DDC84?style=for-the-badge&logo=android&logoColor=white)](https://brunosobrino.github.io/TheMystic-Bot-MD/)
[![Deploy to Linux](https://img.shields.io/badge/Linux-black?style=for-the-badge&logo=linux&logoColor=white)](https://brunosobrino.github.io/TheMystic-Bot-MD/)
[![Deploy to Windows](https://img.shields.io/badge/Windows-0078D6?style=for-the-badge&logo=windows&logoColor=white)](https://brunosobrino.github.io/TheMystic-Bot-MD/)

<!-- [![Deploy to Vercel](https://binbashbanana.github.io/deploy-buttons/buttons/remade/vercel.svg)](https://vercel.com/new/clone?repository-url=https://github.com/BrunoSobrino/TheMystic-Bot-MD) -->

# Soporte y Comunidad

## Comunidades de Asistencia

En este espacio podrás encontrar diversas **comunidades de asistencia** donde podrás **resolver tus dudas**, **compartir experiencias** y **colaborar** con otros usuarios. Únete a la comunidad que mejor se adapte a tus necesidades y forma parte de un **entorno de apoyo mutuo**.

<table>

| Plataforma | Tipo | Idioma | Enlace |
| --- | --- | --- |--- |
| WhatsApp | Canal | Español | [¡Únete aquí!](https://whatsapp.com/channel/0029Vaein6eInlqIsCXpDs3y) |
| WhatsApp | Grupo de soporte, ayuda y uso del Bot | Español | [¡Únete aquí!](https://chat.whatsapp.com/L01DpTxagupBsmC794pnTH?s=cl&p=a&iam=2) |

</table>

## Colaboradores

Conoce a los **colaboradores** que han aportado al desarrollo de este proyecto. Su apoyo ha sido clave para **mejorar** y **expandir** las funcionalidades del proyecto.

<a href="https://github.com/BrunoSobrino/TheMystic-Bot-MD/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=BrunoSobrino/TheMystic-Bot-MD" /> 
</a>

## Agradecimientos

<a href="https://github.com/BochilGaming/games-wabot-md/tree/multi-device">
  <img src="https://i.ibb.co/CMpM8pk/Bochil-Gaming.png" width="180px"/>
</a>

## Desarollador Principal

<a href="https://github.com/BrunoSobrino">
  <img src="https://i.ibb.co/Qn1W6cP/image.png" width="180px"/>
</a>
