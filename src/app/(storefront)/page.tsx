import { Portada } from "@/components/home/portada";

// La portada se arma una vez y sale de la CDN; se rehace cuando cambia algo de
// la tienda (ver core/cache/tienda.ts) o, como mucho, cada una hora. Por eso NO
// lee `searchParams`: la vista previa del panel (`/?_preview=…`) va a
// /vidriera/previa por un rewrite de next.config.ts.
export const revalidate = 3600;
// Red de seguridad: la base está lejos; damos aire a la función para que la
// latencia no corte un render que estaba por resolver (estabilización 2026-07).
export const maxDuration = 30;

export default function Home() {
  return <Portada />;
}
