-- 0093: chops con parches (sugerencia de Agustín, 2026-12-12; Ale lo aprobó
-- el 2026-12-14). NULL = el producto no maneja parches.
--   { "mode": "included" }                       el diseño ya trae sus parches
--   { "mode": "choice", "prices": { "1": n, … } } el cliente elige dónde (frente,
--                                                 izquierda, derecha, abajo) y
--                                                 se SUMA el precio de esa cantidad

ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "patches" jsonb;
