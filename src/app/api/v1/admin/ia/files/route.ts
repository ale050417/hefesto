import { apiOk, requireApiStaff, withApi } from "@/core/api/respond";
import { iaApiError } from "@/features/ia/api";
import { uploadChatFile } from "@/features/ia/http";

/**
 * POST /api/v1/admin/ia/files — sube UN archivo para adjuntar al próximo
 * mensaje del Asistente IA. Multipart, campo `file` (cualquier tipo, hasta
 * 4 MB). Hace falta tener saldo asignado.
 *
 * Responde { "id": "file_…", "name": "foto.jpg", "mime": "image/jpeg" }: eso
 * mismo va en `files` de POST /admin/ia/chat.
 */
export const maxDuration = 60;

export const POST = withApi("admin/ia/files", async (request: Request) => {
  const auth = await requireApiStaff(request);
  if ("response" in auth) return auth.response;
  const res = await uploadChatFile(auth.user.id, request);
  if (!res.ok) return iaApiError(res);
  return apiOk(res.file, { status: 201 });
});
