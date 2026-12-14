-- 0091: varios productos en una misma cotización (arreglo de Agustín,
-- 2026-12-12: "solo puedo cotizar un solo producto… me pasó con el chop y con
-- los pokemones"). El producto principal sigue en las columnas de siempre; los
-- demás van en `extra_items`, cada uno con su pedido (`saleId`).

ALTER TABLE "inquiries" ADD COLUMN IF NOT EXISTS "extra_items" jsonb DEFAULT '[]'::jsonb NOT NULL;
