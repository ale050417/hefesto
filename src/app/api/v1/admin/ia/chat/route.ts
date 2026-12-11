import { requireApiStaff, withApi } from "@/core/api/respond";
import { iaApiError } from "@/features/ia/api";
import { prepareTurn, streamTurn } from "@/features/ia/http";

/**
 * POST /api/v1/admin/ia/chat — manda un mensaje al Asistente IA y devuelve la
 * respuesta en streaming (mismo trabajo que el chat del panel web).
 *
 * Body JSON:
 *   { "chatId": "uuid" | null,            // null = conversación nueva
 *     "text": "…",                        // puede ir vacío si hay archivos
 *     "model": "claude-sonnet-5-5", "effort": "medium",
 *     "files": [{ "id": "file_…", "name": "foto.jpg", "mime": "image/jpeg" }] }  // de POST /admin/ia/files, máx. 5
 *
 * Si el pedido se rechaza antes de empezar (sin sesión, mensaje inválido,
 * demasiados seguidos, servidor sin configurar) responde el error JSON de
 * siempre. Si arranca: 200 `application/x-ndjson`, una línea JSON por evento:
 *
 *   { "type": "text", "delta": "Hola" }           // pedazo de la respuesta
 *   { "type": "status", "text": "Buscando en la web…" }
 *   { "type": "done", "chatId": "uuid", "title": "…", "costUsd": 0.0123,
 *     "files": [{ "id": "file_…", "name": "…" }], "budget": {…} | null,
 *     "note": "…" }                               // `note` solo si quedó cortada
 *   { "type": "error", "message": "…", "budget": {…} | null }
 *
 * Termina siempre con `done` o `error` (sin saldo, sin saldo asignado y los
 * errores de la API de Claude llegan como `error`). Si la conexión se corta
 * antes, el turno igual se guarda y se cobra: hay que volver a pedir la
 * conversación.
 */

// Las respuestas con esfuerzo alto o con archivos tardan minutos.
export const maxDuration = 300;

export const POST = withApi("admin/ia/chat", async (request: Request) => {
  const auth = await requireApiStaff(request);
  if ("response" in auth) return auth.response;
  const turn = await prepareTurn(
    auth.user.id,
    await request.json().catch(() => null),
  );
  if (!turn.ok) return iaApiError(turn);
  return streamTurn(auth.user.id, turn.data);
});
