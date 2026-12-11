import { z } from "zod";
import { apiError, apiOk, requireApiStaff, withApi } from "@/core/api/respond";
import * as repo from "@/features/ia/repository";
import { deleteChatWithFiles } from "@/features/ia/service";
import { chatSettings, toMessageView } from "@/features/ia/views";

/**
 * /api/v1/admin/ia/chats/:id — una conversación propia del Asistente IA.
 *
 *  - GET    → { "id", "title", "model", "effort", "messages": [Message] }
 *             (el más viejo primero). `model` y `effort` son con los que
 *             sigue la conversación.
 *  - DELETE → { "ok": true }. Borra la conversación y sus archivos; lo
 *             gastado no cambia.
 *
 * Message:
 *   { "role": "user" | "assistant", "body": "texto (Markdown en las respuestas)",
 *     "files": [{ "id": "file_…", "name": "ventas.xlsx" }],
 *     "costUsd": 0.0123 | null, "model": "…" | null, "effort": "…" | null }
 *
 * Los `files` de una respuesta se bajan con GET /admin/ia/files/:id.
 */
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

const GONE = "Esa conversación ya no existe.";

export const GET = withApi(
  "admin/ia/chats/get",
  async (request: Request, ctx: Ctx) => {
    const auth = await requireApiStaff(request);
    if ("response" in auth) return auth.response;
    const id = z.uuid().safeParse((await ctx.params).id);
    if (!id.success) return apiError("not_found", GONE);
    const chat = await repo.findChat(id.data, auth.user.id);
    if (!chat) return apiError("not_found", GONE);
    const messages = await repo.listMessages(chat.id);
    return apiOk({
      id: chat.id,
      title: chat.title,
      ...chatSettings(chat),
      messages: messages.map(toMessageView),
    });
  },
);

export const DELETE = withApi(
  "admin/ia/chats/delete",
  async (request: Request, ctx: Ctx) => {
    const auth = await requireApiStaff(request);
    if ("response" in auth) return auth.response;
    const id = z.uuid().safeParse((await ctx.params).id);
    if (!id.success) return apiError("not_found", GONE);
    // Ya borrada = mismo resultado para quien la quería borrar.
    await deleteChatWithFiles(id.data, auth.user.id);
    return apiOk({ ok: true });
  },
);
