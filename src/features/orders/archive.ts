import type { OrderStatus } from "./types";

/**
 * Archivo de pedidos sin pagar (pedido de Ale, 2026-12-21: "los que están más
 * de 30 días sin confirmar el pago, sacalos de la vista general, no los
 * elimines, dejalos archivados").
 *
 * No se guarda nada: se deduce del estado y la fecha. Así ninguna venta se
 * toca, y si el cliente paga después, al confirmarla vuelve sola a la lista.
 * Cuenta desde que se CARGÓ (`createdAt`), no desde la fecha de la venta: una
 * venta vieja cargada hoy no desaparece apenas se guarda.
 */
export const ARCHIVE_AFTER_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

export function isArchivedSale(
  sale: { status: OrderStatus; createdAt: Date | string },
  now: number = Date.now(),
): boolean {
  return (
    sale.status === "pending_payment" &&
    now - new Date(sale.createdAt).getTime() > ARCHIVE_AFTER_DAYS * DAY_MS
  );
}
