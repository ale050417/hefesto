"use client";

import { useEffect } from "react";
import { WishlistLoader } from "@/features/wishlist/components/wishlist-loader";
import { cargarSesionTienda, useSesionTienda } from "../sesion-tienda";
import { SessionGuard } from "./session-guard";

/**
 * Averigua de quién es la sesión y monta el guardián del carrito y los
 * favoritos.
 *
 * Se resuelve en el navegador (2026-12-25): cuando lo hacía el layout, leer la
 * cookie obligaba a rearmar TODAS las páginas de la tienda en cada visita, y eso
 * fue lo que agotó la CPU de Vercel.
 */
export function SessionGuardMount() {
  const sesion = useSesionTienda((s) => s.sesion);
  useEffect(() => {
    void cargarSesionTienda();
    // Volver con "atrás" puede revivir la página de antes de cerrar sesión.
    const alVolver = (e: PageTransitionEvent) => {
      if (e.persisted) void cargarSesionTienda();
    };
    window.addEventListener("pageshow", alVolver);
    return () => window.removeEventListener("pageshow", alVolver);
  }, []);

  const userId = sesion === undefined ? undefined : (sesion?.id ?? null);
  return (
    <>
      <SessionGuard userId={userId} />
      {/* Los favoritos también son de esta sesión: se recargan cuando cambia
          el usuario. */}
      <WishlistLoader userId={userId} />
    </>
  );
}
