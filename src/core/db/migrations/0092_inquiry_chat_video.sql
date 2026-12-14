-- 0092: videos cortos (hasta 30 s) en el chat de la consulta (sugerencia de
-- Agustín, 2026-12-12: "poder mandar los videos cortos que hago"). El video
-- se sube directo al bucket (no entra por Vercel, que corta a 4,5 MB) en
-- consultas/<id>/chat/.

ALTER TABLE "inquiry_messages" ADD COLUMN IF NOT EXISTS "video" text;
--> statement-breakpoint
ALTER TABLE "inquiry_messages" DROP CONSTRAINT IF EXISTS "inquiry_messages_not_empty";
--> statement-breakpoint
ALTER TABLE "inquiry_messages" ADD CONSTRAINT "inquiry_messages_not_empty"
  CHECK ("body" <> '' OR "image" IS NOT NULL OR "audio" IS NOT NULL OR "video" IS NOT NULL);
