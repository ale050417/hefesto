import { revalidateTag, unstable_cache } from "next/cache";

/**
 * Caché de la tienda pública (2026-12-25, para gastar menos CPU en Vercel).
 *
 * Las páginas públicas se arman UNA vez y se sirven desde la CDN. Lo que las
 * mantiene al día es la etiqueta `tienda`: la llevan los datos de la marca, que
 * lee el layout de todas las páginas, así que vencerla rehace la tienda entera.
 * Toda escritura que cambie algo que ve el cliente tiene que llamar a
 * `revalidarTienda()`.
 */
export const TAG_TIENDA = "tienda";

/**
 * Red de seguridad por si un cambio no avisó (y para lo que nadie avisa: más
 * vendidos, piezas impresas, cartel "Nuevo"). Las páginas repiten el número en
 * `export const revalidate = 3600` porque Next lo exige escrito a mano.
 */
export const TIENDA_SEGUNDOS = 3600;

/** Vence la caché de la tienda: la próxima visita ya ve el dato nuevo. */
export function revalidarTienda(): void {
  revalidateTag(TAG_TIENDA, { expire: 0 });
}

const marcaCorta = unstable_cache(async () => true, ["respaldo-tienda"], {
  revalidate: 15,
});

/**
 * Llamar cuando se muestra un valor de respaldo porque la base falló: baja la
 * vida de la página a segundos. Sin esto, un tropiezo de la base dejaría una
 * hora la portada sin banners o con el nombre por defecto.
 */
export async function acortarCache(): Promise<void> {
  try {
    await marcaCorta();
  } catch {
    /* sin caché disponible: no hay nada que acortar */
  }
}
