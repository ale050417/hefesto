import { createECDH } from "node:crypto";
import webpush from "web-push";
import { activeKinds, type AdminNotificationKind } from "./kinds";
import { FCM_PREFIX, fcmConfigured, sendFcm } from "./fcm";
import * as repo from "./repository";

/**
 * Avisos push del panel (Web Push, sugerencia de Agustín 2026-11-22: que el
 * aviso llegue al celular / la compu aunque no esté mirando la campana).
 *
 * Cada persona activa los avisos en SU navegador (campana → "Activar avisos
 * en este dispositivo"); eso guarda una suscripción en `push_subscriptions`.
 * Cuando se crea un aviso del panel, se manda a los dispositivos de quienes
 * pueden ver ese tipo, no lo apagaron y no son quien lo generó.
 *
 * Necesita NEXT_PUBLIC_VAPID_PUBLIC_KEY y VAPID_PRIVATE_KEY. Sin esas claves
 * (o si no son pareja) no se manda nada, la campana sigue funcionando como
 * siempre y el panel no ofrece activar los avisos en el dispositivo.
 */

/** Tope: mandar avisos nunca demora la operación que los dispara. */
const SEND_TIMEOUT_MS = 4_000;

let configured: boolean | null = null;

/**
 * ¿La clave privada es la pareja de la pública? Pura: se testea.
 *
 * `web-push` solo revisa el FORMATO de cada clave. Con dos claves válidas pero
 * de pares distintos (una mal copiada al cargarlas en Vercel) el navegador se
 * suscribe sin problema y el servicio de avisos rechaza cada envío: nadie
 * recibe nada y no aparece ningún error a la vista (2026-12-06).
 */
export function vapidKeysMatch(publicKey: string, privateKey: string): boolean {
  try {
    const ecdh = createECDH("prime256v1");
    ecdh.setPrivateKey(Buffer.from(privateKey, "base64url"));
    return ecdh.getPublicKey().equals(Buffer.from(publicKey, "base64url"));
  } catch {
    return false;
  }
}

function configure(): boolean {
  if (configured !== null) return configured;
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) return (configured = false);
  if (!vapidKeysMatch(publicKey, privateKey)) {
    console.error(
      "[push] VAPID_PRIVATE_KEY no es la pareja de NEXT_PUBLIC_VAPID_PUBLIC_KEY: no se pueden mandar avisos.",
    );
    return (configured = false);
  }
  try {
    webpush.setVapidDetails(
      // Contacto que exige el estándar: una URL https (o un mailto:).
      process.env.VAPID_SUBJECT || "https://hefesto3d.com.ar",
      publicKey,
      privateKey,
    );
    configured = true;
  } catch (error) {
    console.error("[push] claves VAPID inválidas:", error);
    configured = false;
  }
  return configured;
}

export function pushConfigured(): boolean {
  return configure();
}

/** Pura y testeada: a qué dispositivos le llega un aviso de este tipo. */
export function pickPushTargets(
  targets: repo.PushTarget[],
  kind: AdminNotificationKind,
  actorId: string | null,
  /** Si viene, el aviso es solo para esta persona. */
  onlyFor: string | null = null,
): repo.PushTarget[] {
  return targets.filter((t) => {
    if (actorId && t.profileId === actorId) return false;
    if (onlyFor && t.profileId !== onlyFor) return false;
    const allowed = activeKinds(
      {
        enumRole: t.enumRole,
        role:
          t.roleIsAdmin == null
            ? null
            : {
                isAdmin: t.roleIsAdmin,
                permissions: t.rolePermissions ?? {},
              },
      },
      t.mutedKinds ?? [],
    );
    return allowed.includes(kind);
  });
}

export async function sendAdminPush(params: {
  kind: AdminNotificationKind;
  title: string;
  body?: string | null;
  link?: string | null;
  actorId?: string | null;
  onlyFor?: string | null;
}): Promise<void> {
  // Web Push (navegadores) y FCM (la app) se configuran por separado: si falta
  // uno, igual se manda por el otro.
  const webOk = configure();
  const fcmOk = fcmConfigured();
  if (!webOk && !fcmOk) return;
  const targets = pickPushTargets(
    await repo.listStaffPushTargets(),
    params.kind,
    params.actorId ?? null,
    params.onlyFor ?? null,
  );
  if (targets.length === 0) return;

  const payload = JSON.stringify({
    title: params.title,
    body: params.body ?? "",
    url: params.link ?? "/admin",
    // Mismo tipo y destino = se reemplaza en vez de apilar 10 iguales.
    tag: `${params.kind}:${params.link ?? ""}`,
  });

  const sendAll = Promise.allSettled(
    targets.map(async (t) => {
      if (t.endpoint.startsWith(FCM_PREFIX)) {
        if (!fcmOk) return;
        const r = await sendFcm(t.endpoint.slice(FCM_PREFIX.length), {
          title: params.title,
          body: params.body ?? "",
          link: params.link ?? "/admin",
          tag: `${params.kind}:${params.link ?? ""}`,
        }).catch((error: unknown) => {
          console.error("[fcm]", error);
          return "error" as const;
        });
        if (r === "gone") {
          await repo.deletePushSubscription(t.endpoint).catch(() => undefined);
        }
        return;
      }
      if (!webOk) return;
      try {
        await webpush.sendNotification(
          { endpoint: t.endpoint, keys: { p256dh: t.p256dh, auth: t.auth } },
          payload,
          { TTL: 60 * 60 * 12, urgency: "high" },
        );
      } catch (error) {
        const status = (error as { statusCode?: number } | null)?.statusCode;
        // 404/410: el navegador dio de baja esa suscripción. Se borra.
        if (status === 404 || status === 410) {
          await repo.deletePushSubscription(t.endpoint).catch(() => undefined);
        } else {
          console.error("[push] no se pudo enviar:", status ?? error);
        }
      }
    }),
  );
  await Promise.race([
    sendAll,
    new Promise((resolve) => setTimeout(resolve, SEND_TIMEOUT_MS)),
  ]);
}
