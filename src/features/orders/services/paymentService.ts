import { InvalidTransitionError } from "@/core/errors";
import {
  describeMpError,
  type CreatePreferenceParams,
  type CreatedPreference,
} from "@/core/payments/mercadopago";
import type { Order, OrderWithItems } from "../types";
import { awardForOrder } from "@/features/rewards/service";
import { OrderError } from "./orderService";
import { buildMpItems, totalDeItems } from "./mpItems";

export type StartPaymentResult = { redirectUrl: string; preferenceId: string };

// Dependencias inyectables (igual que en orderService) para testear sin red/DB.
export type PaymentDeps = {
  getOrder: (id: string) => Promise<OrderWithItems | null>;
  createPreference: (p: CreatePreferenceParams) => Promise<CreatedPreference>;
};

const defaultDeps: PaymentDeps = {
  getOrder: (id) => import("../repository").then((m) => m.findOrderById(id)),
  createPreference: (p) =>
    import("@/core/payments/mercadopago").then((m) => m.createPreference(p)),
};

/**
 * Inicia el pago con MercadoPago para un pedido ya creado. El monto sale de la
 * base (snapshots), nunca del cliente (Cap. 13). external_reference = id del
 * pedido, para que el webhook (Paso 38) lo encuentre.
 */
export async function startMercadoPagoPayment(
  orderId: string,
  opts: { siteUrl: string; payerEmail?: string },
  deps: PaymentDeps = defaultDeps,
): Promise<StartPaymentResult> {
  const order = await deps.getOrder(orderId);
  if (!order) throw new OrderError("NOT_FOUND", "No encontramos el pedido.");

  // Lo que se cobra tiene que ser EXACTAMENTE el total del pedido: productos
  // − cupón + envío. Antes se mandaban solo los productos y MercadoPago
  // cobraba de menos (envío) o de más (cupón) — bug real, 2026-08-03.
  const items = buildMpItems({
    orderNumber: order.orderNumber,
    items: order.items.map((it) => ({
      title: it.variantLabel
        ? `${it.productName} (${it.variantLabel})`
        : it.productName,
      quantity: it.quantity,
      unitPrice: Number(it.unitPrice),
    })),
    discountAmount: Number(order.discountAmount ?? 0),
    shippingCost: Number(order.shippingCost ?? 0),
  });

  // Cinturón de seguridad: si por lo que sea las líneas no suman el total del
  // pedido, se corta acá. Vale más un pago que no arranca que uno por el
  // importe equivocado.
  const aCobrar = totalDeItems(items);
  const total = Number(order.total);
  if (Math.abs(aCobrar - total) > 0.01) {
    console.error("[checkout] descuadre con MercadoPago", {
      orderNumber: order.orderNumber,
      aCobrar,
      total,
    });
    throw new OrderError(
      "PAYMENT_ERROR",
      "No pudimos iniciar el pago: el importe no coincide con el pedido. Escribinos por WhatsApp.",
    );
  }

  try {
    const pref = await deps.createPreference({
      externalReference: order.id,
      items,
      backUrls: {
        success: `${opts.siteUrl}/checkout/exito?pedido=${encodeURIComponent(order.orderNumber)}`,
        failure: `${opts.siteUrl}/checkout?pago=fallido`,
        pending: `${opts.siteUrl}/checkout/exito?pedido=${encodeURIComponent(order.orderNumber)}`,
      },
      notificationUrl: `${opts.siteUrl}/api/webhooks/mercadopago`,
      ...(opts.payerEmail ? { payerEmail: opts.payerEmail } : {}),
    });
    return { redirectUrl: pref.initPoint, preferenceId: pref.id };
  } catch (error) {
    const reason = describeMpError(error);
    console.error("[checkout] MercadoPago falló:", reason, error);
    throw new OrderError(
      "PAYMENT_ERROR",
      `No pudimos iniciar el pago con MercadoPago (${reason}). Probá de nuevo.`,
    );
  }
}

/** El pago alcanza para el pedido (ARS, sin faltante de más de $1). */
export function paymentCoversOrder(
  paid: { amount: number | null; currency: string | null },
  orderTotal: number,
): boolean {
  if (paid.currency != null && paid.currency !== "ARS") return false;
  if (paid.amount == null) return true; // MP no lo informó: no bloquear.
  return paid.amount >= orderTotal - 1;
}

// Confirmación del pago (la dispara el webhook). Idempotente: si el pedido ya
// salió de pending_payment, no hace nada.
export type ConfirmPaymentDeps = {
  getOrder: (id: string) => Promise<OrderWithItems | null>;
  markPaid: (params: {
    orderId: string;
    fromStatus: "pending_payment";
    toStatus: "confirmed";
    paidAt: Date;
    note: string;
  }) => Promise<Order>;
  /** Pago acreditado → descuenta filamento (idempotente; nunca lanza). */
  deductFilament?: (orderId: string) => Promise<unknown>;
};

const confirmDeps: ConfirmPaymentDeps = {
  getOrder: (id) => import("../repository").then((m) => m.findOrderById(id)),
  markPaid: (params) =>
    import("../repository").then((m) => m.updateOrderStatus(params)),
  deductFilament: (orderId) =>
    import("./orderInventory").then((m) => m.deductFilamentForOrder(orderId)),
};

/**
 * Marca un pedido como pagado (pending_payment → confirmed) y registra la
 * transición. Si ya fue procesado, devuelve el pedido sin cambios (idempotencia
 * para reintentos del webhook).
 */
export async function confirmOrderPayment(
  orderId: string,
  deps: ConfirmPaymentDeps = confirmDeps,
  paid?: { amount: number | null; currency: string | null },
): Promise<Order> {
  const order = await deps.getOrder(orderId);
  if (!order) throw new OrderError("NOT_FOUND", "No encontramos el pedido.");
  if (order.status !== "pending_payment") return order;
  // Defensa en profundidad (auditoría 2026-11-30): un pago aprobado con esta
  // referencia pero por MENOS plata (preferencia vieja, pago parcial, otra
  // integración de la cuenta) no confirma el pedido. Queda pendiente para
  // revisarlo a mano; se cobra de más nunca bloquea.
  if (paid && !paymentCoversOrder(paid, Number(order.total))) {
    console.error(
      `[webhook] pago no coincide con el pedido ${order.id}: ${paid.amount} ${paid.currency} vs ${order.total} ARS`,
    );
    return order;
  }

  let updated: Order;
  try {
    updated = await deps.markPaid({
      orderId: order.id,
      fromStatus: "pending_payment",
      toStatus: "confirmed",
      paidAt: new Date(),
      note: "Pago aprobado (MercadoPago)",
    });
  } catch (error) {
    // Otro reintento del webhook (u otro proceso) confirmó primero: el update
    // condicional no matcheó. Idempotencia: devolvemos el pedido como quedó.
    if (error instanceof InvalidTransitionError) {
      const again = await deps.getOrder(orderId);
      if (again) return again;
    }
    throw error;
  }
  try {
    await awardForOrder({
      customerId: updated.customerId,
      orderId: updated.id,
      orderTotal: Number(updated.total),
    });
  } catch (e) {
    console.error("[rewards] no se pudieron otorgar puntos:", e);
  }
  // Pago acreditado = la pieza se va a imprimir: descuenta filamento (diseño
  // 2026-07). Solo corre en el camino que GANÓ el compare-and-set; los
  // reintentos del webhook vuelven antes (idempotencia doble: acá y ledger).
  await deps.deductFilament?.(updated.id);
  return updated;
}

// Cancela un pedido que quedó pendiente porque el pago nunca se inició (evita
// pedidos "huérfanos"). Idempotente: solo actúa sobre pending_payment.
export type CancelPendingDeps = {
  getOrder: (id: string) => Promise<OrderWithItems | null>;
  markCancelled: (params: {
    orderId: string;
    fromStatus: "pending_payment";
    toStatus: "cancelled";
    note: string;
  }) => Promise<Order>;
};

const cancelDeps: CancelPendingDeps = {
  getOrder: (id) => import("../repository").then((m) => m.findOrderById(id)),
  markCancelled: (params) =>
    import("../repository").then((m) => m.updateOrderStatus(params)),
};

export async function cancelPendingOrder(
  orderId: string,
  deps: CancelPendingDeps = cancelDeps,
): Promise<Order> {
  const order = await deps.getOrder(orderId);
  if (!order) throw new OrderError("NOT_FOUND", "No encontramos el pedido.");
  if (order.status !== "pending_payment") return order;

  try {
    return await deps.markCancelled({
      orderId: order.id,
      fromStatus: "pending_payment",
      toStatus: "cancelled",
      note: "Pago no iniciado (MercadoPago)",
    });
  } catch (error) {
    // Idempotencia ante carrera: si alguien lo movió primero, devolvemos el
    // estado actual en vez de fallar.
    if (error instanceof InvalidTransitionError) {
      const again = await deps.getOrder(orderId);
      if (again) return again;
    }
    throw error;
  }
}
