"use server";

import { revalidatePath } from "next/cache";

import { z, type ZodError } from "zod";
import { getCurrentUser, isStaff } from "@/core/auth/session";
import { can, isAdmin } from "@/core/auth/permissions";
import { recordAudit } from "@/core/audit";
import {
  type ActionResult as CoreActionResult,
  toActionError,
} from "@/core/errors";
import { siteUrl } from "@/lib/site";
import { getAmortization } from "@/features/calculator/service";
import {
  checkoutSchema,
  manualSaleSchema,
  manualSaleEditSchema,
  orderMessageSchema,
  orderStatusSchema,
  type CheckoutInput,
} from "./schemas";
import { createOrder } from "./services/orderService";
import {
  computeManualSaleCosts,
  createManualSale,
  deleteManualSale,
  updateManualSaleStatus,
} from "./services/manualSaleService";
import {
  editManualSale,
  registerManualSale,
  removeManualSale,
  removeOnlineOrder,
} from "./manual-sale-flow";
import {
  catalogOrderDetail,
  catalogOrderMessage,
  catalogOrderSchema,
  catalogOrderToSale,
} from "./catalog-order";
import {
  buildManualSaleInput,
  saleCatalogItem,
  type SaleCatalogItem,
} from "./sale-catalog";
import {
  listColorCatalog,
  listFilamentsView,
} from "@/features/inventory/queries";
import { listProductsForSale } from "@/features/products/services/catalogService";
import { dayKeyAr } from "@/lib/date-ar";
import { getOrderCustomerId, sendOrderMessage } from "./services/orderChat";
import { notifyAdmins } from "@/features/notifications/service";
import {
  cancelPendingOrder,
  startMercadoPagoPayment,
} from "./services/paymentService";
import { deleteOrdersAdmin, setOrderMeta } from "./services/orderAdminService";
import { changeOrderStatus } from "./status-flow";
import type { OrderStatus } from "./types";
import {
  parseImportRow,
  IMPORT_MAX_ROWS,
  type ImportFieldKey,
} from "./import-sales";

type ActionResult =
  | { ok: true; orderNumber: string; redirectUrl?: string }
  | {
      ok: false;
      error: { code: string; message: string; fields?: Record<string, string> };
    };

function fieldErrors(error: ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.map(String).join(".") || "_";
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

/**
 * Crea el pedido desde el checkout. Autorización y validación en el servidor:
 * - exige sesión y toma el customerId de ahí (nunca del cliente);
 * - valida el payload con Zod;
 * - delega las reglas y el recálculo de precios en OrderService.
 */
export async function createOrderAction(
  input: CheckoutInput,
): Promise<ActionResult> {
  const user = await getCurrentUser();
  if (!user) {
    return {
      ok: false,
      error: {
        code: "UNAUTHORIZED",
        message: "Iniciá sesión para finalizar tu compra.",
      },
    };
  }

  const parsed = checkoutSchema.safeParse(input);
  if (!parsed.success) {
    // El mensaje tiene que decir DÓNDE está el problema. Antes todo caía en
    // "Revisá los datos del formulario", incluso cuando el formulario estaba
    // perfecto y lo que fallaba era una línea del carrito: el cliente revisaba
    // sus datos una y otra vez sin poder comprar (bug real, 2026-08-03).
    const fields = fieldErrors(parsed.error);
    const enElCarrito = Object.keys(fields).some((k) => k.startsWith("items"));
    return {
      ok: false,
      error: {
        code: enElCarrito ? "CART_INVALID" : "VALIDATION",
        message: enElCarrito
          ? "Hay un producto del carrito que no podemos procesar. Quitalo y volvé a agregarlo desde su página."
          : "Revisá los datos del formulario.",
        fields,
      },
    };
  }

  try {
    const order = await createOrder({
      ...parsed.data,
      customerId: user.id,
      customerBirthDate: user.profile?.birthDate ?? null,
    });

    // Aviso al panel: entró un pedido nuevo (best-effort; no bloquea la venta).
    await notifyAdmins({
      kind: "order",
      title: "Nuevo pedido",
      body: `${order.orderNumber} · $${Number(order.total).toLocaleString("es-AR")}`,
      link: `/admin/pedidos/${order.id}`,
    }).catch(() => undefined);

    // Solo MercadoPago necesita redirección al checkout externo. Transferencia
    // y efectivo quedan en pending_payment y van a la pantalla de éxito.
    if (parsed.data.paymentMethod === "mercadopago") {
      try {
        const { redirectUrl } = await startMercadoPagoPayment(order.id, {
          siteUrl,
          ...(user.email ? { payerEmail: user.email } : {}),
        });
        return { ok: true, orderNumber: order.orderNumber, redirectUrl };
      } catch (paymentError) {
        // El pago no se pudo iniciar: cancelamos el pedido para no dejarlo
        // huérfano en pending_payment.
        await cancelPendingOrder(order.id).catch(() => undefined);
        throw paymentError;
      }
    }

    return { ok: true, orderNumber: order.orderNumber };
  } catch (error) {
    return { ok: false, error: toActionError(error) };
  }
}

const NOT_STAFF = {
  ok: false as const,
  error: { code: "UNAUTHORIZED", message: "No autorizado" },
};

/**
 * Admin: registra una venta manual / histórica (mostrador o ventas previas).
 * NO usa el checkout: cliente por texto, total cargado a mano, estado a
 * elección. Se guarda en `manual_sales` (no en `orders`). Requiere staff.
 */
export async function createManualSaleAction(
  input: unknown,
): Promise<ActionResult> {
  if (!(await can("pedidos", "crear"))) return NOT_STAFF;
  const user = await getCurrentUser();
  const parsed = manualSaleSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: {
        code: "VALIDATION",
        message: "Revisá los datos de la venta.",
        fields: fieldErrors(parsed.error),
      },
    };
  }
  try {
    // Costos, alta, stock, revalidación y auditoría: compartidos con la API de
    // la app (ver manual-sale-flow.ts).
    const sale = await registerManualSale({
      input: parsed.data,
      actorId: user?.id ?? null,
    });
    return { ok: true, orderNumber: sale.id };
  } catch (error) {
    return { ok: false, error: toActionError(error) };
  }
}

/**
 * Catálogo para el "Pedido de catálogo": qué se puede pedir de cada producto
 * y a qué precio (lo mismo que ve la app al cargar una venta). Se pide al
 * abrir la ventana, no con la página.
 */
export async function loadSaleCatalogAction(): Promise<
  { ok: true; items: SaleCatalogItem[] } | { ok: false; message: string }
> {
  if (!(await can("pedidos", "crear"))) {
    return { ok: false, message: "No tenés permiso para cargar pedidos." };
  }
  try {
    const [products, filaments, colors] = await Promise.all([
      listProductsForSale(),
      listFilamentsView(),
      listColorCatalog().catch(() => []),
    ]);
    const hexByColor = new Map(
      colors
        .filter((c) => c.hex)
        .map((c) => [c.name.trim().toLowerCase(), c.hex as string]),
    );
    return {
      ok: true,
      items: products.map((p) => saleCatalogItem(p, filaments, hexByColor)),
    };
  } catch {
    return { ok: false, message: "No pudimos traer el catálogo." };
  }
}

/**
 * Pedido de catálogo (pedido de Ale, 2026-12-29): atención al cliente carga
 * un producto publicado como pedido "pendiente de pago", sin consulta ni
 * calculadora. Precio, carretes y costo los resuelve el servidor (ver
 * catalog-order.ts); sigue el mismo flujo que una venta cargada a mano.
 */
export async function createCatalogOrderAction(
  input: unknown,
): Promise<ActionResult> {
  if (!(await can("pedidos", "crear"))) return NOT_STAFF;
  const invalid = (message: string, fields?: Record<string, string>) => ({
    ok: false as const,
    error: { code: "VALIDATION", message, ...(fields ? { fields } : {}) },
  });
  const order = catalogOrderSchema.safeParse(input);
  if (!order.success) {
    const fields = fieldErrors(order.error);
    return invalid(
      Object.values(fields)[0] ?? "Revisá los datos del pedido.",
      fields,
    );
  }
  try {
    const [user, products, filaments] = await Promise.all([
      getCurrentUser(),
      listProductsForSale(),
      listFilamentsView(),
    ]);
    const built = buildManualSaleInput(
      catalogOrderToSale(order.data, dayKeyAr()),
      { products: new Map(products.map((p) => [p.id, p])), filaments },
    );
    if (!built.ok) return invalid(catalogOrderMessage(built.message));
    const parsed = manualSaleSchema.safeParse({
      ...built.candidate,
      detail: catalogOrderDetail(
        String(built.candidate.detail ?? ""),
        order.data.note,
      ),
    });
    if (!parsed.success) {
      return invalid("Revisá los datos del pedido.", fieldErrors(parsed.error));
    }
    const sale = await registerManualSale({
      input: parsed.data,
      actorId: user?.id ?? null,
    });
    return { ok: true, orderNumber: sale.id };
  } catch (error) {
    return { ok: false, error: toActionError(error) };
  }
}

/** Admin: cambia el estado de un pedido (valida máquina de estados). */
export async function transitionOrderAction(
  orderId: string,
  toStatus: OrderStatus,
  note?: string,
): Promise<
  { ok: true } | { ok: false; error: { code: string; message: string } }
> {
  if (!(await can("pedidos", "editar"))) return NOT_STAFF;
  // Cancelar / reembolsar toca plata: SOLO admin (Cap. 8 B4, 11 y 12 del
  // Libro: "operador no cancela/reembolsa"). Guard en servidor, no en la UI.
  if (
    (toStatus === "cancelled" || toStatus === "refunded") &&
    !(await isAdmin())
  ) {
    return {
      ok: false,
      error: {
        code: "UNAUTHORIZED",
        message: "Cancelar o reembolsar pedidos es solo para administradores.",
      },
    };
  }
  const user = await getCurrentUser();
  try {
    // Estado + efectos (email, notificación, puntos, auditoría) compartidos con
    // la API de la app: ver status-flow.ts.
    await changeOrderStatus({
      orderId,
      toStatus,
      note,
      actorId: user?.id ?? null,
    });
    revalidatePath(`/admin/pedidos/${orderId}`);
    revalidatePath("/admin/pedidos");
    return { ok: true };
  } catch (error) {
    return { ok: false, error: toActionError(error) };
  }
}

/** Admin: guarda tracking / nota interna. */
export async function updateOrderMetaAction(
  orderId: string,
  fields: { trackingCode?: string | null; internalNote?: string | null },
): Promise<
  { ok: true } | { ok: false; error: { code: string; message: string } }
> {
  if (!(await can("pedidos", "editar"))) return NOT_STAFF;
  try {
    await setOrderMeta(orderId, fields);
    revalidatePath(`/admin/pedidos/${orderId}`);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: toActionError(error) };
  }
}

/**
 * Admin: elimina un pedido de forma permanente (hard delete, cualquier estado).
 * Destructivo y toca plata/puntos, así que SOLO admin (igual criterio que
 * cancelar/reembolsar, Cap. 11). El service valida que el pedido exista y el
 * repository revierte puntos/cupón de forma transaccional antes de borrar.
 */
export async function deleteOrderAction(
  orderId: string,
): Promise<
  { ok: true } | { ok: false; error: { code: string; message: string } }
> {
  if (!(await isAdmin())) {
    return {
      ok: false,
      error: {
        code: "UNAUTHORIZED",
        message: "Eliminar pedidos es solo para administradores.",
      },
    };
  }
  const user = await getCurrentUser();
  try {
    await removeOnlineOrder({ orderId, actorId: user?.id ?? null });
    return { ok: true };
  } catch (error) {
    return { ok: false, error: toActionError(error) };
  }
}

const deleteOrdersSchema = z.object({
  ids: z.array(z.string().uuid()).min(1).max(200),
});

/**
 * La tabla del panel mezcla pedidos online y ventas manuales, así que el
 * borrado múltiple recibe las DOS listas y devuelve un solo total. Cada tipo se
 * borra por su camino (el online repone filamento; la manual revierte su propia
 * deducción), pero para Ale es una sola acción con una sola confirmación.
 */
const deleteSalesSchema = z.object({
  online: z.array(z.string().uuid()).max(200),
  manual: z.array(z.string().uuid()).max(200),
});

export async function deleteSalesAction(input: {
  online: string[];
  manual: string[];
}): Promise<
  | { ok: true; deleted: number }
  | { ok: false; error: { code: string; message: string } }
> {
  if (!(await isAdmin())) {
    return {
      ok: false,
      error: {
        code: "UNAUTHORIZED",
        message: "Eliminar ventas es solo para administradores.",
      },
    };
  }
  const parsed = deleteSalesSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: { code: "VALIDATION", message: "Selección de ventas inválida." },
    };
  }
  const { online, manual } = parsed.data;
  if (online.length + manual.length === 0) {
    return {
      ok: false,
      error: { code: "VALIDATION", message: "No elegiste ninguna venta." },
    };
  }

  const user = await getCurrentUser();
  try {
    let deleted = 0;
    if (online.length > 0) deleted += await deleteOrdersAdmin(online);
    for (const id of manual) {
      // Una venta manual que falla no puede tumbar el resto del lote: se
      // registra y se sigue. Al final se informa cuántas se borraron de verdad.
      try {
        await deleteManualSale(id);
        deleted += 1;
      } catch (e) {
        console.error("[ventas] no se pudo borrar la venta manual", id, e);
      }
    }
    await recordAudit({
      actorId: user?.id ?? null,
      action: "sales.bulk_deleted",
      entityType: "order",
      metadata: { count: deleted, online, manual },
    });
    revalidatePath("/admin/pedidos");
    revalidatePath("/admin/ganancias");
    revalidatePath("/admin/reportes");
    return { ok: true, deleted };
  } catch (error) {
    return { ok: false, error: toActionError(error) };
  }
}

/**
 * Admin: elimina VARIOS pedidos de una (limpieza de pedidos mal creados /
 * duplicados / de prueba). Mismo criterio que el borrado individual: destructivo
 * y toca plata/puntos, así que SOLO admin. Valida los ids con Zod en el servidor.
 */
export async function deleteOrdersAction(
  ids: string[],
): Promise<
  | { ok: true; deleted: number }
  | { ok: false; error: { code: string; message: string } }
> {
  if (!(await isAdmin())) {
    return {
      ok: false,
      error: {
        code: "UNAUTHORIZED",
        message: "Eliminar pedidos es solo para administradores.",
      },
    };
  }
  const parsed = deleteOrdersSchema.safeParse({ ids });
  if (!parsed.success) {
    return {
      ok: false,
      error: { code: "VALIDATION", message: "Selección de pedidos inválida." },
    };
  }
  const user = await getCurrentUser();
  try {
    const deleted = await deleteOrdersAdmin(parsed.data.ids);
    await recordAudit({
      actorId: user?.id ?? null,
      action: "order.bulk_deleted",
      entityType: "order",
      metadata: { count: deleted, ids: parsed.data.ids },
    });
    revalidatePath("/admin/pedidos");
    revalidatePath("/admin/ganancias");
    revalidatePath("/admin/reportes");
    return { ok: true, deleted };
  } catch (error) {
    return { ok: false, error: toActionError(error) };
  }
}

/**
 * Admin: elimina una venta manual (cargada mal / duplicada / de prueba).
 * Destructivo y afecta facturación/ganancias/reportes, así que SOLO admin.
 */
export async function deleteManualSaleAction(
  saleId: string,
): Promise<
  { ok: true } | { ok: false; error: { code: string; message: string } }
> {
  if (!(await isAdmin())) {
    return {
      ok: false,
      error: {
        code: "UNAUTHORIZED",
        message: "Eliminar ventas es solo para administradores.",
      },
    };
  }
  const user = await getCurrentUser();
  try {
    await removeManualSale({ saleId, actorId: user?.id ?? null });
    return { ok: true };
  } catch (error) {
    return { ok: false, error: toActionError(error) };
  }
}

/**
 * Staff: edita los números + metadatos de una venta manual ya cargada (fix
 * insumos retroactivo: el insumo/vaso baja la ganancia). Recalcula la ganancia
 * en el servidor y NO toca stock ni estado. Valida rol + payload.
 */
export async function updateManualSaleAction(
  saleId: string,
  input: unknown,
): Promise<
  | { ok: true }
  | {
      ok: false;
      error: { code: string; message: string; fields?: Record<string, string> };
    }
> {
  if (!(await can("pedidos", "editar"))) return NOT_STAFF;
  const idOk = z.string().uuid().safeParse(saleId);
  if (!idOk.success) {
    return {
      ok: false,
      error: { code: "VALIDATION", message: "Venta inválida." },
    };
  }
  const parsed = manualSaleEditSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: {
        code: "VALIDATION",
        message: "Revisá los datos de la venta.",
        fields: fieldErrors(parsed.error),
      },
    };
  }
  const user = await getCurrentUser();
  try {
    await editManualSale({
      saleId: idOk.data,
      input: parsed.data,
      actorId: user?.id ?? null,
    });
    return { ok: true };
  } catch (error) {
    return { ok: false, error: toActionError(error) };
  }
}

/**
 * Staff: cambia el estado de una venta manual (mismos 8 estados que un pedido).
 * Solo reetiqueta el registro; el impacto en facturación/ganancias lo resuelven
 * reportes/ganancias por estado. Valida rol + payload en el servidor.
 */
export async function updateManualSaleStatusAction(
  saleId: string,
  status: unknown,
  reason?: unknown,
): Promise<
  { ok: true } | { ok: false; error: { code: string; message: string } }
> {
  if (!(await can("pedidos", "editar"))) return NOT_STAFF;
  const idOk = z.string().uuid().safeParse(saleId);
  const statusOk = orderStatusSchema.safeParse(status);
  if (!idOk.success || !statusOk.success) {
    return {
      ok: false,
      error: { code: "VALIDATION", message: "Venta o estado inválido." },
    };
  }
  // Motivo opcional (solo se usa al cancelar/reembolsar); acotado y saneado.
  const reasonStr =
    typeof reason === "string" && reason.trim()
      ? reason.trim().slice(0, 300)
      : null;
  const user = await getCurrentUser();
  try {
    await updateManualSaleStatus(idOk.data, statusOk.data, reasonStr);
    revalidatePath("/admin/pedidos");
    revalidatePath("/admin/ganancias");
    revalidatePath("/admin/reportes");
    await recordAudit({
      actorId: user?.id ?? null,
      action: "manual_sale.status_changed",
      entityType: "manual_sale",
      entityId: saleId,
      metadata: { status: statusOk.data },
    });
    return { ok: true };
  } catch (error) {
    return { ok: false, error: toActionError(error) };
  }
}

export async function sendOrderMessageAction(
  orderId: string,
  input: unknown,
): Promise<CoreActionResult> {
  const user = await getCurrentUser();
  if (!user)
    return {
      ok: false,
      error: { code: "UNAUTHORIZED", message: "Iniciá sesión." },
    };
  const parsed = orderMessageSchema.safeParse(input);
  if (!parsed.success)
    return {
      ok: false,
      error: { code: "VALIDATION", message: "Escribí un mensaje." },
    };
  const staff = await isStaff();
  try {
    const ownerId = await getOrderCustomerId(orderId);
    if (!ownerId || (!staff && ownerId !== user.id)) {
      return {
        ok: false,
        error: { code: "NOT_FOUND", message: "No encontrado." },
      };
    }
    await sendOrderMessage({
      orderId,
      fromStaff: staff,
      authorId: user.id,
      body: parsed.data.body,
    });
    // Si escribió el CLIENTE, avisamos al panel (best-effort).
    if (!staff) {
      await notifyAdmins({
        kind: "message",
        title: "Mensaje de un cliente",
        body: parsed.data.body.slice(0, 90),
        link: `/admin/pedidos/${orderId}`,
      }).catch(() => undefined);
    }
    revalidatePath(`/cuenta/pedidos`);
    revalidatePath(`/admin/pedidos/${orderId}`);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: toActionError(error) };
  }
}

// ---------------------------------------------------------------------------
// Importación masiva de ventas manuales desde Excel/CSV (/admin/pedidos/importar)
// ---------------------------------------------------------------------------

export type ImportSalesResult = {
  imported: number;
  failed: Array<{ row: number; message: string }>;
};

/**
 * Importa ventas manuales por lote. El cliente manda las FILAS CRUDAS de la
 * planilla + el mapeo de columnas; acá se re-normaliza y re-valida TODO en el
 * servidor (no se confía en el preview del cliente, Cap. 11/14). Las filas
 * inválidas no bloquean a las válidas: se importa lo que está bien y se
 * devuelve el detalle de lo que falló, fila por fila.
 *
 * Costo (regla "nunca 0 silencioso"): por fila, si hay gramos+material se
 * calcula con la calculadora (como el form); si no, se usa el costo unitario
 * de la planilla; sin ninguno de los dos, la fila falla.
 */
export async function importManualSalesAction(input: {
  rows: unknown[][];
  mapping: Record<ImportFieldKey, number>;
  /** Número de fila de la planilla de la primera fila de datos (para mensajes). */
  firstRowNumber?: number;
}): Promise<CoreActionResult<ImportSalesResult>> {
  if (!(await can("pedidos", "crear"))) return NOT_STAFF;
  const user = await getCurrentUser();

  if (!Array.isArray(input?.rows) || input.rows.length === 0) {
    return {
      ok: false,
      error: { code: "VALIDATION", message: "La planilla no tiene filas." },
    };
  }
  if (input.rows.length > IMPORT_MAX_ROWS) {
    return {
      ok: false,
      error: {
        code: "VALIDATION",
        message: `Máximo ${IMPORT_MAX_ROWS} filas por importación (mandá la planilla en partes).`,
      },
    };
  }

  const firstRow = input.firstRowNumber ?? 2; // fila 1 = encabezados
  let imported = 0;
  const failed: Array<{ row: number; message: string }> = [];

  for (let i = 0; i < input.rows.length; i++) {
    const rowNumber = firstRow + i;
    const parsed = parseImportRow(input.rows[i] ?? [], input.mapping);
    if (!parsed.ok) {
      failed.push({ row: rowNumber, message: parsed.errors.join(" ") });
      continue;
    }
    const row = parsed.data;
    try {
      // Costo unitario: calculado (gramos+material) o explícito de la planilla.
      let unitAmort = 0;
      if ((row.grams ?? 0) > 0 && row.material) {
        unitAmort = await getAmortization({
          filamentId: null,
          material: row.material,
          grams: row.grams ?? 0,
          hours: (row.printMinutes ?? 0) / 60,
        });
      }
      if (!(unitAmort > 0)) unitAmort = row.unitCost ?? 0;
      if (!(unitAmort > 0)) {
        failed.push({
          row: rowNumber,
          message:
            "No se pudo resolver el costo (¿el material existe en la calculadora?).",
        });
        continue;
      }
      const costs = computeManualSaleCosts({
        unitAmortization: unitAmort,
        total: row.total,
        quantity: row.quantity,
      });
      await createManualSale(
        {
          saleDate: row.saleDate,
          customerName: row.customerName,
          detail: row.detail,
          quantity: row.quantity,
          total: row.total,
          material: row.material,
          grams: row.grams,
          printMinutes: row.printMinutes,
          amortization: costs.amortization,
          profit: costs.profit,
          paymentMethod: row.paymentMethod,
          status: row.status,
        },
        user?.id ?? null,
      );
      imported++;
    } catch (error) {
      failed.push({
        row: rowNumber,
        message:
          error instanceof Error
            ? error.message
            : "No se pudo guardar la fila.",
      });
    }
  }

  if (imported > 0) {
    revalidatePath("/admin/pedidos");
    revalidatePath("/admin/ganancias");
    revalidatePath("/admin/reportes");
    await recordAudit({
      actorId: user?.id ?? null,
      action: "manual_sale.imported",
      entityType: "manual_sale",
      entityId: null,
      metadata: { imported, failedCount: failed.length },
    });
  }

  return { ok: true, data: { imported, failed } };
}
