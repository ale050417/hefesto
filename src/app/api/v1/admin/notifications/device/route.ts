import { z } from "zod";
import { apiError, apiOk, requireApiStaff, withApi } from "@/core/api/respond";
import { FCM_PREFIX } from "@/features/notifications/fcm";
import {
  removePushSubscription,
  savePushSubscription,
} from "@/features/notifications/service";

/**
 * Teléfono de la app para los avisos push nativos (FCM, 2026-12-14).
 *  - PUT    { token, platform } → guarda/actualiza este teléfono.
 *  - DELETE { token }           → deja de mandarle avisos (cerrar sesión).
 * Se guarda junto a los navegadores, con endpoint "fcm:<token>".
 */
export const dynamic = "force-dynamic";

const putSchema = z.object({
  token: z.string().min(10).max(4096),
  platform: z.enum(["android", "ios"]),
});
const delSchema = z.object({ token: z.string().min(10).max(4096) });

export const PUT = withApi(
  "admin/notifications/device",
  async (request: Request) => {
    const auth = await requireApiStaff(request);
    if ("response" in auth) return auth.response;
    const parsed = putSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return apiError("invalid", "Dispositivo inválido.");
    await savePushSubscription(
      auth.user.id,
      { endpoint: FCM_PREFIX + parsed.data.token, p256dh: "", auth: "" },
      `app-${parsed.data.platform}`,
    );
    return apiOk({ ok: true });
  },
);

export const DELETE = withApi(
  "admin/notifications/device",
  async (request: Request) => {
    const auth = await requireApiStaff(request);
    if ("response" in auth) return auth.response;
    const parsed = delSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return apiError("invalid", "Dispositivo inválido.");
    await removePushSubscription(auth.user.id, FCM_PREFIX + parsed.data.token);
    return apiOk({ ok: true });
  },
);
