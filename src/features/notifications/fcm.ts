import { createSign } from "node:crypto";

/**
 * Avisos push NATIVOS de la app (Firebase Cloud Messaging, HTTP v1). Ale dio
 * el OK el 2026-12-14; proyecto Firebase `hefesto-3d-5a04c` (la clave de
 * Apple ya está cargada ahí, así que FCM también entrega en iPhone).
 *
 * Los teléfonos se guardan en la MISMA tabla que los navegadores
 * (`push_subscriptions`), con `endpoint = "fcm:<token>"`: así los permisos,
 * los tipos apagados y "no avisarle a quien lo generó" son idénticos.
 *
 * Necesita FIREBASE_SERVICE_ACCOUNT: el JSON de la cuenta de servicio
 * (Firebase → Configuración → Cuentas de servicio → Generar clave privada).
 * Sin esa variable no se manda nada a los teléfonos (la web sigue igual).
 */

export const FCM_PREFIX = "fcm:";

type ServiceAccount = {
  project_id: string;
  client_email: string;
  private_key: string;
};

let account: ServiceAccount | null | undefined;
let cachedToken: { value: string; expiresAt: number } | null = null;

function serviceAccount(): ServiceAccount | null {
  if (account !== undefined) return account;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  account = null;
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<ServiceAccount>;
    if (parsed.project_id && parsed.client_email && parsed.private_key) {
      account = {
        project_id: parsed.project_id,
        client_email: parsed.client_email,
        // Al pegarla en Vercel a veces los saltos de línea quedan como "\n".
        private_key: parsed.private_key.replace(/\\n/g, "\n"),
      };
    } else {
      console.error("[fcm] FIREBASE_SERVICE_ACCOUNT incompleta");
    }
  } catch {
    console.error("[fcm] FIREBASE_SERVICE_ACCOUNT no es un JSON válido");
  }
  return account;
}

export function fcmConfigured(): boolean {
  return serviceAccount() != null;
}

const b64url = (s: string | Buffer) => Buffer.from(s).toString("base64url");

/** Token OAuth de Google para FCM (dura 1 h; se reusa hasta 5 min antes). */
async function accessToken(sa: ServiceAccount): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (cachedToken && cachedToken.expiresAt - 300 > now)
    return cachedToken.value;
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64url(
    JSON.stringify({
      iss: sa.client_email,
      scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    }),
  );
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${claims}`);
  const jwt = `${header}.${claims}.${b64url(signer.sign(sa.private_key))}`;
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: jwt,
    }),
  });
  if (!res.ok) throw new Error(`oauth ${res.status}`);
  const json = (await res.json()) as {
    access_token: string;
    expires_in: number;
  };
  cachedToken = { value: json.access_token, expiresAt: now + json.expires_in };
  return json.access_token;
}

/** Mensaje FCM v1 (puro, con test). */
export function buildFcmMessage(
  token: string,
  n: { title: string; body: string; link: string; tag: string },
) {
  return {
    message: {
      token,
      notification: { title: n.title, body: n.body },
      data: { link: n.link },
      android: {
        priority: "HIGH",
        ttl: "43200s",
        notification: { tag: n.tag },
      },
      apns: {
        headers: {
          "apns-priority": "10",
          "apns-collapse-id": n.tag.slice(0, 64),
        },
        payload: { aps: { sound: "default" } },
      },
    },
  };
}

/**
 * Manda un aviso a un teléfono. Devuelve "gone" si el token ya no existe
 * (desinstaló la app / cerró sesión): quien llama lo borra.
 */
export async function sendFcm(
  token: string,
  n: { title: string; body: string; link: string; tag: string },
): Promise<"ok" | "gone" | "error"> {
  const sa = serviceAccount();
  if (!sa) return "error";
  const res = await fetch(
    `https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${await accessToken(sa)}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(buildFcmMessage(token, n)),
    },
  );
  if (res.ok) return "ok";
  if (res.status === 404) return "gone";
  const text = await res.text().catch(() => "");
  if (res.status === 400 && text.includes("UNREGISTERED")) return "gone";
  console.error("[fcm] no se pudo enviar:", res.status, text.slice(0, 300));
  return "error";
}
