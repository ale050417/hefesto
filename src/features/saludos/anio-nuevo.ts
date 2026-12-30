import { dayKeyAr } from "@/lib/date-ar";

/**
 * Saludo de Año Nuevo de Ale al equipo (pedido de Ale, 2026-12-29): "que
 * salga cuando abran la página o la app el 1 de enero, una sola vez nomás".
 * Mismos textos en la app (mobile/lib/features/admin/saludos/anio_nuevo.dart).
 */
export const ANIO_NUEVO = {
  /** El único día en que se muestra (día de Argentina). */
  day: "2027-01-01",
  year: "2027",
  lines: [
    "Gracias por ser parte del equipo. Hefesto es lo que es por todo lo que hacemos juntos, cada día.",
    "Los quiero mucho. Este año vamos a seguir mejorando, como siempre: juntos.",
  ],
  sign: "Ale",
} as const;

/** ¿Hoy es 1 de enero en Argentina? */
export function esAnioNuevo(now: Date = new Date()): boolean {
  return dayKeyAr(now) === ANIO_NUEVO.day;
}

/** "agustin perez" → "Agustin" (solo el primer nombre, con mayúscula). */
export function primerNombre(fullName: string | null | undefined): string {
  const first = (fullName ?? "").trim().split(/\s+/)[0] ?? "";
  // Sin nombre cargado llega el correo: mejor saludar sin nombre.
  if (first.includes("@")) return "";
  return first ? first.charAt(0).toUpperCase() + first.slice(1) : "";
}
