import { create } from "zustand";

/** Lo que la tienda necesita saber de quien navega. */
export type SesionTienda = {
  id: string;
  name: string;
  email: string | null;
  isStaff: boolean;
  /** Saldo de puntos; null para el equipo o si no se pudo leer. */
  points: number | null;
};

/**
 * `undefined` = todavía no se sabe, o no se pudo verificar. NO es lo mismo que
 * `null` ("no hay sesión"): con `null` se limpia el carrito guardado
 * (ver sessionScope.ts), y eso no tiene vuelta atrás.
 */
type Estado = {
  sesion: SesionTienda | null | undefined;
  /** Hay un pedido en curso o todavía no se preguntó. */
  cargando: boolean;
};

export const useSesionTienda = create<Estado>(() => ({
  sesion: undefined,
  cargando: true,
}));

/** ¿Hay cookie de sesión de Supabase? (`sb-<ref>-auth-token`, con o sin `.n`) */
export function hayCookieDeSesion(cookies: string): boolean {
  return /(?:^|;\s*)sb-[^=;]*-auth-token(?:\.\d+)?=[^;]/.test(cookies);
}

/** Relee la sesión. Sin cookie no hace ningún pedido al servidor. */
export async function cargarSesionTienda(): Promise<void> {
  if (!hayCookieDeSesion(document.cookie)) {
    listo(null);
    return;
  }
  try {
    const res = await fetch("/api/sesion", { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const { sesion } = (await res.json()) as { sesion: SesionTienda | null };
    // Sin usuario pero con la cookie todavía puesta: no se pudo verificar
    // (Supabase caído). Si la sesión venció de verdad, el servidor la borró.
    listo(sesion ?? (hayCookieDeSesion(document.cookie) ? undefined : null));
  } catch (e) {
    console.error("[sesion] no se pudo leer la sesión:", e);
    // Se conserva lo que ya se sabía de esta persona.
    listo(useSesionTienda.getState().sesion);
  }
}

function listo(sesion: SesionTienda | null | undefined): void {
  useSesionTienda.setState({ sesion, cargando: false });
  // Marca que puso el script del <head> para no mostrar "Iniciar sesión" a
  // quien ya entró mientras se confirma quién es (ver app/layout.tsx).
  document.documentElement.removeAttribute("data-sesion");
}
