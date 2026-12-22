/**
 * Recordatorios de demora para quien cotiza y produce (pedido de Ale,
 * 2026-12-21): cada día que pasa, avisarle que un presupuesto sigue sin
 * responder o que un pedido ya pagado sigue sin terminar. Puro: se testea.
 */

/** Se avisa a partir de un día entero de espera. */
export const REMIND_AFTER_MS = 24 * 60 * 60 * 1000;

export type LateItem = {
  title: string;
  customerName: string | null;
  since: Date;
};

export type Reminder = {
  title: string;
  /** Un renglón por pendiente, del más viejo al más nuevo. */
  lines: string[];
  link: string;
};

/** En la notificación entran pocos; el correo los lleva todos. */
const MAX_IN_BODY = 3;

export function daysWaiting(since: Date, now: number): number {
  return Math.max(0, Math.floor((now - since.getTime()) / REMIND_AFTER_MS));
}

function linesOf(items: LateItem[], now: number): string[] {
  return items
    .filter((it) => now - it.since.getTime() >= REMIND_AFTER_MS)
    .sort((a, b) => a.since.getTime() - b.since.getTime())
    .map((it) => {
      const d = daysWaiting(it.since, now);
      const who = it.customerName ? ` de ${it.customerName}` : "";
      return `${it.title || "Pedido"}${who}: hace ${d} ${d === 1 ? "día" : "días"}`;
    });
}

/** Los avisos de hoy; vacío si no hay nada demorado. */
export function buildReminders(
  input: { quotes: LateItem[]; orders: LateItem[] },
  now: number,
): Reminder[] {
  const out: Reminder[] = [];
  const quotes = linesOf(input.quotes, now);
  if (quotes.length > 0) {
    out.push({
      title:
        quotes.length === 1
          ? "Te estás tardando mucho con un presupuesto"
          : `Te estás tardando mucho con ${quotes.length} presupuestos`,
      lines: quotes,
      link: "/admin/consultas",
    });
  }
  const orders = linesOf(input.orders, now);
  if (orders.length > 0) {
    out.push({
      title:
        orders.length === 1
          ? "Te estás tardando mucho en terminar un pedido"
          : `Te estás tardando mucho en terminar ${orders.length} pedidos`,
      lines: orders,
      link: "/admin/produccion",
    });
  }
  return out;
}

/** Texto corto para la notificación. */
export function reminderBody(r: Reminder): string {
  const shown = r.lines.slice(0, MAX_IN_BODY).join(" · ");
  const rest = r.lines.length - MAX_IN_BODY;
  return rest > 0 ? `${shown} · y ${rest} más` : shown;
}

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Un solo correo por día con todo junto. */
export function reminderEmail(
  reminders: Reminder[],
  siteUrl: string,
): { subject: string; html: string } {
  const blocks = reminders
    .map(
      (r) => `
      <h2 style="margin:0 0 8px;font-size:18px">${esc(r.title)}</h2>
      <ul style="margin:0 0 8px;padding-left:20px">${r.lines
        .map((l) => `<li>${esc(l)}</li>`)
        .join("")}</ul>
      <p style="margin:0 0 24px"><a href="${esc(siteUrl + r.link)}">Ver en el panel</a></p>`,
    )
    .join("");
  return {
    subject:
      reminders.length === 1
        ? reminders[0]!.title
        : "Tenés presupuestos y pedidos demorados",
    html: `<div style="font-family:system-ui,sans-serif;max-width:560px">${blocks}
      <p style="color:#666;font-size:13px;margin:0">Este aviso llega una vez por día mientras haya algo demorado.</p>
    </div>`,
  };
}
