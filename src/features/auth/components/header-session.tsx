"use client";

import { NotificationBell } from "@/features/notifications/components/notification-bell";
import { useSesionTienda } from "../sesion-tienda";
import { AuthTrigger } from "./auth-trigger";
import { UserMenu } from "./user-menu";

/** Campana de avisos: solo con sesión iniciada. */
export function HeaderBell() {
  const sesion = useSesionTienda((s) => s.sesion);
  return sesion ? <NotificationBell key={sesion.id} /> : null;
}

/** Menú de la cuenta, o el botón de "Iniciar sesión" si no entró nadie. */
export function HeaderAccount() {
  const sesion = useSesionTienda((s) => s.sesion);
  if (!sesion) {
    return (
      <span className="hdr-anon">
        <AuthTrigger />
      </span>
    );
  }
  return (
    <UserMenu
      name={sesion.name}
      email={sesion.email}
      points={sesion.points}
      isClient={!sesion.isStaff}
      isStaff={sesion.isStaff}
    />
  );
}
