import { and, eq, inArray, lte, sql } from "drizzle-orm";
import { env } from "@/core/config/env";
import { resolveAllowed } from "@/core/auth/perm-defs";
import { db } from "@/core/db";
import {
  inquiries,
  manualSales,
  orders,
  profiles,
  roles,
} from "@/core/db/schema";
import { sendEmail } from "@/core/email";
import { rateLimit } from "@/core/security/rate-limit";
import { getSupabaseAdmin } from "@/core/supabase/admin";
import { notifyStaffMember } from "@/features/notifications/service";
import {
  REMIND_AFTER_MS,
  buildReminders,
  reminderBody,
  reminderEmail,
  type LateItem,
} from "./reminder";

/** Pagado y todavía sin terminar ("Listo" ya cuenta como terminado). */
const IN_WORKSHOP = ["confirmed", "in_production"] as const;

/** Menos de un día: Vercel puede correr la tarea unos minutos antes o después. */
const ONCE_A_DAY_MS = 20 * 60 * 60 * 1000;

async function loadLate(
  now: number,
): Promise<{ quotes: LateItem[]; orders: LateItem[] }> {
  const limit = new Date(now - REMIND_AFTER_MS);
  const manualSince = sql<string>`coalesce(${manualSales.confirmedAt}, ${manualSales.createdAt})`;
  const onlineSince = sql<string>`coalesce(${orders.paidAt}, ${orders.createdAt})`;
  const [quotes, manual, online] = await Promise.all([
    db
      .select({
        title: inquiries.title,
        customerName: inquiries.customerName,
        since: inquiries.createdAt,
      })
      .from(inquiries)
      .where(
        and(eq(inquiries.status, "pending"), lte(inquiries.createdAt, limit)),
      ),
    db
      .select({
        title: manualSales.detail,
        customerName: manualSales.customerName,
        since: manualSince,
      })
      .from(manualSales)
      .where(
        and(
          inArray(manualSales.status, [...IN_WORKSHOP]),
          sql`${manualSince} <= ${limit.toISOString()}::timestamptz`,
        ),
      ),
    db
      .select({
        title: orders.orderNumber,
        customerName: profiles.fullName,
        since: onlineSince,
      })
      .from(orders)
      .leftJoin(profiles, eq(profiles.id, orders.customerId))
      .where(
        and(
          inArray(orders.status, [...IN_WORKSHOP]),
          sql`${onlineSince} <= ${limit.toISOString()}::timestamptz`,
        ),
      ),
  ]);
  return {
    quotes,
    orders: [...manual, ...online].map((o) => ({
      title: o.title ?? "Venta manual",
      customerName: o.customerName,
      since: new Date(o.since),
    })),
  };
}

/** Quien cotiza: operadores (no dueños) que pueden responder consultas. */
async function listQuoters(): Promise<string[]> {
  const rows = await db
    .select({
      id: profiles.id,
      enumRole: profiles.role,
      isAdmin: roles.isAdmin,
      permissions: roles.permissions,
    })
    .from(profiles)
    .innerJoin(roles, eq(roles.id, profiles.roleId))
    .where(and(eq(profiles.role, "operator"), eq(roles.isAdmin, false)));
  return rows
    .filter((r) =>
      resolveAllowed(
        {
          enumRole: r.enumRole,
          role: { isAdmin: r.isAdmin, permissions: r.permissions ?? {} },
        },
        "consultas",
        "editar",
      ),
    )
    .map((r) => r.id);
}

/**
 * Manda los recordatorios del día: una notificación por tema (presupuestos y
 * pedidos) y un solo correo. Como mucho una vez por día por persona, aunque la
 * tarea se dispare de más.
 */
export async function sendDelayReminders(
  now: number = Date.now(),
): Promise<{ people: number; reminders: number }> {
  const reminders = buildReminders(await loadLate(now), now);
  if (reminders.length === 0) return { people: 0, reminders: 0 };

  const mail = reminderEmail(reminders, env.NEXT_PUBLIC_SITE_URL);
  let people = 0;
  for (const id of await listQuoters()) {
    const turn = await rateLimit(`recordatorios:${id}`, {
      limit: 1,
      windowMs: ONCE_A_DAY_MS,
    });
    if (!turn.ok) continue;
    people++;
    for (const r of reminders) {
      await notifyStaffMember({
        profileId: id,
        kind: "delay",
        title: r.title,
        body: reminderBody(r),
        link: r.link,
      }).catch((e) => console.error("[recordatorios] aviso:", e));
    }
    try {
      const { data } = await getSupabaseAdmin().auth.admin.getUserById(id);
      if (data.user?.email) await sendEmail({ to: data.user.email, ...mail });
    } catch (e) {
      console.error("[recordatorios] correo:", e);
    }
  }
  return { people, reminders: reminders.length };
}
