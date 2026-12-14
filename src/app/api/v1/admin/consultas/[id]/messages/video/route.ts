import { z } from "zod";
import { apiError, apiOk, requireApiPerm, withApi } from "@/core/api/respond";
import { canForUser } from "@/core/auth/permissions";
import { prepareChatVideoUpload } from "@/features/consultas/chat";
import { businessError } from "@/features/inventory/api-helpers";

/**
 * POST /api/v1/admin/consultas/:id/messages/video — prepara la subida de un
 * video del chat (hasta 30 s; sugerencia de Agustín, 2026-12-12). Body
 * `{ type, size }`. Devuelve `{ path, signedUrl, token }`: la app sube el
 * archivo directo al bucket con un PUT a `signedUrl` y después manda el
 * mensaje con `videoPath = path`.
 */
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

const bodySchema = z.object({
  type: z.string().min(1).max(80),
  size: z.coerce.number().int().positive(),
});

export const POST = withApi(
  "admin/consultas/messages/video",
  async (request: Request, ctx: Ctx) => {
    const auth = await requireApiPerm(request, "consultas", "ver");
    if ("response" in auth) return auth.response;
    const [create, edit] = await Promise.all([
      canForUser(auth.user, "consultas", "crear"),
      canForUser(auth.user, "consultas", "editar"),
    ]);
    if (!create && !edit) {
      return apiError("forbidden", "No tenés permiso para hacer esto.");
    }
    const id = z.uuid().safeParse((await ctx.params).id);
    if (!id.success) return apiError("invalid", "Consulta inválida.");
    const body = bodySchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return apiError("invalid", "Video inválido.");
    try {
      return apiOk(
        await prepareChatVideoUpload(id.data, body.data.type, body.data.size),
      );
    } catch (error) {
      const mapped = businessError(error);
      if (mapped) return mapped;
      throw error;
    }
  },
);
