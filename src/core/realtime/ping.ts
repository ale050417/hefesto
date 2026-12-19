import { after } from "next/server";
import { PING_EVENT } from "./topics";

/** Un aviso que no sale en 3 s no vale la pena: quien escucha se pone al día solo. */
const TIMEOUT_MS = 3_000;

/**
 * Manda el aviso a cada canal por la API REST de Realtime. Es "lo mejor
 * posible": si falla, nada se rompe; las pantallas tienen una consulta de
 * respaldo y se ponen al día igual (con unos segundos de demora).
 */
async function send(topics: string[]): Promise<void> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return;
  const headers: Record<string, string> = {
    apikey: key,
    "Content-Type": "application/json",
  };
  // La clave vieja (JWT) va también como Bearer; la nueva (sb_secret_…) solo
  // en `apikey`, que es como la acepta Supabase.
  if (key.startsWith("eyJ")) headers.Authorization = `Bearer ${key}`;
  try {
    const res = await fetch(`${url}/realtime/v1/api/broadcast`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        messages: topics.map((topic) => ({
          topic,
          event: PING_EVENT,
          payload: {},
        })),
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) console.warn("[realtime] aviso rechazado:", res.status);
  } catch (e) {
    console.warn(
      "[realtime] aviso no enviado:",
      e instanceof Error ? e.name : e,
    );
  }
}

/**
 * Avisa en vivo que algo cambió en esos canales (ver `topics.ts`). Sale
 * DESPUÉS de responder (`after`), así no le suma demora a quien hizo el
 * cambio. Fuera de un pedido web (un script) se manda igual, sin esperar.
 */
export function pingRealtime(...topics: string[]): void {
  const unique = [...new Set(topics)];
  if (unique.length === 0) return;
  try {
    after(() => send(unique));
  } catch {
    void send(unique);
  }
}
