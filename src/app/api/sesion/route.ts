import { NextResponse } from "next/server";
import { getCurrentUser } from "@/core/auth/session";
import type { SesionTienda } from "@/features/auth/sesion-tienda";
import { getBalance } from "@/features/rewards/service";

export const dynamic = "force-dynamic";

/**
 * Quién está navegando la tienda. Las páginas públicas son iguales para todos
 * (salen de la CDN), así que la cabecera lo pregunta acá, y SOLO si el navegador
 * tiene cookie de sesión: un visitante sin cuenta no gasta este pedido.
 */
export async function GET() {
  const user = await getCurrentUser();
  let sesion: SesionTienda | null = null;
  if (user) {
    const role = user.profile?.role;
    const isStaff = role === "admin" || role === "operator";
    // Nombre a mostrar: el real si existe; si no, el email. Se recorta desde el
    // "@" (a veces el "nombre" guardado es un email entero) para no romper el chip.
    const raw = user.profile?.fullName?.trim() || user.email || "Usuario";
    sesion = {
      id: user.id,
      name: raw.split("@")[0] || "Usuario",
      email: user.email,
      isStaff,
      points: isStaff
        ? null
        : await getBalance(user.id).catch((e: unknown) => {
            console.error("[sesion] no se pudieron leer los puntos:", e);
            return null;
          }),
    };
  }
  return NextResponse.json(
    { sesion },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
