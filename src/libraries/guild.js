// Beneficios del gremio por nivel y misiones diarias (Fase 4,
// "Gremio de Aventureros").
//
// Una sola fuente de verdad para las tres tablas que dependen del
// nivel: multiplicador de EXP por mensaje, descuento en la tienda y
// bono diario de límite. Las usan handler.js (EXP por mensaje),
// rpg-shop.js (descuento en pociones) y rpg-daily.js (bono de 💎).
// Los rangos con nombre (Guerrero, Élite, ...) viven en
// plugins/_role.js; aquí solo importan los tramos de nivel.
//
// Tramos de nivel (los mismos en las tres tablas):
//   0-9: base · 10-19 · 20-29 · 30-49 · 50 o más

// EXP por mensaje según el nivel: 0-9: ×1; 10-19: ×1.2; 20-29: ×1.5;
// 30-49: ×1.8; 50 o más: ×2. Solo se aplica al EXP por mensaje del
// handler, no al EXP por comando (+17) ni a recompensas de juegos.
export function expMessageMultiplier(level) {
  const lv = Number(level) || 0;
  if (lv >= 50) return 2;
  if (lv >= 30) return 1.8;
  if (lv >= 20) return 1.5;
  if (lv >= 10) return 1.2;
  return 1;
}

// Descuento en la tienda según el nivel: 0-9: 0%; 10-19: 5%;
// 20-29: 10%; 30-49: 15%; 50 o más: 20%.
export function shopDiscountPct(level) {
  const lv = Number(level) || 0;
  if (lv >= 50) return 20;
  if (lv >= 30) return 15;
  if (lv >= 20) return 10;
  if (lv >= 10) return 5;
  return 0;
}

// Precio con descuento de rango (redondeado, mínimo 1 mysticcoin).
export function shopPrice(base, level) {
  return Math.max(1, Math.round(base * (100 - shopDiscountPct(level)) / 100));
}

// Bono diario de límite según el nivel (los mismos de la Fase 3):
// 0-9: +0; 10-19: +2; 20-29: +4; 30-49: +6; 50 o más: +10 💎.
export function dailyLimitBonus(level) {
  const lv = Number(level) || 0;
  if (lv >= 50) return 10;
  if (lv >= 30) return 6;
  if (lv >= 20) return 4;
  if (lv >= 10) return 2;
  return 0;
}

// ---------- Misiones diarias del gremio ----------
//
// Tablón de 3 misiones que se reinician cada día (por fecha UTC).
// Los contadores viven en el usuario (constants.js, objeto `dick`):
// `missionsMsg` (mensajes enviados hoy), `missionsWork` (usos de
// .work hoy) y `missionsGames` (juegos jugados hoy, contados por el
// handler cuando se ejecuta un plugin con tag 'game'). `missionsDate`
// guarda el día al que pertenecen los contadores y `missionsClaimed`
// es un bitmask (bit N = misión N reclamada).
//
// Nota: la misión 3 era "gana 1 juego hoy", pero rastrear victorias
// exigiría tocar los ~8 juegos con ganador (ppt, suitpvp, ttt, math,
// acertijo, cancion, sopa, slot). Se sustituye por "juega 3 juegos
// hoy", que se cuenta en un solo punto (el handler) sin tocar ningún
// juego.

export const MISSIONS = [
  { id: 1, field: 'missionsMsg', target: 20, exp: 200, money: 100, limit: 0 },
  { id: 2, field: 'missionsWork', target: 3, exp: 300, money: 200, limit: 0 },
  { id: 3, field: 'missionsGames', target: 3, exp: 300, money: 0, limit: 2 },
];

// Clave del día ('YYYY-MM-DD', UTC). Se usa la fecha UTC para que el
// reinicio no dependa de la zona horaria del servidor.
export function todayKey(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

// Reinicia los contadores y las misiones reclamadas si cambió el día.
// Devuelve true si reinició. Se llama antes de leer o incrementar
// cualquier contador, así el reinicio no depende de que el usuario
// abra el tablón de misiones.
export function resetMissionsIfNewDay(user, now = new Date()) {
  if (!user || typeof user !== 'object') return false;
  const today = todayKey(now);
  if (user.missionsDate === today) return false;
  user.missionsDate = today;
  user.missionsMsg = 0;
  user.missionsWork = 0;
  user.missionsGames = 0;
  user.missionsClaimed = 0;
  return true;
}

// Incrementa un contador de misión de hoy (reinicia el día si cambió).
// Devuelve el valor nuevo del contador (0 si no hay usuario).
export function bumpMissionCounter(user, field, now = new Date()) {
  if (!user || typeof user !== 'object') return 0;
  resetMissionsIfNewDay(user, now);
  if (typeof user[field] !== 'number') user[field] = 0;
  user[field] += 1;
  return user[field];
}

// Estado de una misión: progreso (limitado al objetivo), si está
// completada y si ya se reclamó.
export function missionProgress(user, mission, now = new Date()) {
  resetMissionsIfNewDay(user, now);
  const progress = Math.min(Number(user?.[mission.field]) || 0, mission.target);
  const done = progress >= mission.target;
  const claimed = ((Number(user?.missionsClaimed) || 0) & (1 << (mission.id - 1))) !== 0;
  return { ...mission, progress, done, claimed };
}

export function missionStates(user, now = new Date()) {
  return MISSIONS.map((m) => missionProgress(user, m, now));
}

// Reclama una misión completada y no reclamada: acredita la recompensa
// (EXP, mysticcoins y 💎) y marca el bit de reclamada. Devuelve la
// misión con su recompensa, o null si no existe, no está completa o ya
// se reclamó.
export function claimMission(user, id, now = new Date()) {
  if (!user || typeof user !== 'object') return null;
  const mission = MISSIONS.find((m) => m.id === id);
  if (!mission) return null;
  const state = missionProgress(user, mission, now);
  if (!state.done || state.claimed) return null;
  user.missionsClaimed = (Number(user.missionsClaimed) || 0) | (1 << (mission.id - 1));
  user.exp = (Number(user.exp) || 0) + mission.exp;
  user.money = (Number(user.money) || 0) + mission.money;
  user.limit = (Number(user.limit) || 0) + mission.limit;
  return mission;
}
