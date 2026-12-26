import { Portada } from "@/components/home/portada";

/**
 * La portada en modo borrador, para el iframe de Configuración. Se llega por
 * `/?_preview=…` (rewrite en next.config.ts).
 */
export const dynamic = "force-dynamic";
export const maxDuration = 30;
export const metadata = { robots: { index: false, follow: false } };

export default function PortadaPrevia() {
  return <Portada isPreview />;
}
