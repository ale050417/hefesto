import { Suspense, type ReactNode } from "react";
import { requireStaff } from "@/core/auth/session";
import { getAllPerms } from "@/core/auth/permissions";
import { getBrandSettings } from "@/features/settings/service";
import { PermsProvider } from "@/components/auth/perms-provider";
import { AdminShell } from "@/components/layout/admin-shell";
import { ScrollToTopOnNavigate } from "@/components/layout/scroll-to-top-on-navigate";
import { AdminLiveRefresh } from "@/components/layout/admin-live-refresh";

// Tope de ejecución del render del panel. Sin esto, un request que se
// cuelga esperando conexión a la DB podía retenerla hasta 300 s (default de
// la plataforma) y agravar el agotamiento del pool. 30 s corta rápido.
export const maxDuration = 30;

export default async function AdminLayout({
  children,
}: {
  children: ReactNode;
}) {
  // Candado 2: autorización por rol (admin/operador) en el servidor.
  const user = await requireStaff();
  // Permisos completos (ver/crear/editar/eliminar por módulo), en UNA pasada.
  // Para el sidebar (filtra por "ver") y para el contexto de la UI.
  // El logo del negocio (Config → Negocio) es el MISMO que muestra la tienda.
  const [allPerms, brand] = await Promise.all([
    getAllPerms(),
    getBrandSettings().catch(() => null),
  ]);
  const verMap = Object.fromEntries(
    Object.entries(allPerms).map(([k, v]) => [k, v.ver]),
  );
  return (
    <PermsProvider value={allPerms}>
      {/* Cambiar de sección empieza arriba, no a mitad de página. */}
      <Suspense fallback={null}>
        <ScrollToTopOnNavigate />
      </Suspense>
      {/* Lo que carga un empleado aparece solo, sin recargar la página. */}
      <AdminLiveRefresh />
      <AdminShell
        perms={verMap}
        logoUrl={brand?.logoUrl ?? null}
        user={{
          id: user.id,
          name: user.profile?.fullName?.trim() || user.email || "Equipo",
          role: user.profile?.role ?? "operator",
        }}
      >
        {children}
      </AdminShell>
    </PermsProvider>
  );
}
