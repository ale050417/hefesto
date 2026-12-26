import { CatalogoVista } from "@/features/products/components/catalogo-vista";

/**
 * El catálogo SIN filtros, que es el que más se visita: sale de la CDN. Se
 * llega por `/catalogo` (rewrite en next.config.ts); con cualquier filtro, orden
 * o página responde `catalogo/page.tsx`, que se arma en cada pedido.
 */
export const revalidate = 3600;
export const maxDuration = 30;
export const metadata = { alternates: { canonical: "/catalogo" } };

export default function CatalogoCompleto() {
  return <CatalogoVista raw={{}} />;
}
