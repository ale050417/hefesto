-- 0094: cuándo se confirmó el pago de una venta manual (pedido de Ale,
-- 2026-12-21: recordarle al operador, por cada día que pasa desde el pago, que
-- el pedido sigue sin terminar). Los pedidos online ya lo tienen (paid_at).

ALTER TABLE "manual_sales" ADD COLUMN IF NOT EXISTS "confirmed_at" timestamp with time zone;
--> statement-breakpoint
-- Las que hoy están en taller: la fecha de la consulta o, si no vino de una,
-- la del cambio de estado en la auditoría; si tampoco, la de carga.
UPDATE "manual_sales" m SET "confirmed_at" = COALESCE(
    (SELECT i."confirmed_at" FROM "inquiries" i
      WHERE i."sale_id" = m."id" AND i."confirmed_at" IS NOT NULL LIMIT 1),
    (SELECT min(a."created_at") FROM "audit_log" a
      WHERE a."entity_type" = 'manual_sale' AND a."entity_id"::text = m."id"::text
        AND a."action" = 'manual_sale.status_changed'),
    m."created_at")
WHERE m."status" IN ('confirmed', 'in_production') AND m."confirmed_at" IS NULL;
