import type { PushState } from "./push-client";

/**
 * Cartel "¿Querés recibir avisos en este dispositivo?" del panel (pedido de
 * Ale, 2026-12-06: "que les salga un aviso que activen si quieren las
 * notificaciones"). Puro: lo usa el componente y lo cubren los tests.
 */

/** Dónde se anota (en este navegador) que la persona dijo "Ahora no". */
export const PUSH_INVITE_KEY = "hefesto-push-invite";

/** Después de "Ahora no", el cartel vuelve a aparecer a los 7 días. */
export const PUSH_INVITE_SNOOZE_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

/** ¿Sigue vigente el "Ahora no"? Un valor raro o vacío no frena el cartel. */
export function inviteSnoozed(saved: string | null, now: number): boolean {
  if (!saved) return false;
  const at = Date.parse(saved);
  if (!Number.isFinite(at)) return false;
  // Fecha en el futuro (reloj cambiado): no se respeta para siempre.
  if (at > now) return false;
  return now - at < PUSH_INVITE_SNOOZE_DAYS * DAY_MS;
}

/**
 * Qué cartel corresponde:
 * - "activate": se pueden activar acá mismo (todavía no lo hizo).
 * - "home-screen": iPhone/iPad en el navegador común; se explica cómo agregar
 *   el panel a la pantalla de inicio, que es donde sí funcionan.
 * - null: nada (ya están activados, los bloqueó, o el servidor no puede enviar).
 */
export type PushInviteKind = "activate" | "home-screen" | null;

export function pushInviteKind(
  state: PushState,
  needsHomeScreen: boolean,
): PushInviteKind {
  if (state === "off") return "activate";
  if (state === "unsupported" && needsHomeScreen) return "home-screen";
  return null;
}
