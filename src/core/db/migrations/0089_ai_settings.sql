-- 0089: total de API del dueño (pedido de Ale, 2026-12-05).
--
-- Ale tiene un tope mensual de API (hoy USD 100) y quiere ver en el panel ese
-- total contra lo que gastó el equipo en el asistente. Fila única (id = 1):
-- el total y el día del mes en que se renueva. Lo carga él; no sale de
-- Anthropic.

CREATE TABLE IF NOT EXISTS "ai_settings" (
  "id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
  "total_usd" numeric(10, 2) DEFAULT '100' NOT NULL,
  "renewal_day" integer DEFAULT 1 NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "ai_settings_single_row" CHECK ("id" = 1),
  CONSTRAINT "ai_settings_renewal_day_valid" CHECK ("renewal_day" BETWEEN 1 AND 28)
);
--> statement-breakpoint
ALTER TABLE "ai_settings" ENABLE ROW LEVEL SECURITY;
