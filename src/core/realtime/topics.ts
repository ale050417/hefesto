/**
 * Canales de aviso en vivo (Supabase Realtime Broadcast). Pedido de Ale,
 * 2026-12-18: Vercel pausó la cuenta por CPU y la mayor parte venía de pantallas
 * que preguntaban al servidor cada pocos segundos (el chat, cada 4 s). Ahora el
 * servidor avisa "cambió algo" y quien escucha pide lo nuevo por la vía de
 * siempre, con su sesión y sus permisos.
 *
 * Los avisos NO llevan datos: escuchar un canal no revela nada de la consulta.
 * La app usa los mismos nombres (mobile/lib/core/realtime/topics.dart).
 */

/** Único evento que se manda: "algo cambió, pedí lo nuevo". */
export const PING_EVENT = "changed";

/** Cambió algo de la lista de consultas (nueva, cotizada, mensaje, estado…). */
export const CONSULTAS_TOPIC = "hefesto-consultas";

/**
 * Entró un aviso nuevo a la campana del panel. Lo escucha la app (la web se
 * entera por la tabla `notifications`).
 */
export const AVISOS_TOPIC = "hefesto-avisos";

/** Llegó un mensaje al chat de UNA consulta. */
export function consultaTopic(inquiryId: string): string {
  return `hefesto-consulta-${inquiryId}`;
}
