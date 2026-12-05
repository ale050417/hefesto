-- 0088: asistente IA con saldo por persona (pedido de Ale, 2026-12-05).
--
-- El operador usa Claude desde el panel (elige modelo y esfuerzo, puede pedir
-- archivos) con un saldo en dólares que carga el dueño.
--
-- 1. ai_budgets: el saldo mensual de cada persona (se renueva el día que el
--    dueño recarga la API) y lo que el dueño le sume a mano ese mes.
-- 2. ai_chats / ai_messages: las conversaciones guardadas.
-- 3. ai_usage: el libro de gasto, una fila por respuesta. Va aparte para que
--    borrar una conversación no borre lo que costó.

CREATE TABLE IF NOT EXISTS "ai_budgets" (
  "profile_id" uuid PRIMARY KEY NOT NULL,
  "limit_usd" numeric(10, 2) DEFAULT '0' NOT NULL,
  "renewal_day" integer DEFAULT 1 NOT NULL,
  "topup_usd" numeric(10, 2) DEFAULT '0' NOT NULL,
  "topup_period" text,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "ai_budgets_renewal_day_valid" CHECK ("renewal_day" BETWEEN 1 AND 28)
);
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "ai_budgets" ADD CONSTRAINT "ai_budgets_profile_id_profiles_id_fk"
    FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "ai_chats" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "owner_id" uuid NOT NULL,
  "title" text DEFAULT 'Conversación nueva' NOT NULL,
  "model" text NOT NULL,
  "effort" text NOT NULL,
  "container_id" text,
  "container_expires_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "ai_chats" ADD CONSTRAINT "ai_chats_owner_id_profiles_id_fk"
    FOREIGN KEY ("owner_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ai_chats_owner_idx" ON "ai_chats" ("owner_id", "updated_at");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "ai_messages" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "chat_id" uuid NOT NULL,
  "role" text NOT NULL,
  "content" json NOT NULL,
  "body" text DEFAULT '' NOT NULL,
  "files" json DEFAULT '[]'::json NOT NULL,
  "model" text,
  "effort" text,
  "cost_usd" numeric(12, 6),
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "ai_messages_role_valid" CHECK ("role" IN ('user', 'assistant'))
);
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "ai_messages" ADD CONSTRAINT "ai_messages_chat_id_ai_chats_id_fk"
    FOREIGN KEY ("chat_id") REFERENCES "public"."ai_chats"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ai_messages_chat_idx" ON "ai_messages" ("chat_id", "created_at");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "ai_usage" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "profile_id" uuid NOT NULL,
  "chat_id" uuid,
  "model" text NOT NULL,
  "effort" text NOT NULL,
  "input_tokens" integer DEFAULT 0 NOT NULL,
  "output_tokens" integer DEFAULT 0 NOT NULL,
  "cache_write_tokens" integer DEFAULT 0 NOT NULL,
  "cache_read_tokens" integer DEFAULT 0 NOT NULL,
  "web_searches" integer DEFAULT 0 NOT NULL,
  "cost_usd" numeric(12, 6) NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_profile_id_profiles_id_fk"
    FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_chat_id_ai_chats_id_fk"
    FOREIGN KEY ("chat_id") REFERENCES "public"."ai_chats"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ai_usage_profile_idx" ON "ai_usage" ("profile_id", "created_at");
--> statement-breakpoint
-- Tablas internas del panel: RLS activado y sin políticas (la API pública no
-- las ve; la app entra con un rol que saltea RLS).
ALTER TABLE "ai_budgets" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "ai_chats" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "ai_messages" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "ai_usage" ENABLE ROW LEVEL SECURITY;
