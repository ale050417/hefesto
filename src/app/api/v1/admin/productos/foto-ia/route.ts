import { NextResponse } from "next/server";
import { apiOk, requireApiPerm, withApi } from "@/core/api/respond";
import {
  engines,
  generateAiImageResponse,
} from "@/features/products/ai-image/handler";

/**
 * Foto de producto con IA desde la app (2026-12-13, pedido de Ale: la app y
 * la web de la mano). Mismo generador que el botón "Generar con IA" de la web.
 *  - GET  → motores disponibles.
 *  - POST → multipart igual que la web (image, name, category, colors JSON,
 *           description, scene, pieceType, engine). Devuelve la imagen como
 *           data URL; la app la sube después como foto del producto.
 * Permiso productos/crear.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export const GET = withApi(
  "admin/productos/foto-ia",
  async (request: Request) => {
    const auth = await requireApiPerm(request, "productos", "crear");
    if ("response" in auth) return auth.response;
    const available = engines();
    return apiOk({
      engines: available,
      defaultEngine: available[0]?.id ?? null,
    });
  },
);

export const POST = withApi(
  "admin/productos/foto-ia",
  async (request: Request) => {
    const auth = await requireApiPerm(request, "productos", "crear");
    if ("response" in auth) return auth.response;
    const res = await generateAiImageResponse(request, auth.user);
    if (res.ok) return res;
    // La app lee los errores con la forma de /api/v1 ({ error: { … } }).
    const j = (await res.json().catch(() => ({}))) as {
      code?: string;
      message?: string;
      prompt?: string;
    };
    return NextResponse.json(
      {
        error: {
          code: j.code ?? "internal",
          message: j.message ?? "No pudimos generar la foto.",
          ...(j.prompt ? { details: { prompt: j.prompt } } : {}),
        },
      },
      { status: res.status },
    );
  },
);
