"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { Sidebar } from "./sidebar";
import { BrandMark } from "./brand-mark";
import { ThemeSwitcher } from "./theme-switcher";
import { AdminNotificationBell } from "@/features/notifications/components/admin-notification-bell";
import { PushInvite } from "@/features/notifications/components/push-invite";
import { AnioNuevoSaludo } from "@/features/saludos/anio-nuevo-saludo";
import { NovedadesGuide } from "@/features/novedades/components/novedades-guide";
import { AssistantWidget } from "@/features/assistant/components/assistant-widget";
import { CommandPalette, openPalette } from "./command-palette";
import { cn } from "@/lib/utils";

/**
 * Estructura del panel: topbar SIEMPRE visible (2026-07-11) con las acciones
 * globales — volver a la tienda, tema claro/oscuro y la campana de
 * notificaciones (instancia ÚNICA: antes se montaba también en el sidebar y
 * duplicaba fetch/polling) — + sidebar compacto. En móvil el sidebar es un
 * drawer off-canvas con backdrop; se cierra al navegar, al tocar el backdrop
 * o con Escape.
 */
// "v2" (2026-12-06): hasta ahora la clase salía pegada ("admin-shellnav-
// collapsed") y plegar el menú en la compu no hacía nada visible. Con la clave
// nueva nadie arranca con el menú escondido por un clic viejo que no se vio.
const NAV_COLLAPSED_KEY = "admin-nav-collapsed:v2";

// Preferencia "menú plegado" como sistema externo (useSyncExternalStore): el
// servidor dibuja siempre el menú abierto y, ya en el navegador, React pasa a
// lo guardado sin desajuste de hidratación. Leerla en el useState hacía que,
// al recargar con el menú plegado, se viera abierto y el primer clic no hiciera
// nada (la clase del servidor quedaba puesta).
let navCollapsedMemory: boolean | null = null; // si no hay localStorage
const navListeners = new Set<() => void>();

function readNavCollapsed(): boolean {
  if (navCollapsedMemory !== null) return navCollapsedMemory;
  try {
    return localStorage.getItem(NAV_COLLAPSED_KEY) === "1";
  } catch {
    return false;
  }
}

function writeNavCollapsed(next: boolean) {
  navCollapsedMemory = next;
  try {
    localStorage.setItem(NAV_COLLAPSED_KEY, next ? "1" : "0");
  } catch {}
  for (const listener of navListeners) listener();
}

function subscribeNavCollapsed(listener: () => void) {
  navListeners.add(listener);
  return () => {
    navListeners.delete(listener);
  };
}

export function AdminShell({
  perms,
  logoUrl,
  user,
  children,
}: {
  perms?: Record<string, boolean>;
  /** Logo del negocio (Config → Negocio): el MISMO que la tienda. */
  logoUrl?: string | null;
  /** Quién está usando el panel (pie del menú lateral). */
  user?: { id: string; name: string; role: string } | null;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  // Colapsar el sidebar en desktop: el burger lo oculta/muestra para "ver mejor".
  const collapsed = useSyncExternalStore(
    subscribeNavCollapsed,
    readNavCollapsed,
    () => false,
  );
  // Un solo botón para ambos casos: en desktop (sidebar fijo) alterna colapsado;
  // en móvil abre/cierra el drawer off-canvas.
  const toggleNav = () => {
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(min-width: 768px)").matches
    ) {
      writeNavCollapsed(!collapsed);
    } else {
      setMenuOpen((o) => !o);
    }
  };

  // El menú se cierra al tocar un link (onNavigate en el Sidebar), el backdrop
  // o Escape. Con el drawer abierto: bloquear el scroll del fondo y cerrar con Escape.
  useEffect(() => {
    if (!menuOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  return (
    <div
      suppressHydrationWarning
      // cn() y no un template: el formateador (prettier-plugin-tailwindcss) le
      // borraba el espacio a " nav-collapsed" y la clase quedaba pegada.
      className={cn("admin-shell", collapsed && "nav-collapsed")}
    >
      <header className="admin-topbar">
        <button
          type="button"
          className="admin-burger"
          aria-label="Mostrar u ocultar menú"
          aria-expanded={menuOpen}
          onClick={toggleNav}
        >
          <svg
            viewBox="0 0 24 24"
            width="22"
            height="22"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            aria-hidden
          >
            <path d="M3 6h18M3 12h18M3 18h18" />
          </svg>
        </button>
        <Link href="/admin" className="brand" aria-label="HEFESTO Admin">
          {/* El mismo logo de la tienda, redondeado (2026-07-24). */}
          {logoUrl ? (
            <Image
              src={logoUrl}
              alt=""
              width={26}
              height={26}
              className="h-[26px] w-[26px] rounded-md object-cover"
            />
          ) : (
            <BrandMark size={26} />
          )}
          <span className="brand-name text-[14px]">
            HEFESTO<b> Admin</b>
          </span>
        </Link>
        {/* Buscador global (Ctrl+K), al centro en escritorio. */}
        <button
          type="button"
          className="topbar-search"
          onClick={openPalette}
          aria-label="Buscar en el panel"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            aria-hidden
          >
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <span className="topbar-search-text">
            Buscar producto, cliente o sección…
          </span>
          <kbd>Ctrl K</kbd>
        </button>
        {/* Acciones globales: tienda + tema + notificaciones (única campana) */}
        <span className="ml-auto flex items-center gap-2">
          <Link
            href="/"
            className="text-dim hover:text-fg flex items-center gap-1.5 text-xs font-medium whitespace-nowrap transition-colors"
            title="Volver a la tienda"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              width="16"
              height="16"
              aria-hidden
            >
              <path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
              <path d="M9 22V12h6v10" />
            </svg>
            <span className="hidden sm:inline">Volver a la tienda</span>
          </Link>
          <ThemeSwitcher />
          <AdminNotificationBell />
        </span>
      </header>

      <div className="admin-body">
        <Sidebar
          perms={perms}
          open={menuOpen}
          onNavigate={() => setMenuOpen(false)}
          logoUrl={logoUrl}
          user={user}
        />

        {menuOpen ? (
          <div
            className="sidebar-backdrop"
            onClick={() => setMenuOpen(false)}
            aria-hidden
          />
        ) : null}

        <main id="main" className="admin-content">
          {/* "¿Querés recibir avisos en este dispositivo?" (2026-12-06). */}
          <PushInvite />
          {children}
        </main>
      </div>

      {/* Guía de lo último que se agregó: se abre sola una vez. */}
      {user ? <NovedadesGuide userId={user.id} /> : null}

      {/* Saludo de Año Nuevo al equipo: solo el 1 de enero, una vez. */}
      {user ? <AnioNuevoSaludo userId={user.id} name={user.name} /> : null}

      {/* Buscador global Ctrl+K */}
      <CommandPalette perms={perms} />

      {/* Asistente IA del negocio (burbuja flotante, solo en el admin) */}
      {/* En el chat del Asistente IA la burbuja taparía el botón Enviar. */}
      {pathname.startsWith("/admin/ia") ? null : <AssistantWidget />}
    </div>
  );
}
