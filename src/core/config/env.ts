import { z } from "zod";

/**
 * Validación de variables de entorno (Libro Maestro, Cap. 14).
 *
 * Importar SOLO desde el servidor. Si falta o está mal una variable,
 * la app falla al arrancar con un mensaje claro, en vez de romperse
 * silenciosamente más tarde.
 *
 * SKIP_ENV_VALIDATION=1 desactiva la validación (se usa en el build de CI,
 * donde no hay secretos). En runtime la validación SIEMPRE corre.
 */
const envSchema = z.object({
  // --- Públicas (Next las expone al navegador por el prefijo NEXT_PUBLIC) ---
  // URL pública del sitio (back_urls de MercadoPago, sitemap, emails).
  NEXT_PUBLIC_SITE_URL: z.url().default("http://localhost:3000"),
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  // Publishable key de Supabase (sistema nuevo de claves; antes "anon").
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
  // Teléfono de WhatsApp (FAB de contacto / links wa.me). Opcional: sin él, el
  // botón de WhatsApp simplemente no se muestra (ver lib/site.ts).
  NEXT_PUBLIC_WHATSAPP_PHONE: z.string().optional(),

  // --- Secretas (solo servidor, NUNCA al navegador) ---
  // Secret key de Supabase (sistema nuevo; antes "service_role").
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
  // Connection string de Postgres (Supabase) para Drizzle.
  DATABASE_URL: z
    .string()
    .regex(
      /^postgres(ql)?:\/\//,
      "Debe empezar con postgres:// o postgresql://",
    ),
  // Access token de MercadoPago (servidor). Opcional: si no está, el pago con
  // MP falla con un mensaje claro, pero la app arranca igual.
  MERCADOPAGO_ACCESS_TOKEN: z.string().optional(),
  // Secret para verificar la firma del webhook de MercadoPago.
  MERCADOPAGO_WEBHOOK_SECRET: z.string().optional(),
  // Resend (emails transaccionales). Opcionales: sin API key, el email se omite.
  RESEND_API_KEY: z.string().optional(),
  RESEND_FROM: z.string().optional(),
  // Observabilidad (Cap. 17). Opcionales: sin DSN, captureException solo loguea.
  // El SDK de Sentry se cablea en el deploy (no agregamos la dependencia acá).
  SENTRY_DSN: z.string().optional(),
  NEXT_PUBLIC_SENTRY_DSN: z.string().optional(),
  // Analytics (ej. Vercel Analytics / Plausible). Opcional.
  NEXT_PUBLIC_ANALYTICS_ID: z.string().optional(),
  // Chatbot IA del panel admin (features/assistant). Opcionales: sin ninguna
  // key el asistente muestra cómo configurarse y no llama a ninguna API.
  // Proveedores soportados: Anthropic (pago) o Google Gemini (capa gratuita).
  // Si están las dos keys, se prefiere Anthropic.
  ANTHROPIC_API_KEY: z.string().optional(),
  ANTHROPIC_MODEL: z.string().optional(),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().optional(),
  // Asistente IA con saldo del equipo (features/ia, 2026-12-05). Key de un
  // workspace APARTE en la consola de Anthropic, con su propio tope mensual:
  // así lo que gasta el operador no se mezcla con el resto. Sin ella, la
  // pantalla avisa que falta configurar.
  ANTHROPIC_OPERATOR_API_KEY: z.string().optional(),
  // Foto de producto con IA (features/products/ai-image, 2026-10-21): FLUX.2
  // klein en Cloudflare Workers AI, capa gratuita (10.000 neurons/día, sin
  // tarjeta). Sin estas dos, el botón "Generar con IA" avisa cómo configurarlo.
  CLOUDFLARE_ACCOUNT_ID: z.string().optional(),
  CLOUDFLARE_AI_TOKEN: z.string().optional(),
  CLOUDFLARE_AI_IMAGE_MODEL: z.string().optional(),
  // Segundo motor, opcional (2026-11-17): el modelo de imagen de Gemini con
  // la misma GEMINI_API_KEY. Google lo cobra por imagen (el plan gratis no lo
  // incluye). Esto solo pisa el modelo por defecto de ai-image/gemini.ts.
  GEMINI_IMAGE_MODEL: z.string().optional(),
  // Cron de Vercel (banners con IA cada ~10 días, 2026-10-21): Vercel manda
  // `Authorization: Bearer <CRON_SECRET>` y la ruta lo verifica. Sin esto la
  // ruta del cron rechaza todo (solo queda el botón manual del panel).
  CRON_SECRET: z.string().optional(),
});

type Env = z.infer<typeof envSchema>;

const skip =
  process.env.SKIP_ENV_VALIDATION === "1" ||
  process.env.SKIP_ENV_VALIDATION === "true";

function loadEnv(): Env {
  if (skip) {
    return process.env as unknown as Env;
  }
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const detalle = parsed.error.issues
      .map((i) => `  - ${i.path.join(".")}: ${i.message}`)
      .join("\n");
    throw new Error(
      `Variables de entorno inválidas. Revisá tu .env.local:\n${detalle}`,
    );
  }
  // NEXT_PUBLIC_SITE_URL tiene default localhost para no romper dev, pero en
  // producción olvidarla rompe silenciosamente las back_urls de MercadoPago,
  // el sitemap y los links de los emails. Avisamos fuerte (checklist Fase 11).
  if (
    process.env.NODE_ENV === "production" &&
    !process.env.NEXT_PUBLIC_SITE_URL
  ) {
    console.error(
      "[env] NEXT_PUBLIC_SITE_URL no está configurada: MercadoPago, sitemap y " +
        "emails van a apuntar a localhost. Configurala en Vercel.",
    );
  }
  return parsed.data;
}

export const env = loadEnv();
