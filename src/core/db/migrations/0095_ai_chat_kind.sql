-- 0095: tipo de conversación del asistente IA (pedido de Ale, 2026-12-23:
-- sección «Diseño 3D» para que el operador arme piezas con Opus gastando del
-- saldo de la API). 'chat' = asistente de siempre; 'design3d' = diseño 3D.

ALTER TABLE "ai_chats" ADD COLUMN IF NOT EXISTS "kind" text DEFAULT 'chat' NOT NULL;
--> statement-breakpoint
ALTER TABLE "ai_chats" DROP CONSTRAINT IF EXISTS "ai_chats_kind_valid";
--> statement-breakpoint
ALTER TABLE "ai_chats" ADD CONSTRAINT "ai_chats_kind_valid" CHECK ("kind" IN ('chat', 'design3d'));
