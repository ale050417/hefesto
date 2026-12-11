import { requireApiStaff, withApi } from "@/core/api/respond";
import { iaApiError } from "@/features/ia/api";
import { downloadGeneratedFile } from "@/features/ia/http";

/**
 * GET /api/v1/admin/ia/files/:id — baja un archivo que generó Claude (los
 * `files` de una respuesta). Devuelve los bytes (`application/octet-stream`,
 * con el nombre en `content-disposition`). Solo si está en una conversación
 * de quien lo pide.
 */
export const maxDuration = 60;

type Ctx = { params: Promise<{ id: string }> };

export const GET = withApi(
  "admin/ia/files/get",
  async (request: Request, ctx: Ctx) => {
    const auth = await requireApiStaff(request);
    if ("response" in auth) return auth.response;
    const res = await downloadGeneratedFile(
      (await ctx.params).id,
      auth.user.id,
    );
    return res instanceof Response ? res : iaApiError(res);
  },
);
