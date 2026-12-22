import { and, desc, eq, sql } from "drizzle-orm";
import { AppError, InvalidTransitionError } from "@/core/errors";
import { db } from "@/core/db";
import {
  couponRedemptions,
  coupons,
  manualSales,
  orderItems,
  orderStatusHistory,
  orders,
  pointTransactions,
} from "@/core/db/schema";
import { ARCHIVE_AFTER_DAYS } from "./archive";
import type {
  NewOrder,
  NewOrderItem,
  Order,
  OrderItem,
  OrderStatus,
  OrderWithItems,
} from "./types";

// Inyección ligera (Cap. 6): por defecto la conexión real; en tests se puede
// pasar otra base. El repository es la ÚNICA puerta a la base (Cap. 5).
type Database = typeof db;

// Datos para crear un pedido completo: la cabecera + sus líneas. El `orderId`
// de cada línea lo pone el repository una vez que existe el pedido.
export type CreateOrderInput = {
  order: NewOrder;
  items: Array<Omit<NewOrderItem, "orderId">>;
  redeemCoupon?: { couponId: string };
};

/**
 * Crea pedido + ítems + primer registro de historial en UNA transacción.
 * Si cualquier paso falla, no queda nada a medias (atomicidad, Cap. 11/15).
 */
export async function createOrder(
  input: CreateOrderInput,
  database: Database = db,
): Promise<Order> {
  return database.transaction(async (tx) => {
    const [created] = await tx.insert(orders).values(input.order).returning();
    if (!created) throw new Error("No se pudo crear el pedido");

    if (input.items.length > 0) {
      await tx
        .insert(orderItems)
        .values(input.items.map((it) => ({ ...it, orderId: created.id })));
    }

    // Historial inicial: nace en su estado (from = null). Lo registra quien
    // lo creó (el cliente).
    await tx.insert(orderStatusHistory).values({
      orderId: created.id,
      fromStatus: null,
      toStatus: created.status,
      changedBy: created.customerId,
      note: "Pedido creado",
    });

    // Canje del cupón (atómico): suma un uso y registra el canje. El tope de
    // usos se re-chequea ACÁ, dentro de la transacción: la validación previa
    // (service) es leer-luego-escribir y bajo concurrencia podía excederse.
    // Si otro pedido ganó el último uso, no matchea fila y se revierte todo.
    if (input.redeemCoupon) {
      const [redeemed] = await tx
        .update(coupons)
        .set({ usedCount: sql`${coupons.usedCount} + 1` })
        .where(
          and(
            eq(coupons.id, input.redeemCoupon.couponId),
            sql`(${coupons.maxUses} is null or ${coupons.usedCount} < ${coupons.maxUses})`,
          ),
        )
        .returning({ id: coupons.id });
      if (!redeemed) {
        throw new AppError(
          "INVALID_COUPON",
          "El cupón llegó a su límite de usos.",
        );
      }
      await tx.insert(couponRedemptions).values({
        couponId: input.redeemCoupon.couponId,
        orderId: created.id,
        customerId: created.customerId,
      });
    }

    return created;
  });
}

/** Pedido por id, con sus líneas y su historial ordenado. */
export async function findOrderById(
  id: string,
  database: Database = db,
): Promise<OrderWithItems | null> {
  const order = await database.query.orders.findFirst({
    where: eq(orders.id, id),
    with: {
      items: true,
      history: { orderBy: (h, { asc }) => [asc(h.createdAt)] },
    },
  });
  return order ?? null;
}

/** Pedido por su número público, con ítems e historial (para la confirmación). */
export async function findOrderDetailByNumber(
  orderNumber: string,
  database: Database = db,
): Promise<OrderWithItems | null> {
  const order = await database.query.orders.findFirst({
    where: eq(orders.orderNumber, orderNumber),
    with: {
      items: true,
      history: { orderBy: (h, { asc }) => [asc(h.createdAt)] },
    },
  });
  return order ?? null;
}

/** Pedido por su número público (HEF-XXXX). */
export async function findOrderByNumber(
  orderNumber: string,
  database: Database = db,
): Promise<Order | null> {
  const order = await database.query.orders.findFirst({
    where: eq(orders.orderNumber, orderNumber),
  });
  return order ?? null;
}

/** Pedidos de un cliente, del más nuevo al más viejo. */
export async function findOrdersByCustomer(
  customerId: string,
  database: Database = db,
): Promise<Array<Order & { items: OrderItem[] }>> {
  return database.query.orders.findMany({
    where: eq(orders.customerId, customerId),
    orderBy: (o, { desc }) => [desc(o.createdAt)],
    with: { items: true },
  });
}

/**
 * Cambia el estado de un pedido y registra la transición en el historial, todo
 * en una transacción. Devuelve el pedido actualizado.
 */
export async function updateOrderStatus(
  params: {
    orderId: string;
    fromStatus: OrderStatus;
    toStatus: OrderStatus;
    paidAt?: Date | null;
    changedBy?: string | null;
    note?: string | null;
  },
  database: Database = db,
): Promise<Order> {
  return database.transaction(async (tx) => {
    // La transición es CONDICIONAL al estado de partida (compare-and-set):
    // si otro proceso (webhook + admin, o dos reintentos del webhook) movió el
    // pedido primero, acá no matchea fila y NO se aplica dos veces la misma
    // transición (auditoría 2026-07, hallazgo I3).
    const [updated] = await tx
      .update(orders)
      .set({
        status: params.toStatus,
        ...(params.paidAt !== undefined ? { paidAt: params.paidAt } : {}),
        // Al cancelar/reembolsar guardamos el motivo (viene como `note`) en el
        // pedido, para mostrarlo en el detalle. En otras transiciones no se toca.
        ...((params.toStatus === "cancelled" ||
          params.toStatus === "refunded") &&
        params.note
          ? { cancelReason: params.note }
          : {}),
      })
      .where(
        and(
          eq(orders.id, params.orderId),
          eq(orders.status, params.fromStatus),
        ),
      )
      .returning();
    if (!updated) {
      throw new InvalidTransitionError(
        "El pedido cambió de estado mientras se procesaba. Recargá e intentá de nuevo.",
      );
    }

    await tx.insert(orderStatusHistory).values({
      orderId: params.orderId,
      fromStatus: params.fromStatus,
      toStatus: params.toStatus,
      changedBy: params.changedBy ?? null,
      note: params.note ?? null,
    });

    return updated;
  });
}

/** Pedidos para el panel (admin ve todos), con filtro por estado y paginación. */
export async function findOrdersForAdmin(
  opts: { status?: OrderStatus; page: number; pageSize: number },
  database: Database = db,
): Promise<{
  items: Array<
    Order & {
      customer: { fullName: string | null } | null;
      // Líneas del pedido (nombre + cantidad) para el resumen de la tabla.
      items: Array<{ productName: string; quantity: number }>;
    }
  >;
  total: number;
}> {
  const where = opts.status ? eq(orders.status, opts.status) : undefined;
  const offset = (opts.page - 1) * opts.pageSize;

  const [items, totalRows] = await Promise.all([
    database.query.orders.findMany({
      where,
      with: {
        customer: { columns: { fullName: true } },
        // Ítems (nombre + cantidad) para el resumen "qué se pidió" de la tabla.
        items: { columns: { productName: true, quantity: true } },
      },
      orderBy: [desc(orders.createdAt)],
      limit: opts.pageSize,
      offset,
    }),
    database
      .select({ count: sql<number>`count(*)::int` })
      .from(orders)
      .where(where),
  ]);

  return { items, total: totalRows[0]?.count ?? 0 };
}

/** Pedido completo para el panel: ítems, historial y datos del cliente. */
export async function findOrderDetailForAdmin(
  id: string,
  database: Database = db,
): Promise<
  | (OrderWithItems & {
      customer: { fullName: string | null; phone: string | null } | null;
    })
  | null
> {
  const order = await database.query.orders.findFirst({
    where: eq(orders.id, id),
    with: {
      items: true,
      history: { orderBy: (h, { asc }) => [asc(h.createdAt)] },
      customer: { columns: { fullName: true, phone: true } },
    },
  });
  return order ?? null;
}

/** Actualiza datos editables del pedido (tracking / nota interna). */
export async function updateOrderMeta(
  orderId: string,
  fields: { trackingCode?: string | null; internalNote?: string | null },
  database: Database = db,
): Promise<Order> {
  const [row] = await database
    .update(orders)
    .set(fields)
    .where(eq(orders.id, orderId))
    .returning();
  if (!row) throw new Error("No se pudo actualizar el pedido");
  return row;
}

/**
 * Borra un pedido por id de forma permanente y ATÓMICA, revirtiendo lo que el
 * pedido había generado (Cap. 11/15). Todo en una transacción: o se revierte y
 * borra todo, o no se toca nada.
 *
 * 1) Cupones: por cada redención del pedido bajamos `usedCount` del cupón (sin
 *    pasar de 0) y borramos la redención, así el uso queda libre de nuevo.
 * 2) Puntos: borramos las transacciones de puntos del pedido. El saldo se
 *    calcula sumando `delta` (no hay saldo cacheado), así que borrarlas devuelve
 *    el saldo al estado previo; sin esto, la FK las dejaría con order_id = null
 *    inflando el saldo del cliente.
 * 3) Pedido: ítems, historial y chat cascadean por su FK (onDelete: cascade);
 *    print_jobs queda con order_id = null (histórico de producción).
 *
 * La regla de QUIÉN puede borrar (solo admin) vive en la action; la de que el
 * pedido exista, en el service.
 */
export async function deleteOrder(
  id: string,
  database: Database = db,
): Promise<void> {
  await database.transaction(async (tx) => {
    const redemptions = await tx
      .select({ couponId: couponRedemptions.couponId })
      .from(couponRedemptions)
      .where(eq(couponRedemptions.orderId, id));
    for (const r of redemptions) {
      if (!r.couponId) continue;
      await tx
        .update(coupons)
        .set({ usedCount: sql`greatest(${coupons.usedCount} - 1, 0)` })
        .where(eq(coupons.id, r.couponId));
    }
    await tx.delete(couponRedemptions).where(eq(couponRedemptions.orderId, id));

    await tx.delete(pointTransactions).where(eq(pointTransactions.orderId, id));

    await tx.delete(orders).where(eq(orders.id, id));
  });
}

/** Fuera del archivo (mismo criterio que `isArchivedSale`). */
const notArchived = (t: typeof orders | typeof manualSales) =>
  sql`not (${t.status} = 'pending_payment' and ${t.createdAt} < now() - ${sql.raw(`interval '${ARCHIVE_AFTER_DAYS} days'`)})`;

/** Conteo de pedidos por estado, sin los archivados (chips del panel). */
export async function countOrdersByStatus(
  database: Database = db,
): Promise<Record<string, number>> {
  const rows = await database
    .select({ status: orders.status, count: sql<number>`count(*)::int` })
    .from(orders)
    .where(notArchived(orders))
    .groupBy(orders.status);
  const map: Record<string, number> = {};
  for (const r of rows) map[r.status] = r.count;
  return map;
}

/**
 * Pedidos online + ventas manuales por estado, sumados (2026-10-21): el
 * inicio y el menú muestran "pendientes de pago" y "en producción" contando
 * las dos cosas, igual que la pantalla de Pedidos y la cola.
 */
export async function countAllSalesByStatus(
  database: Database = db,
): Promise<Record<string, number>> {
  const [online, manual] = await Promise.all([
    countOrdersByStatus(database),
    database
      .select({
        status: manualSales.status,
        count: sql<number>`count(*)::int`,
      })
      .from(manualSales)
      .where(notArchived(manualSales))
      .groupBy(manualSales.status),
  ]);
  const map: Record<string, number> = { ...online };
  for (const r of manual) map[r.status] = (map[r.status] ?? 0) + r.count;
  return map;
}
