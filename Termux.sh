#!/bin/bash
# ─────────────────────────────────────────────────────────────────
#  Mystic Termux Installer — TheMystic-Bot-MD
#  100% AUTOMÁTICO (salvo elegir 1 o 2 para vincular WhatsApp la
#  primera vez). El usuario solo pega UNA línea en Termux.
#  Muestra avisos y un spinner con el tiempo para que nadie se
#  desespere mientras se instalan los módulos (lo más lento).
#
#  Uso (una sola línea):
#    curl -fsSL <URL-del-script> | bash
#
#  Lo que hace solo:
#    Termux + Node 20+ + herramientas + PM2 + clona el bot +
#    npm install con verificación y reintento forzado de Baileys
#    (GitHub) y aptoide + NDK (opcional, después de npm) + arranca el bot
#    (con menú 1/2 si no hay sesión).
#
#  Requisitos: Termux (F-Droid), Android 7+, ~2 GB libres.
#  Nota: termux-setup-storage muestra UN diálogo del sistema para
#  permitir el almacenamiento (se toca una vez en pantalla, no es
#  una pregunta en la terminal). Todo lo demás es automático.
# ─────────────────────────────────────────────────────────────────

set -u
export DEBIAN_FRONTEND=noninteractive
# Nada en este script lee del teclado salvo la elección 1/2 del primer
# vínculo, que se lee de /dev/tty (no de stdin, porque al correr con
# `curl ... | bash` stdin es el script). Todo lo demás es -y / --force.

BOT_DIR="$HOME/mystic"
BOT_REPO="https://github.com/BrunoSobrino/TheMystic-Bot-MD.git"
BAILEYS_REPO="github:BrunoSobrino/Baileys2027"
APTOIDE_REPO="github:DIEGO-OFC/dv-aptoide-scraper"
NDK_VER="r29"
NDK_URL="https://github.com/lzhiyong/termux-ndk/releases/download/android-ndk/android-ndk-${NDK_VER}-aarch64.tar.xz"
NDK_DIR="$HOME/android-ndk"
MIN_NODE_MAJOR=20
# En Termux /tmp NO se puede escribir (Termux usa $PREFIX/tmp). Elegimos un
# directorio temporal que sí se pueda escribir: $TMPDIR si existe y es
# escribible; si no, $HOME (en Termux siempre se puede escribir).
MYSTIC_TMP="${TMPDIR:-}"
if [ -n "$MYSTIC_TMP" ] && [ -d "$MYSTIC_TMP" ] && [ -w "$MYSTIC_TMP" ]; then
  MYSTIC_TMP="${MYSTIC_TMP%/}"
else
  MYSTIC_TMP="$HOME"
fi
LOG="$MYSTIC_TMP/mystic-install.log"
: > "$LOG" 2>/dev/null || true

C_RESET='\e[0m'; C_CYAN='\e[1;36m'; C_GREEN='\e[1;32m'
C_YELLOW='\e[1;33m'; C_RED='\e[1;31m'; C_MAG='\e[1;35m'; C_BLUE='\e[1;34m'

# Arte ASCII "MYSTIC" (FIGlet standard, 34 caracteres de ancho:
# cabe en la pantalla del celular sin pellizcar para minimizar).
banner() {
  clear 2>/dev/null || true
  echo -e "${C_CYAN}"
  echo -e ' __  ____   ______ _____ ___ ____ '
  echo -e '|  \/  \ \ / / ___|_   _|_ _/ ___|'
  echo -e '| |\/| |\ V /\___ \ | |  | | |    '
  echo -e '| |  | | | |  ___) || |  | | |___ '
  echo -e '|_|  |_| |_| |____/ |_| |___\____|'
  echo -e "${C_RESET}"
  echo -e "${C_MAG}        🔮  The Mystic - Bot  🔮${C_RESET}"
  echo -e "${C_YELLOW}     Instalador para Termux  •  100% automático${C_RESET}"
  echo -e "${C_CYAN}     ─────────────────────────────────${C_RESET}"
}
banner_listo() {
  echo -e "${C_GREEN}"
  echo -e ' _     ___ ____ _____ ___  '
  echo -e '| |   |_ _/ ___|_   _/ _ \ '
  echo -e '| |    | |\___ \ | || | | |'
  echo -e '| |___ | | ___) || || |_| |'
  echo -e '|_____|___|____/ |_| \___/ '
  echo -e "${C_RESET}"
}
# Recuadro para explicaciones importantes (p. ej. PM2).
box() {
  local title="$1"; shift
  echo -e "${C_CYAN}┌────────────────────────────────────────┐${C_RESET}"
  echo -e "${C_CYAN}│ ${C_YELLOW}$title${C_RESET}"
  echo -e "${C_CYAN}├────────────────────────────────────────┤${C_RESET}"
  for line in "$@"; do echo -e "${C_CYAN}│${C_RESET} $line"; done
  echo -e "${C_CYAN}└────────────────────────────────────────┘${C_RESET}"
}

TOTAL_STEPS=10
STEP_N=0
step() {
  STEP_N=$((STEP_N + 1))
  echo -e "\n${C_BLUE}╭─ ${C_GREEN}[${STEP_N}/${TOTAL_STEPS}] ▶ $1${C_RESET}"
}
notice() { echo -e "${C_YELLOW}   ⏳ $1${C_RESET}"; }
warn()   { echo -e "${C_YELLOW}⚠️  $1${C_RESET}"; }
err()    { echo -e "${C_RED}❌ $1${C_RESET}"; }
ok()     { echo -e "${C_GREEN}✅ $1${C_RESET}"; }
info()   { echo -e "${C_CYAN}   $1${C_RESET}"; }

# Ejecuta un comando largo mostrando un spinner + tiempo transcurrido.
run_with_spinner() {
  local msg="$1"; shift
  "$@" >>"$LOG" 2>&1 &
  local pid=$!
  local spin='|/-\'
  local i=0 start end elapsed mins secs
  start=$(date +%s)
  while kill -0 "$pid" 2>/dev/null; do
    end=$(date +%s); elapsed=$((end - start))
    mins=$((elapsed / 60)); secs=$((elapsed % 60))
    printf "\r%s %s  %02d:%02d  • no cierres Termux, sigue trabajando..." \
      "${spin:$((i % ${#spin})):1}" "$msg" "$mins" "$secs"
    i=$((i + 1))
    sleep 0.3
  done
  wait "$pid"
  local rc=$?
  printf "\r%*s\r" 70 ""
  return $rc
}
audio_test() {
  (ffmpeg -y -v error -f lavfi -i "sine=frequency=880:duration=0.35" "$MYSTIC_TMP/mystic-beep.wav" 2>/dev/null \
    && timeout 6 ffplay -nodisp -autoexit -v error "$MYSTIC_TMP/mystic-beep.wav" 2>/dev/null; rm -f "$MYSTIC_TMP/mystic-beep.wav") >/dev/null 2>&1 &
}

banner
step "Comprobando Termux"
if [ ! -d "$PREFIX/bin" ]; then
  err "Esto no parece Termux. Instala Termux desde F-Droid y vuelve a correr el script."
  exit 1
fi
ARCH="$(uname -m)"
[ "$ARCH" = "aarch64" ] || warn "Arquitectura: $ARCH (el NDK de este script es aarch64; sin él, el bot arranca igual pero sin VoIP)."
FREE_KB="$(df -k "$HOME" 2>/dev/null | awk 'NR==2 {print $4}')"
if [ -n "$FREE_KB" ] && [ "$FREE_KB" -lt 1500000 ]; then
  warn "Poco espacio libre (~$((FREE_KB/1024)) MB). Se recomienda 2 GB libres."
fi

step "Permisos y repositorios (todo automático)"
termux-setup-storage 2>/dev/null || true
sleep 2
termux-wake-lock 2>/dev/null || true
notice "Actualizando la lista de paquetes..."
run_with_spinner "Actualizando repositorios..." pkg update -y \
  || { err "pkg update falló. Revisa tu conexión y vuelve a correr el script."; exit 1; }
pkg install -y tur-repo x11-repo >>"$LOG" 2>&1 || true
run_with_spinner "Actualizando repositorios..." pkg update -y || true
notice "Actualizando paquetes del sistema (puede tardar un poco)..."
run_with_spinner "Actualizando paquetes..." pkg upgrade -y || true

step "Instalando herramientas (git, node, python, compilador, ffmpeg...)"
notice "Son bastantes herramientas, tarda unos minutos. No cierres Termux."
run_with_spinner "Instalando herramientas..." pkg install -y git nodejs-lts python nano clang make ffmpeg pkg-config \
  libxml2 libxslt rust imagemagick binutils wget build-essential \
  libvips python-pip glib openjdk-21 file libsqlite sqlite tar unzip \
  neofetch \
  || warn "Algún paquete del sistema falló; seguimos con lo que haya."
neofetch 2>/dev/null || true

step "Comprobando Node.js (mínimo v${MIN_NODE_MAJOR}, lo exige Baileys2027)"
if ! command -v node >/dev/null 2>&1; then
  err "Node no quedó instalado. No se puede seguir."
  exit 1
fi
# Node puede existir pero no arrancar si la base de Termux está
# desactualizada (le falta un símbolo de libc++: "CANNOT LINK
# EXECUTABLE"). Hay que comprobar que REALMENTE corre, no solo que el
# binario existe: si `node --version` no devuelve versión, está roto.
NODE_VER="$(node --version 2>/dev/null | tr -d 'v')"
if [ -z "$NODE_VER" ]; then
  warn "Node está instalado pero no arranca (símbolo de libc++). La base de Termux está desactualizada. Actualizando y reinstalando Node..."
  run_with_spinner "Actualizando base..." pkg upgrade -y || true
  pkg install -y nodejs-lts >>"$LOG" 2>&1 || true
  NODE_VER="$(node --version 2>/dev/null | tr -d 'v')"
  if [ -z "$NODE_VER" ]; then
    err "Node sigue sin arrancar. Corre a mano: pkg update && pkg upgrade -y && pkg install -y nodejs-lts, y vuelve a correr el script."
    exit 1
  fi
  ok "Node reparado tras actualizar la base"
fi
NODE_MAJOR="${NODE_VER%%.*}"
info "Node: v$NODE_VER"
if [ "$NODE_MAJOR" -lt "$MIN_NODE_MAJOR" ]; then
  err "Node v$NODE_VER es viejo para Baileys2027 (pide >= ${MIN_NODE_MAJOR}). Actualiza Termux y vuelve a correr el script."
  exit 1
fi
ok "Node OK"

# npm 12 (y npm 11 con la config cambiada) trae deshabilitada por defecto
# la obtención de paquetes desde git: sin esto, `npm install` rechaza las
# dependencias GitHub del bot con EALLOWGIT ("Fetching packages of type
# git have been disabled"). El bot depende de dos paquetes de GitHub
# (baileys y aptoide-scraper), así que hay que permitirlos. `root` solo
# permite los git que el propio package.json del bot declara (no los
# transitivos). Se guarda en ~/.npmrc para que valga en todos los
# `npm install` del instalador (y en los que el usuario corra después);
# además, cada install que toca GitHub lleva la flag --allow-git=root,
# que tiene la máxima prioridad y funciona aunque el .npmrc no se lea.
npm config set allow-git root >>"$LOG" 2>&1 \
  && ok "npm: dependencias de GitHub permitidas (allow-git=root)" \
  || warn "No se pudo guardar allow-git en npm; se usará la flag --allow-git=root en cada install."

step "Instalando PM2 (para mantener el bot prendido)"
notice "PM2 es el que mantiene el bot corriendo en segundo plano."
run_with_spinner "Instalando PM2..." npm install -g pm2 --no-audit --no-fund \
  && ok "PM2 instalado ($(pm2 --version 2>/dev/null || echo '?'))" \
  || warn "PM2 no se pudo instalar. El bot arranca igual con bash ~/mystic.sh; PM2 es opcional."

step "Descargando TheMystic-Bot-MD"
if [ -d "$BOT_DIR/.git" ]; then
  info "Ya existe ~/mystic, actualizando..."
  (cd "$BOT_DIR" && git pull --ff-only >>"$LOG" 2>&1) || true
else
  rm -rf "$BOT_DIR"
  run_with_spinner "Clonando el bot..." git clone "$BOT_REPO" "$BOT_DIR" \
    || { err "No se pudo clonar el bot. Revisa tu conexión."; exit 1; }
fi
cd "$BOT_DIR" || exit 1
ok "Bot en $BOT_DIR"

step "Instalando los módulos del bot (npm)"
notice "Este es el paso MÁS LENTO: el bot tiene muchísimos módulos."
notice "Puede tardar varios minutos. No cierres Termux, sigue trabajando."
notice "Verás el tiempo corriendo; si se queda un rato en un módulo, es normal."
if run_with_spinner "Instalando módulos (npm install)..." npm install --allow-git=root --no-audit --no-fund; then
  ok "Módulos instalados"
else
  warn "npm install falló por la vía normal. Reintentando con --force..."
  if run_with_spinner "Reintentando módulos (npm install --force)..." npm install --force --allow-git=root --no-audit --no-fund; then
    ok "Módulos instalados con --force"
  else
    warn "npm install --force también falló. El verificador de abajo repara paquete por paquete."
  fi
fi

verify_pkg() {
  local name="$1" want_major="$2"
  local pkg="$BOT_DIR/node_modules/$name/package.json"
  [ -f "$pkg" ] || return 1
  if [ -n "$want_major" ]; then
    local ver
    ver="$(node -p "require('$pkg').version" 2>/dev/null || echo "")"
    case "$ver" in "$want_major".*) ;; *) return 1;; esac
  fi
  return 0
}
verify_baileys() {
  verify_pkg "baileys" "7" || return 1
  [ -f "$BOT_DIR/node_modules/baileys/lib/index.js" ] || return 1
  return 0
}
force_github_pkg() {
  local name="$1" repo="$2" verify_fn="$3"
  echo -e "\n${C_BLUE}╭─ ${C_GREEN}▶ Forzando $name desde $repo${C_RESET}"
  notice "Si este paso tarda, es normal: está bajando y compilando $name."
  rm -rf "$BOT_DIR/node_modules/$name"
  if run_with_spinner "Instalando $name desde GitHub..." bash -c "cd '$BOT_DIR' && npm install '$repo' --force --allow-git=root --no-audit --no-fund"; then
    if eval "$verify_fn"; then ok "$name instalado por npm desde GitHub"; return 0; fi
  fi
  warn "npm no pudo con $name. Plan B: clonar, compilar e instalar local."
  local build_dir="$MYSTIC_TMP/${name}-build"
  rm -rf "$build_dir"
  git clone --depth 1 "https://github.com/${repo#github:}.git" "$build_dir" >>"$LOG" 2>&1 \
    || { err "No se pudo clonar $repo"; return 1; }
  notice "Compilando $name (tarda un poco)..."
  run_with_spinner "Compilando $name..." bash -c "cd '$build_dir' && npm install --force --no-audit --no-fund >/dev/null 2>&1 && npm run build >/dev/null 2>&1" || true
  if run_with_spinner "Instalando $name local..." bash -c "cd '$BOT_DIR' && npm install '$build_dir' --force --no-audit --no-fund"; then
    if eval "$verify_fn"; then ok "$name instalado desde copia local compilada"; return 0; fi
  fi
  err "$name SIGUE sin instalarse bien. Revisa el log de arriba."
  return 1
}

step "Verificando dependencias de GitHub (Baileys2027, aptoide)"
BAILEYS_OK=1; APTOIDE_OK=1
if verify_baileys; then
  ok "Baileys2027 OK ($(node -p "require('$BOT_DIR/node_modules/baileys/package.json').version" 2>/dev/null), con lib/ compilado)"
else
  warn "Baileys NO está bien instalado (falta, es el de npm, o sin compilar)."
  force_github_pkg "baileys" "$BAILEYS_REPO" verify_baileys || BAILEYS_OK=0
fi
if verify_pkg "aptoide-scraper" "1" && [ -f "$BOT_DIR/node_modules/aptoide-scraper/app.js" ]; then
  ok "aptoide-scraper OK"
else
  warn "aptoide-scraper NO está bien instalado."
  force_github_pkg "aptoide-scraper" "$APTOIDE_REPO" "verify_pkg aptoide-scraper 1" || APTOIDE_OK=0
fi

step "Preparando Android NDK ${NDK_VER} (para compilar módulos nativos)"
# El NDK va DESPUÉS de npm install: es opcional (solo para VoIP) y así
# el npm install corre en un entorno limpio, sin el NDK en el camino.
# Tampoco se mete el NDK al PATH: no hace falta (sus herramientas no
# están en la raíz del NDK) y así no puede interferir con Node. Solo se
# exporta ANDROID_NDK_HOME, que es lo que usan las herramientas que lo
# necesitan.
export ANDROID_NDK_HOME="${NDK_DIR}/android-ndk-${NDK_VER}"
if [ -d "$ANDROID_NDK_HOME" ]; then
  ok "NDK ya estaba en $ANDROID_NDK_HOME"
else
  mkdir -p "$NDK_DIR"
  notice "Descargando NDK ${NDK_VER}, es un archivo grande. Tarda un poco, no cierres Termux."
  if run_with_spinner "Descargando NDK ${NDK_VER}..." wget -O "$HOME/android-ndk.tar.xz" "$NDK_URL"; then
    if run_with_spinner "Descomprimiendo NDK..." tar -xf "$HOME/android-ndk.tar.xz" -C "$NDK_DIR"; then
      rm -f "$HOME/android-ndk.tar.xz"
      ok "NDK ${NDK_VER} listo"
    else
      warn "No se pudo descomprimir el NDK. El bot arranca sin VoIP; el resto sigue."
    fi
  else
    warn "No se pudo descargar el NDK. El bot arranca sin VoIP; el resto sigue."
  fi
fi
grep -q "ANDROID_NDK_HOME" "$HOME/.bashrc" 2>/dev/null || {
  echo "export ANDROID_NDK_HOME=$ANDROID_NDK_HOME" >> "$HOME/.bashrc"
}

step "Verificación final"
CRITICAL="axios @distube/ytdl-core cheerio lowdb qrcode ws"
MISSING=""
for p in $CRITICAL; do
  [ -f "$BOT_DIR/node_modules/$p/package.json" ] || MISSING="$MISSING $p"
done
if [ -n "$MISSING" ]; then
  warn "Faltan paquetes:$MISSING — reinstalando..."
  run_with_spinner "Reinstalando paquetes faltantes..." bash -c "cd '$BOT_DIR' && npm install --force --allow-git=root --no-audit --no-fund" || true
fi
for opt in "@roamhq/wrtc" "puppeteer"; do
  [ -d "$BOT_DIR/node_modules/$opt" ] || warn "Opcional no instalado: $opt (el bot arranca sin él; VoIP/navegador no estarán)."
done
[ -f "$BOT_DIR/index.js" ] || { err "No está index.js en ~/mystic. Algo salió mal."; exit 1; }
if verify_baileys; then
  node -e "const b=require('./node_modules/baileys/package.json'); console.log('Baileys', b.version, 'OK')" 2>/dev/null \
    && ok "Baileys carga correctamente" \
    || warn "Baileys está pero no cargó en la prueba rápida."
else
  BAILEYS_OK=0
fi

# ── Scripts de arranque ──────────────────────────────────────────
# mystic.sh: arranca el bot. Si NO hay sesión, pregunta 1 (QR) o 2
# (código) leyendo del terminal (/dev/tty) para que funcione aunque el
# instalador se corra con `curl ... | bash` (donde stdin es el script
# y el menú del bot no podría leer tu respuesta y caería al QR directo).
# Además mystic.sh reatacha su stdin a /dev/tty: sin eso el node hijo
# hereda la tubería muerta del curl y su pregunta del número (readline)
# nunca resuelve (el bot se queda congelado).
cat > "$HOME/mystic.sh" <<'EOS'
#!/bin/bash
# Arranca TheMystic-Bot-MD en Termux.
# El stdin puede ser una tubería muerta (curl | bash): reatacharlo al
# terminal para que el bot (node) pueda leer el teclado.
exec < /dev/tty 2>/dev/null || true
cd ~/mystic || exit 1
export ANDROID_NDK_HOME="$HOME/android-ndk/android-ndk-r29"
termux-wake-lock 2>/dev/null || true

# Si ya hay sesión, arranca directo (sin preguntar nada).
if [ -f "MysticSession.json" ]; then
  npm start
  exit $?
fi

# Sin sesión: elegir cómo vincular WhatsApp (1 o 2).
echo "—◉  Seleccione una opción (solo el numero):"
echo "1. Con código QR"
echo "2. Con código de texto de 8 dígitos"
opcion=""
if ! read -p "—> " opcion < /dev/tty 2>/dev/null; then
  read -p "—> " opcion 2>/dev/null || opcion="1"
fi
[ -n "$opcion" ] || opcion="1"
if [ "$opcion" = "2" ]; then
  numero=""
  if ! read -p "Escriba su número de WhatsApp (ej. +5219996125657): " numero < /dev/tty 2>/dev/null; then
    read -p "Escriba su número de WhatsApp (ej. +5219996125657): " numero 2>/dev/null || numero=""
  fi
  numero="$(echo "$numero" | tr -d '[:space:]')"
  if [ -n "$numero" ]; then
    node --max-http-header-size=131072 --trace-deprecation index.js code --phone="$numero"
  else
    node --max-http-header-size=131072 --trace-deprecation index.js code
  fi
else
  node --max-http-header-size=131072 --trace-deprecation index.js qr
fi
EOS
chmod +x "$HOME/mystic.sh"
# mystic-pm2.sh: arranca el bot con PM2 (en segundo plano).
# Solo cuando YA hay sesión (el primer vínculo se hace con mystic.sh).
cat > "$HOME/mystic-pm2.sh" <<'EOS'
#!/bin/bash
# Arranca TheMystic-Bot-MD con PM2 (segundo plano, sigue tras cerrar Termux).
# Requiere que el bot YA esté vinculado (sesión existente).
cd ~/mystic || exit 1
export ANDROID_NDK_HOME="$HOME/android-ndk/android-ndk-r29"
if [ ! -f "MysticSession.json" ]; then
  echo "Primero vincula el bot con:  bash ~/mystic.sh  (elige 1 o 2)"
  exit 1
fi
termux-wake-lock 2>/dev/null || true
pm2 start npm --name mystic -- start
pm2 save
echo "Bot con PM2. Ver estado: pm2 list | Ver logs: pm2 logs mystic | Parar: pm2 stop mystic"
EOS
chmod +x "$HOME/mystic-pm2.sh"
# mystic-reset.sh: borra la sesión para volver a vincular (reescanear).
# Pide confirmación porque es irreversible: se pierde el vínculo.
cat > "$HOME/mystic-reset.sh" <<'EOS'
#!/bin/bash
# Borra la sesión de WhatsApp del bot para volver a vincularlo.
# La sesión es un solo archivo (MysticSession.json); basta borrarlo
# para que el bot pida re-vincular. La carpeta vieja (MysticSession/)
# ya no existe: sus archivos del panel ahora viven en src/session/.
echo "Esto borra la sesión de WhatsApp del bot (se pierde el vínculo)."
echo "Después tendrás que vincular de nuevo con:  bash ~/mystic.sh"
echo ""
confirm=""
if ! read -p "¿Seguro? Escribe SI para borrar la sesión: " confirm < /dev/tty 2>/dev/null; then
  read -p "¿Seguro? Escribe SI para borrar la sesión: " confirm 2>/dev/null || confirm=""
fi
if [ "$confirm" = "SI" ] || [ "$confirm" = "si" ] || [ "$confirm" = "Si" ]; then
  pm2 stop mystic 2>/dev/null || true
  rm -f ~/mystic/MysticSession.json
  echo ""
  echo "Sesión borrada. Ahora vincula de nuevo con:  bash ~/mystic.sh"
else
  echo "Cancelado, no se borró nada."
fi
EOS
chmod +x "$HOME/mystic-reset.sh"
ok "Scripts listos: ~/mystic.sh (arranque), ~/mystic-pm2.sh (con PM2) y ~/mystic-reset.sh (borrar sesión)"

echo ""
echo -e "${C_MAG}════════ Resumen ═════════${C_RESET}"
echo -e "Bot:      $BOT_DIR"
echo -e "Node:     v$NODE_VER"
if [ "$BAILEYS_OK" -eq 1 ]; then echo -e "Baileys:  ${C_GREEN}OK (GitHub/Baileys2027)${C_RESET}"; else echo -e "Baileys:  ${C_RED}FALLÓ — el bot puede no arrancar; revisa el log${C_RESET}"; fi
if [ "$APTOIDE_OK" -eq 1 ]; then echo -e "Aptoide:  ${C_GREEN}OK${C_RESET}"; else echo -e "Aptoide:  ${C_RED}FALLÓ${C_RESET}"; fi
echo ""
box "¿Qué es PM2 y para qué sirve?" \
  "PM2 mantiene el bot prendido en segundo plano," \
  "aunque cierres Termux. Sin PM2, al cerrar" \
  "Termux el bot se apaga." \
  "" \
  "Para usarlo (ya con el bot vinculado):" \
  "  Arrancar con PM2:  bash ~/mystic-pm2.sh" \
  "  Ver si está vivo:   pm2 list" \
  "  Ver lo que hace:    pm2 logs mystic" \
  "  Reiniciar:          pm2 restart mystic" \
  "  Parar:              pm2 stop mystic" \
  "" \
  "Si cierras Termux y luego lo abres:" \
  "  Arrancar normal:    bash ~/mystic.sh" \
  "  Arrancar con PM2:   bash ~/mystic-pm2.sh" \
  "  (Con PM2 el bot sigue solo tras cerrar.)"
echo ""
box "¿Borrar la sesión / volver a escanear el QR?" \
  "Si el bot no conecta o quieres cambiar de número," \
  "borra la sesión y vuelve a vincular. La sesión es" \
  "un solo archivo: MysticSession.json." \
  "" \
  "  Borrar sesión:  bash ~/mystic-reset.sh" \
  "  (te pide escribir SI para confirmar)" \
  "  O a mano:" \
  "    rm -f ~/mystic/MysticSession.json" \
  "" \
  "  Después vincula de nuevo:" \
  "    bash ~/mystic.sh" \
  "  (elige 1 para QR o 2 para código)"
echo ""
if [ "$BAILEYS_OK" -eq 1 ]; then
  banner_listo
  echo -e "${C_GREEN}🎉 Todo listo. Arrancando el bot...${C_RESET}"
  echo -e "${C_YELLOW}Si es la primera vez, elige 1 (QR) o 2 (código de 8 dígitos) para vincular WhatsApp.${C_RESET}"
  echo ""
  audio_test
  bash "$HOME/mystic.sh" < /dev/tty
else
  err "Baileys no quedó bien. El bot no se arranca solo. Vuelve a correr este mismo script: reintenta solo lo que falta."
  exit 1
fi
