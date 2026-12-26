"use client";

import { EstimatorModalButton } from "@/features/calculator/components/estimator-modal-button";
import type { EstimatorContext } from "@/features/calculator/service";
import { formatQuoteMoney } from "@/features/quotes/build-quote";
import type { InquiryExtraItem } from "@/core/db/schema/inquiries";
import { optionHasCost, type InquiryProduct } from "../product-prefill";
import { ProductPicker } from "./product-picker";

/** Un producto más de la cotización, mientras se carga. */
export type ExtraRow = {
  key: string;
  title: string;
  quantity: string;
  price: string;
  calc: {
    filamentId: string | null;
    material: string | null;
    grams: number;
    printMinutes: number;
  } | null;
  unitCost: number | null;
  bulkPrice: string;
  bulkFrom: string;
  dimensions: string;
  deliveryTime: string;
};

let seq = 0;
export const newExtraRow = (): ExtraRow => ({
  key: `x${++seq}`,
  title: "",
  quantity: "1",
  price: "",
  calc: null,
  unitCost: null,
  bulkPrice: "",
  bulkFrom: "",
  dimensions: "",
  deliveryTime: "",
});

/** Lo guardado → filas editables. */
export function extraRowsFrom(items: InquiryExtraItem[]): ExtraRow[] {
  return items.map((it) => ({
    key: `x${++seq}`,
    title: it.title,
    quantity: String(it.quantity),
    price: String(it.unitPrice),
    calc:
      it.grams > 0 || it.printMinutes > 0
        ? {
            filamentId: it.filamentId,
            material: it.material,
            grams: it.grams,
            printMinutes: it.printMinutes,
          }
        : null,
    unitCost: it.unitCost,
    bulkPrice: it.bulkPrice != null ? String(it.bulkPrice) : "",
    bulkFrom: it.bulkFrom != null ? String(it.bulkFrom) : "",
    dimensions: it.dimensions ?? "",
    deliveryTime: it.deliveryTime ?? "",
  }));
}

const num = (s: string) => {
  const n = Number(s.replace(",", "."));
  return s.trim() !== "" && Number.isFinite(n) && n > 0 ? n : null;
};

/** Filas → lo que espera `inquiryExtraItemSchema`. */
export function extraRowsPayload(rows: ExtraRow[]) {
  return rows.map((r) => ({
    title: r.title,
    quantity: r.quantity,
    unitPrice: r.price,
    unitCost: r.calc ? null : r.unitCost,
    filamentId: r.calc?.filamentId ?? null,
    material: r.calc?.material ?? null,
    grams: r.calc?.grams ?? null,
    printMinutes: r.calc?.printMinutes ?? null,
    bulkPrice: r.bulkPrice,
    bulkFrom: r.bulkFrom,
    dimensions: r.dimensions,
    deliveryTime: r.deliveryTime,
  }));
}

/** Para el mensaje en vivo: solo las filas con nombre y precio. */
export function extraRowsForMessage(rows: ExtraRow[]) {
  return rows
    .filter((r) => r.title.trim() && num(r.price) != null)
    .map((r) => ({
      title: r.title.trim(),
      quantity: Math.max(1, Math.round(num(r.quantity) ?? 1)),
      unitPrice: num(r.price)!,
      bulkPrice: num(r.bulkPrice),
      bulkFrom: num(r.bulkFrom),
      dimensions: r.dimensions,
      deliveryTime: r.deliveryTime,
    }));
}

/** Demora, medidas y precio por cantidad: cada producto tiene los suyos. */
type PieceData = Pick<
  ExtraRow,
  "bulkPrice" | "bulkFrom" | "dimensions" | "deliveryTime"
>;

export function PieceFields({
  id,
  value,
  onChange,
  errors = {},
}: {
  id: string;
  value: PieceData;
  onChange: (patch: Partial<PieceData>) => void;
  errors?: { bulkPrice?: string; bulkFrom?: string };
}) {
  return (
    <>
      <div className="grid-2">
        <div className="field">
          <label htmlFor={`${id}-delivery`}>Demora estimada</label>
          <input
            id={`${id}-delivery`}
            className="input"
            value={value.deliveryTime}
            maxLength={120}
            placeholder="Ej.: 3 a 5 días hábiles"
            onChange={(e) => onChange({ deliveryTime: e.target.value })}
          />
        </div>
        <div className="field">
          <label htmlFor={`${id}-dims`}>Medidas</label>
          <input
            id={`${id}-dims`}
            className="input"
            value={value.dimensions}
            maxLength={300}
            placeholder="Ej.: Alto: 9 cm, Ancho: 5 cm"
            onChange={(e) => onChange({ dimensions: e.target.value })}
          />
        </div>
      </div>
      <div className="grid-2">
        <div className={`field ${errors.bulkPrice ? "invalid" : ""}`}>
          <label htmlFor={`${id}-bulk`}>Precio por cantidad (opcional)</label>
          <input
            id={`${id}-bulk`}
            className="input"
            type="number"
            inputMode="decimal"
            min={0}
            value={value.bulkPrice}
            placeholder="$ c/u"
            onChange={(e) => onChange({ bulkPrice: e.target.value })}
          />
          {errors.bulkPrice ? (
            <p className="field-error">{errors.bulkPrice}</p>
          ) : null}
        </div>
        <div className={`field ${errors.bulkFrom ? "invalid" : ""}`}>
          <label htmlFor={`${id}-bulk-from`}>
            A partir de cuántas unidades
          </label>
          <input
            id={`${id}-bulk-from`}
            className="input"
            type="number"
            inputMode="numeric"
            min={2}
            value={value.bulkFrom}
            placeholder="Ej.: 10"
            onChange={(e) => onChange({ bulkFrom: e.target.value })}
          />
          {errors.bulkFrom ? (
            <p className="field-error">{errors.bulkFrom}</p>
          ) : null}
        </div>
      </div>
    </>
  );
}

/**
 * "Agregar otro producto" en la cotización (arreglo de Agustín, 2026-12-12:
 * "solo puedo cotizar un solo producto… me pasó con el chop y con los
 * pokemones"). Cada producto sale de la tienda o de la calculadora, igual que
 * el principal, y genera su propio pedido.
 */
export function ExtraItems({
  rows,
  onChange,
  products,
  estimator,
  errors,
}: {
  rows: ExtraRow[];
  onChange: (rows: ExtraRow[]) => void;
  products: InquiryProduct[];
  estimator: EstimatorContext;
  errors: Record<string, string>;
}) {
  const update = (i: number, patch: Partial<ExtraRow>) =>
    onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  return (
    <div className="flex flex-col gap-3">
      {rows.map((r, i) => {
        const rowError = Object.entries(errors).find(([k]) =>
          k.startsWith(`extraItems.${i}.`),
        )?.[1];
        const price = num(r.price);
        const qty = Math.max(1, Math.round(num(r.quantity) ?? 1));
        return (
          <div key={r.key} className="ui-card flex flex-col gap-3 p-3">
            <div className="flex items-center justify-between gap-2">
              <b className="text-fg text-sm">Producto {i + 2}</b>
              <button
                type="button"
                className="btn btn-ghost btn-sm text-danger"
                onClick={() => onChange(rows.filter((_, j) => j !== i))}
              >
                Quitar
              </button>
            </div>
            {products.length > 0 ? (
              <ProductPicker
                products={products}
                onPick={(p, o) =>
                  update(i, {
                    title: o.label ? `${p.name} (${o.label})` : p.name,
                    price: String(o.unitPrice),
                    calc: optionHasCost(p, o)
                      ? {
                          filamentId: null,
                          material: p.material,
                          grams: o.grams,
                          printMinutes: o.printMinutes,
                        }
                      : null,
                    unitCost: null,
                    // Lo cargado antes era de otra pieza: vale la ficha nueva.
                    bulkPrice: "",
                    bulkFrom: "",
                    dimensions: (p.dimensions ?? "").slice(0, 300),
                    deliveryTime: (p.deliveryTime ?? "").slice(0, 120),
                  })
                }
              />
            ) : null}
            <div className="grid-2">
              <div className="field">
                <label htmlFor={`x-title-${r.key}`}>Qué es</label>
                <input
                  id={`x-title-${r.key}`}
                  className="input"
                  value={r.title}
                  maxLength={160}
                  placeholder="Ej.: Pokémon de 8 cm"
                  onChange={(e) => update(i, { title: e.target.value })}
                />
              </div>
              <div className="field">
                <label htmlFor={`x-qty-${r.key}`}>Cantidad</label>
                <input
                  id={`x-qty-${r.key}`}
                  className="input"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  value={r.quantity}
                  onChange={(e) => update(i, { quantity: e.target.value })}
                />
              </div>
            </div>
            <div className="field">
              <label htmlFor={`x-price-${r.key}`}>Precio por unidad</label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  id={`x-price-${r.key}`}
                  className="input max-w-[12rem]"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  value={r.price}
                  placeholder="$ por unidad"
                  onChange={(e) => update(i, { price: e.target.value })}
                />
                <EstimatorModalButton
                  estimator={estimator}
                  label={r.calc ? "Volver a calcular" : "Calcular precio"}
                  initial={
                    r.calc
                      ? {
                          material: r.calc.material ?? undefined,
                          grams: r.calc.grams || undefined,
                          printMinutes: r.calc.printMinutes || undefined,
                        }
                      : undefined
                  }
                  onUse={(v) =>
                    update(i, {
                      ...(v.price != null ? { price: String(v.price) } : {}),
                      calc: {
                        filamentId: v.filamentId,
                        material: v.material || null,
                        grams: v.grams,
                        printMinutes: v.printMinutes,
                      },
                    })
                  }
                />
              </div>
              {price != null && qty > 1 ? (
                <p className="text-dim text-xs">
                  {formatQuoteMoney(price * qty)} por las {qty}
                </p>
              ) : null}
              {rowError ? (
                <p className="field-error">{rowError}</p>
              ) : !r.calc && r.unitCost == null ? (
                <p className="text-faint text-xs">
                  Elegilo de la tienda o calculá el precio: así queda el costo
                  del pedido.
                </p>
              ) : null}
            </div>
            <PieceFields
              id={r.key}
              value={r}
              onChange={(patch) => update(i, patch)}
            />
          </div>
        );
      })}
      <button
        type="button"
        className="btn btn-ghost self-start"
        onClick={() => onChange([...rows, newExtraRow()])}
      >
        + Agregar otro producto
      </button>
    </div>
  );
}
