-- 0097: listas generales de precios de parches (arreglo de Agustín,
-- 2026-12-30: "establecer precios generales para cada cosa que lleve parches
-- y que se cambie en un solo lugar").
--
-- Cada lista ("Chop", "Porta latas"…) guarda lo que se suma por 1, 2, 3 o 4
-- parches. El producto que la usa guarda en products.patches:
--   { "mode": "choice", "listId": "<id>", "max": 2, "prices": { "1": n, "2": n } }
-- `prices` es la copia de la lista recortada a `max`: la tienda y el cobro
-- siguen leyendo `prices` como siempre. Al cambiar la lista, el servidor
-- reescribe esa copia en todos los productos que la usan.

CREATE TABLE IF NOT EXISTS "patch_price_lists" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "name" text NOT NULL,
  "prices" jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "patch_price_lists_name_unique" UNIQUE("name")
);
--> statement-breakpoint
ALTER TABLE "patch_price_lists" ENABLE ROW LEVEL SECURITY;
