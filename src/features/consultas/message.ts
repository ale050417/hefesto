import {
  buildQuoteText,
  dimensionLines,
  parseColorList,
  type QuoteDefaults,
  type QuotePrice,
} from "@/features/quotes/build-quote";

/**
 * Mensaje para el cliente a partir de la respuesta del operador (pedido de
 * Ale, 2026-11-17: "que le arme solo un mensaje profesional"). Usa el MISMO
 * formato de cotización que ya manda Antonella (features/quotes), así una
 * consulta y una cotización suelta se leen igual. Puro: se testea.
 */
export type InquiryMessageInput = {
  title: string;
  quantity: number;
  unitPrice: number;
  bulkPrice?: number | null;
  bulkFrom?: number | null;
  dimensions?: string | null;
  colors?: string | null;
  deliveryTime?: string | null;
  note?: string | null;
  /** Otros productos de la misma cotización. */
  extraItems?: Array<
    Pick<InquiryMessageInput, "title" | "quantity" | "unitPrice"> & ProductData
  >;
};

/** Lo que cada producto de la cotización tiene por su cuenta. */
type ProductData = Pick<
  InquiryMessageInput,
  "bulkPrice" | "bulkFrom" | "dimensions" | "deliveryTime"
>;

export function buildInquiryMessage(
  input: InquiryMessageInput,
  defaults: QuoteDefaults,
): string {
  const qty = Math.max(1, Math.round(input.quantity));
  const extras = input.extraItems ?? [];
  const prices: QuotePrice[] = [];
  if (extras.length > 0) {
    // Varios productos: cada precio, medida y demora lleva el nombre del suyo
    // (arreglo de Agustín, 2026-12-22), y al final el total de todo.
    const label = (t: string, q: number) => (q > 1 ? `${t} (x${q})` : t);
    const main = { ...input, quantity: qty };
    const all: Array<typeof main> = [
      main,
      ...extras.map((e) => ({
        ...e,
        quantity: Math.max(1, Math.round(e.quantity)),
      })),
    ];
    for (const it of all) {
      prices.push({
        label: label(it.title, it.quantity),
        amount: it.unitPrice,
        ...(it.quantity > 1 ? { suffix: "c/u" } : {}),
      });
      if (it.bulkPrice && it.bulkFrom) {
        prices.push({
          label: `${it.title} (A partir de ${it.bulkFrom} unidades)`,
          amount: it.bulkPrice,
          suffix: "c/u",
        });
      }
    }
    const each = (pick: (it: typeof main) => string | null | undefined) =>
      all.flatMap((it) => {
        const v = (pick(it) ?? "").trim();
        return v ? [`${it.title}: ${v}`] : [];
      });
    const extraText: string[] = [];
    const delivery = each((it) => it.deliveryTime);
    if (delivery.length > 0) {
      extraText.push(
        ["⏱ DEMORA ESTIMADA", ...delivery.map((d) => `* ${d}`)].join("\n"),
      );
    }
    const note = (input.note ?? "").trim();
    if (note) extraText.push(note);
    return buildQuoteText(
      {
        product: all.map((it) => label(it.title, it.quantity)).join(" + "),
        dimensions: each((it) => it.dimensions),
        prices,
        colors: parseColorList(input.colors),
        quantity: 1,
        total: all.reduce((s, it) => s + it.unitPrice * it.quantity, 0),
        depositPct: defaults.depositPct,
        depositText: defaults.depositText,
        notes: defaults.notes,
        extra: extraText.join("\n\n"),
      },
      defaults,
    );
  }
  if (qty > 1) {
    prices.push({
      label: "Precio (Por unidad)",
      amount: input.unitPrice,
      suffix: "c/u",
    });
  } else {
    prices.push({ label: "Precio", amount: input.unitPrice });
  }
  if (input.bulkPrice && input.bulkFrom) {
    prices.push({
      label: `Precio (A partir de ${input.bulkFrom} unidades)`,
      amount: input.bulkPrice,
      suffix: "c/u",
    });
  }

  const extra: string[] = [];
  const delivery = (input.deliveryTime ?? "").trim();
  if (delivery) extra.push(`⏱ DEMORA ESTIMADA: ${delivery}`);
  const note = (input.note ?? "").trim();
  if (note) extra.push(note);

  return buildQuoteText(
    {
      product: qty > 1 ? `${input.title} (x${qty})` : input.title,
      dimensions: dimensionLines(input.dimensions),
      prices,
      colors: parseColorList(input.colors),
      // El total (y la seña sobre él) es lo que el cliente tiene que pagar.
      quantity: qty,
      total: input.unitPrice * qty,
      depositPct: defaults.depositPct,
      depositText: defaults.depositText,
      notes: defaults.notes,
      extra: extra.join("\n\n"),
    },
    defaults,
  );
}
