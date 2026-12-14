import { apiError, requireApiPerm, withApi } from "@/core/api/respond";
import { renderReceiptPdf } from "@/features/orders/pdf/receipt-pdf";
import { RECEIPT_KIND_BY_SEGMENT } from "@/features/orders/receipt";
import {
  getManualSaleReceipt,
  getOrderReceipt,
  getReceiptBusiness,
} from "@/features/orders/services/receiptService";
import { isUuid } from "@/lib/ids";

/**
 * GET /api/v1/admin/comprobante/:tipo/:id — el comprobante en PDF para la app
 * (2026-12-13, pedido de Ale: la app y la web de la mano). Antes la app abría
 * la página web, que pedía iniciar sesión otra vez. Mismo PDF que "Descargar
 * PDF" de la web. Permiso pedidos/ver (como el staff en la web).
 */
export const dynamic = "force-dynamic";
export const maxDuration = 30;

type Ctx = { params: Promise<{ tipo: string; id: string }> };

export const GET = withApi(
  "admin/comprobante",
  async (request: Request, ctx: Ctx) => {
    const auth = await requireApiPerm(request, "pedidos", "ver");
    if ("response" in auth) return auth.response;
    const { tipo, id } = await ctx.params;
    const kind = RECEIPT_KIND_BY_SEGMENT[tipo];
    if (!kind || !isUuid(id)) {
      return apiError("not_found", "No encontramos el comprobante.");
    }
    const receipt =
      kind === "online"
        ? await getOrderReceipt(id)
        : await getManualSaleReceipt(id);
    if (!receipt)
      return apiError("not_found", "No encontramos el comprobante.");
    const pdf = await renderReceiptPdf(receipt, await getReceiptBusiness());
    return new Response(new Uint8Array(pdf), {
      headers: {
        "content-type": "application/pdf",
        "content-disposition": `attachment; filename="Comprobante ${receipt.code}.pdf"`,
        "cache-control": "private, no-store",
      },
    });
  },
);
