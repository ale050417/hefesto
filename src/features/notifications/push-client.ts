import { appleOsVersion, isAppleMobile, isStandaloneApp } from "@/lib/device";
import {
  deletePushSubscriptionAction,
  getPushServerReadyAction,
  savePushSubscriptionAction,
} from "./actions";

/**
 * Avisos push en ESTE navegador (lado cliente). El service worker es
 * `/sw.js`: solo muestra avisos, no cachea nada.
 *
 * - "unsupported": el navegador no puede (ej. iPhone sin instalar la web en
 *   la pantalla de inicio).
 * - "unconfigured": al servidor le faltan las claves para mandar avisos (o
 *   están mal cargadas).
 * - "denied": la persona (o el navegador) bloqueó los avisos de este sitio.
 * - "off" / "on": se puede activar / está activado.
 */
export type PushState =
  | "unsupported"
  | "unconfigured"
  | "denied"
  | "off"
  | "on";

const SW_URL = "/sw.js";
const PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";

let serverReady: Promise<boolean> | null = null;

/**
 * ¿El servidor puede enviar? Se pregunta una vez por carga del panel. Si no se
 * pudo preguntar (se cortó la red) no se frena a la persona: se reintenta la
 * próxima vez.
 */
function pushServerReady(): Promise<boolean> {
  serverReady ??= getPushServerReadyAction().catch(() => {
    serverReady = null;
    return true;
  });
  return serverReady;
}

function supported(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

/** La clave pública viene en base64 "url-safe"; el navegador pide bytes. */
function keyBytes(base64Url: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (base64Url.length % 4)) % 4);
  const raw = atob((base64Url + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function currentSubscription(): Promise<PushSubscription | null> {
  const reg = await navigator.serviceWorker.getRegistration(SW_URL);
  return reg ? reg.pushManager.getSubscription() : null;
}

/**
 * Tope para que el navegador se anote en su servicio de avisos (el de Google
 * en Chrome, el de Apple en Safari). Si ese servicio no contesta, la promesa
 * puede quedar colgada para siempre y el botón quedaba en "Activando…"
 * (visto en una prueba con Chrome, 2026-12-06).
 */
const SUBSCRIBE_TIMEOUT_MS = 20_000;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () =>
        reject(new Error("El servicio de avisos del navegador no respondió.")),
      ms,
    );
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function toPayload(sub: PushSubscription) {
  const json = sub.toJSON();
  return {
    endpoint: sub.endpoint,
    p256dh: json.keys?.p256dh ?? "",
    auth: json.keys?.auth ?? "",
  };
}

async function readPushState(): Promise<PushState> {
  if (!supported()) return "unsupported";
  if (!PUBLIC_KEY) return "unconfigured";
  if (Notification.permission === "denied") return "denied";
  if (!(await pushServerReady())) return "unconfigured";
  try {
    const sub = await currentSubscription();
    if (sub && Notification.permission === "granted") {
      // Se vuelve a guardar por si cambió de cuenta en este navegador.
      void savePushSubscriptionAction(toPayload(sub));
      return "on";
    }
  } catch {
    // sin service worker todavía: está apagado
  }
  return "off";
}

/**
 * Estado de los avisos en este navegador. Lo piden la campana y el cartel de
 * "activá los avisos" a la vez: se averigua una sola vez por carga del panel y
 * se actualiza solo cuando se activan o desactivan.
 */
let knownState: Promise<PushState> | null = null;

export function getPushState(): Promise<PushState> {
  knownState ??= readPushState().catch(() => {
    knownState = null;
    return "off" as const;
  });
  return knownState;
}

/** Evento de la página: cambió el estado de los avisos en este dispositivo. */
const PUSH_CHANGED_EVENT = "hefesto:push-changed";

function announce(state: PushState): PushState {
  knownState = Promise.resolve(state);
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent<PushState>(PUSH_CHANGED_EVENT, { detail: state }),
    );
  }
  return state;
}

/** Avisa cuando se activan o desactivan los avisos desde cualquier lado. */
export function onPushChange(listener: (state: PushState) => void) {
  const handler = (e: Event) => listener((e as CustomEvent<PushState>).detail);
  window.addEventListener(PUSH_CHANGED_EVENT, handler);
  return () => window.removeEventListener(PUSH_CHANGED_EVENT, handler);
}

/**
 * iPhone o iPad en el navegador común: ahí no hay avisos, pero sí los hay si
 * el panel se agrega a la pantalla de inicio y se abre desde ese ícono (desde
 * iOS 16.4). Sirve para explicar cómo, en vez de no ofrecer nada.
 */
export function needsHomeScreenForPush(): boolean {
  if (supported() || !isAppleMobile() || isStandaloneApp()) return false;
  const version = appleOsVersion();
  if (!version) return true;
  const [major, minor] = version;
  return major > 16 || (major === 16 && minor >= 4);
}

/**
 * Pide permiso, registra el service worker y guarda el dispositivo. Llamarla
 * directo desde el toque o clic (el iPhone solo muestra el pedido de permiso
 * si viene de un toque).
 */
export async function enablePush(): Promise<PushState> {
  if (!supported()) return "unsupported";
  if (!PUBLIC_KEY) return "unconfigured";
  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    // "default" = cerró el pedido sin elegir: queda como estaba.
    return permission === "denied" ? announce("denied") : "off";
  }
  const reg = await navigator.serviceWorker.register(SW_URL);
  await navigator.serviceWorker.ready;
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await withTimeout(
      reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: keyBytes(PUBLIC_KEY),
      }),
      SUBSCRIBE_TIMEOUT_MS,
    ));
  const saved = await savePushSubscriptionAction(toPayload(sub));
  if (!saved.ok) {
    await sub.unsubscribe().catch(() => undefined);
    throw new Error("No se pudo guardar el dispositivo.");
  }
  return announce("on");
}

export async function disablePush(): Promise<PushState> {
  if (!supported()) return "unsupported";
  const sub = await currentSubscription().catch(() => null);
  if (sub) {
    await deletePushSubscriptionAction(sub.endpoint).catch(() => undefined);
    await sub.unsubscribe().catch(() => undefined);
  }
  return announce("off");
}
