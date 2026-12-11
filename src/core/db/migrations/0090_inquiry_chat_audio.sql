-- 0090: audios en el chat de la consulta (sugerencia de Agustín, 2026-12-10:
-- "así envío un audio en vez de escribir un testamento").
--
-- Un mensaje puede llevar texto, una foto, un audio o una mezcla. El audio se
-- guarda en el mismo bucket que las fotos (consultas/<id>/chat/).

ALTER TABLE "inquiry_messages" ADD COLUMN IF NOT EXISTS "audio" text;
--> statement-breakpoint
ALTER TABLE "inquiry_messages" DROP CONSTRAINT IF EXISTS "inquiry_messages_not_empty";
--> statement-breakpoint
ALTER TABLE "inquiry_messages" ADD CONSTRAINT "inquiry_messages_not_empty"
  CHECK ("body" <> '' OR "image" IS NOT NULL OR "audio" IS NOT NULL);
