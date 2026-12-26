import { CatalogoVista } from "@/features/products/components/catalogo-vista";

// Solo con filtros: `/catalogo` a secas lo responde vidriera/catalogo.
export const dynamic = "force-dynamic";
// Red de seguridad: la base está lejos; damos aire a la función para que la
// latencia no corte un render que estaba por resolver (estabilización 2026-07).
export const maxDuration = 30;

type SearchParams = Record<string, string | string[] | undefined>;

/** Deja solo strings no vacíos (sanitiza los query params). */
function clean(sp: SearchParams): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(sp)) {
    const val = Array.isArray(value) ? value[0] : value;
    if (typeof val === "string" && val !== "") out[key] = val;
  }
  return out;
}

export default async function CatalogoPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  return <CatalogoVista raw={clean(await searchParams)} />;
}
