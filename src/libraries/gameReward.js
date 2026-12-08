// Recompensa de los juegos de solo texto (Fase 2, "Gremio de Aventureros").
//
// Todos los juegos deben estar conectados a la economía: cada juego de
// solo texto da +10 mysticcoins al jugarse (el EXP por comando ya lo da
// el handler, +17 por defecto). Para evitar farmeo por spam, la
// recompensa en coins tiene un cooldown global de 60 segundos por
// usuario (`user.lastTextGameReward`, en constants.js).
//
// Uso: `grantTextGameReward(conn, m.sender)` en el punto en el que el
// juego se completa (o se juega, si es de un solo comando). Devuelve
// true si se acreditó la recompensa, false si estaba en cooldown o no
// había registro de usuario.
import { canonicalUserJid } from './lid.js';

export const TEXT_GAME_COINS = 10;
export const TEXT_GAME_COOLDOWN_MS = 60_000;

export function grantTextGameReward(conn, sender) {
  try {
    const who = conn ? canonicalUserJid(conn, sender) : sender;
    const user = global.db?.data?.users?.[who];
    if (!user || typeof user !== 'object') return false;
    const now = Date.now();
    if (now - (user.lastTextGameReward || 0) < TEXT_GAME_COOLDOWN_MS) return false;
    user.lastTextGameReward = now;
    user.money = (user.money || 0) + TEXT_GAME_COINS;
    return true;
  } catch {
    return false;
  }
}
