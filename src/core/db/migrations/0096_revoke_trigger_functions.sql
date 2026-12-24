-- 0096: funciones de disparador cerradas a la API (aviso de seguridad de
-- Supabase, 2026-12-24: «anon_security_definer_function_executable»).
--
-- Las dos nacieron con el EXECUTE que Postgres le da a PUBLIC por omisión, así
-- que figuraban como invocables desde afuera por /rest/v1/rpc. Son funciones de
-- disparador: nadie las llama a mano, y Postgres no pide EXECUTE para
-- dispararlas, solo para crear el disparador. El alta de usuarios sigue igual.

REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
-- rls_auto_enable() la crea Supabase (activa RLS en cada tabla nueva), no una
-- migración nuestra: en una base sin ella, esto no hace nada.
DO $$
BEGIN
  IF to_regprocedure('public.rls_auto_enable()') IS NOT NULL THEN
    REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;
  END IF;
END
$$;
