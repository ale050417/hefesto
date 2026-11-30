-- 0087: RLS en las dos tablas que habían quedado sin (auditoría 2026-11-30).
--
-- Sin RLS, con la anon key (que viaja al navegador) se podían leer y editar
-- vía la API REST de Supabase. Sin políticas, como 0077/0081: la app entra con
-- el rol de la base, que saltea RLS, así que no cambia nada para el sitio.

ALTER TABLE "filament_catalog" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "manual_sale_items" ENABLE ROW LEVEL SECURITY;
