"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { EstimatorModalButton } from "@/features/calculator/components/estimator-modal-button";
import type { EstimatorValue } from "@/features/calculator/components/price-estimator";
import type { EstimatorContext } from "@/features/calculator/service";
import type { ProductForSale } from "@/features/products/services/catalogService";
import { saleUnitPrice } from "@/features/products/pricing";
import {
  PATCH_PLACES,
  normalizePatchPlaces,
  patchCountsOffered,
  patchesExtra,
  patchesLabel,
} from "@/features/products/patches";
import { filamentTag } from "@/features/inventory/filament-label";
import { ColorSwatches } from "@/components/shared/color-swatches";
import { cn } from "@/lib/utils";
import { createManualSaleAction } from "../actions";
import { ORDER_STATUS_LABEL } from "../constants";
import type { OrderStatus } from "../types";
import { runAction } from "@/lib/run-action";
import { dayKeyAr } from "@/lib/date-ar";
import { useFormErrors } from "@/hooks/use-form-errors";

const PAYS = [
  { v: "cash", l: "Efectivo" },
  { v: "transfer", l: "Transferencia" },
  { v: "mercadopago", l: "MercadoPago" },
] as const;

// Los 8 estados de un pedido, en el orden de la máquina de estados (Cap. 11).
// Se derivan de ORDER_STATUS_LABEL para no desincronizar con la sección Pedidos.
const STATUS_ORDER = [
  "pending_payment",
  "confirmed",
  "in_production",
  "ready",
  "shipped",
  "delivered",
  "cancelled",
  "refunded",
] as const satisfies readonly OrderStatus[];

const STATUSES = STATUS_ORDER.map((v) => ({ v, l: ORDER_STATUS_LABEL[v] }));

// Hoy en Argentina (en UTC, después de las 21:00 salía la fecha de mañana).
const today = () => dayKeyAr();

export function ManualSaleForm({
  estimator,
  products = [],
  categories = [],
  colorHex = {},
  onDone,
  onCancel,
}: {
  partners?: Array<{ name: string; pct: number }>;
  estimator: EstimatorContext;
  products?: ProductForSale[];
  categories?: string[];
  /** Nombre del color → su hex REAL del catálogo de Filamentos. */
  colorHex?: Record<string, string>;
  onDone?: () => void;
  onCancel?: () => void;
}) {
  const router = useRouter();
  const [form, setForm] = useState({
    saleDate: today(),
    customerName: "",
    detail: "",
    category: "",
    quantity: "1",
    paymentMethod: "cash" as (typeof PAYS)[number]["v"],
    status: "pending_payment" as (typeof STATUSES)[number]["v"],
  });
  // Datos de la calculadora para que el servidor calcule la amortización.
  // `filamentId` identifica el filamento EXACTO (dos PLA pueden costar distinto).
  const [estData, setEstData] = useState<{
    filamentId: string | null;
    material: string;
    grams: number;
    printMinutes: number;
  } | null>(null);
  // Precio UNITARIO que dio la calculadora: el total = unitario × cantidad
  // (editable a mano igual).
  const [unitPrice, setUnitPrice] = useState<number | null>(null);
  const [extras, setExtras] = useState<
    Array<{ name: string; cost: string; qty: string }>
  >([]);
  // Insumo del producto/tamaño elegido (POR UNIDAD, ej. el vaso del chop):
  // viene del catálogo al elegir producto+tamaño y queda editable. Null = el
  // producto no lleva insumo (la fila no se muestra).
  const [prodExtraUnit, setProdExtraUnit] = useState<string | null>(null);
  const [prodSearch, setProdSearch] = useState("");
  const [prodCat, setProdCat] = useState("all");
  const [colorLines, setColorLines] = useState<
    Array<{ filamentId: string; grams: string }>
  >([{ filamentId: "", grams: "" }]);

  const qtyN = Math.max(1, Math.floor(Number(form.quantity) || 1));
  const extrasCost = extras.reduce(
    (a, e) => a + (Number(e.cost) || 0) * (Number(e.qty) || 0),
    0,
  );
  /** Lo que valen las piezas: precio unitario × cantidad, sin insumos. */
  const piezasTotal = Math.round((unitPrice ?? 0) * qtyN * 100) / 100;
  // El total COBRADO son las piezas MÁS los insumos cargados a mano. La
  // calculadora cotiza material + luz + desgaste + margen: no tiene campo de
  // insumos, así que si no se suman acá, las argollas del llavero las paga el
  // negocio (bug 2026-09). Siguen sumando también al costo, así que se
  // recupera lo pagado y la ganancia queda igual que antes.
  // El insumo que viene del CATÁLOGO (`prodExtraUnit`) NO se suma: el precio
  // de venta del producto ya lo incluye y se cobraría dos veces.
  const total = Math.round((piezasTotal + extrasCost) * 100) / 100;
  const setExtra = (i: number, k: "name" | "cost" | "qty", v: string) =>
    setExtras((es) => es.map((e, j) => (j === i ? { ...e, [k]: v } : e)));
  const addExtra = () =>
    setExtras((es) => [...es, { name: "", cost: "", qty: "1" }]);
  const removeExtra = (i: number) =>
    setExtras((es) => es.filter((_, j) => j !== i));
  const setColorLine = (i: number, k: "filamentId" | "grams", v: string) =>
    setColorLines((ls) => ls.map((l, j) => (j === i ? { ...l, [k]: v } : l)));
  const addColorLine = () =>
    setColorLines((ls) => [...ls, { filamentId: "", grams: "" }]);
  const removeColorLine = (i: number) =>
    setColorLines((ls) => (ls.length <= 1 ? ls : ls.filter((_, j) => j !== i)));
  const colorGramsTotal = colorLines.reduce(
    (a, l) => a + (Number(l.grams) || 0),
    0,
  );
  const calcGrams = estData?.grams ?? null;
  const gramsMismatch =
    calcGrams != null &&
    calcGrams > 0 &&
    colorGramsTotal > 0 &&
    Math.abs(colorGramsTotal - calcGrams) > 0.5;
  const prodCategories = [
    ...new Set(
      products.map((p) => p.categoryName).filter((c): c is string => !!c),
    ),
  ].sort((a, b) => a.localeCompare(b, "es"));
  const filteredProducts = products.filter((p) => {
    if (prodCat !== "all" && p.categoryName !== prodCat) return false;
    const q = prodSearch.trim().toLowerCase();
    return !q || p.name.toLowerCase().includes(q);
  });

  // Calculadora flotante (obligatoria): al "Usar precio" copia el total
  // (unitario × cantidad) y guarda gramos/horas/filamento para la amortización.
  function handleEstUse(v: EstimatorValue) {
    setEstData({
      filamentId: v.filamentId,
      material: v.material,
      grams: v.grams,
      printMinutes: v.printMinutes,
    });
    if (v.price != null) setUnitPrice(v.price);
    // La calculadora eligió un filamento: lo dejo como primera línea de color.
    if (v.filamentId) {
      setColorLines([{ filamentId: v.filamentId, grams: String(v.grams) }]);
    }
  }

  // Si cambia la cantidad y hay precio unitario de la calculadora, el total se
  // recalcula solo (sigue siendo editable a mano después).
  function handleQtyChange(value: string) {
    setForm((f) => ({ ...f, quantity: value }));
  }

  // "Cargar desde la tienda": autocompleta detalle, material, gramos, minutos
  // y precio desde un producto publicado. La amortización la calcula el
  // servidor con esos datos (igual que la calculadora, modo material).
  /** Nombre del color de un carrete (para pintarle su círculo). */
  function filamentColorName(id: string): string {
    return estimator.filaments.find((x) => x.id === id)?.color ?? "";
  }

  function matchFilamentId(material: string, color: string): string | null {
    const m = material.trim().toLowerCase();
    const c = color.trim().toLowerCase();
    return (
      estimator.filaments.find(
        (x) =>
          x.material.trim().toLowerCase() === m &&
          x.color.trim().toLowerCase() === c,
      )?.id ?? null
    );
  }

  // Producto elegido de la tienda + variante (tamaño/combinación) + color:
  // task #188 — el chihuahua tiene 2 tamaños y antes se tomaba uno solo.
  // Productos elegidos de la tienda. Con UNO es la carga de siempre (variante
  // + color, o el lote de combinaciones). Con VARIOS (2026-09-21, pedido de
  // Ale: "7 porta sahumerios y no cargarlos uno por uno") la venta va por
  // líneas: cada producto lista sus combinaciones con su cantidad y sale UNA
  // sola venta con todo adentro.
  const [pickedList, setPickedList] = useState<ProductForSale[]>([]);
  /** Marca o desmarca un lugar de parche; en la carga simple recalcula el
   * precio y el detalle con lo elegido. */
  function togglePatch(p: ProductForSale, place: string) {
    const prev = patchPlaces[p.id] ?? [];
    const next =
      normalizePatchPlaces(
        prev.includes(place)
          ? prev.filter((x) => x !== place)
          : [...prev, place],
      ) ?? prev;
    setPatchPlaces((m) => ({ ...m, [p.id]: next }));
    if (!usandoLote && picked?.id === p.id) {
      applySelection(p, saleVariant, saleColor, next);
    }
  }

  /** El producto de la carga SIMPLE (cuando hay uno solo). */
  const picked = pickedList[0] ?? null;
  const multi = pickedList.length > 1;
  const [saleVariant, setSaleVariant] = useState<string | null>(null);
  const [saleColor, setSaleColor] = useState<string | null>(null);
  // Parches a elección por producto (arreglo de Agustín, 2026-12-27: "no puedo
  // seleccionar la cantidad de parches que eligió el cliente, solo mantiene el
  // precio original"). Mismos lugares y misma cuenta que la tienda
  // (`patchesExtra`): lo elegido se SUMA al precio unitario.
  const [patchPlaces, setPatchPlaces] = useState<Record<string, string[]>>({});

  /** Cuánto suman y cómo se rotulan los parches elegidos de un producto. */
  function patchesOf(p: ProductForSale, places?: string[]) {
    const chosen = places ?? patchPlaces[p.id] ?? [];
    const extra =
      p.patches?.mode === "choice" ? (patchesExtra(p.patches, chosen) ?? 0) : 0;
    return {
      places: chosen,
      extra,
      label:
        p.patches?.mode === "choice" && chosen.length > 0
          ? patchesLabel(p.patches, chosen)
          : null,
    };
  }
  // Derivados del muestrario: la variante elegida y el precio "del resto" (el
  // que se cobra cuando el color no tiene precio propio). Un círculo solo
  // anuncia precio si es DISTINTO de ese; repetir el mismo número en 18
  // círculos es ruido (misma regla que la tienda).
  const pickedVariant =
    picked?.variants.find((v) => v.label === saleVariant) ?? null;
  const basePriceForPicked = picked
    ? saleUnitPrice({
        basePrice: picked.price,
        colorMode: picked.colorMode,
        productColorPrices: picked.colorPrices,
        variant: pickedVariant,
        color: null,
      })
    : 0;

  /**
   * Precio y gramos de UNA combinación (tamaño + color) del producto. Es la
   * cuenta que comparten la carga simple y la carga por lote: el precio sale
   * de `saleUnitPrice` (el MISMO helper que cobra la tienda, testeado) y los
   * gramos del tamaño/combo elegido.
   */
  function buildLine(
    p: ProductForSale,
    variantLabel: string | null,
    color: string | null,
    /** Parches recién elegidos (el estado todavía no se actualizó). */
    places?: string[],
  ): {
    unitPrice: number;
    lines: Array<{ filamentId: string; grams: string }>;
    weight: number;
    /** Insumo POR UNIDAD: el del tamaño si lo define (vaso 1L ≠ vaso 500cc),
     * si no el del producto. Suma al costo, no al total (ya está en el precio). */
    extrasCost: number;
  } {
    const variant = p.variants.find((v) => v.label === variantLabel) ?? null;
    const isMulti = p.colorMode === "multi";
    const unitPrice =
      Math.round(
        (saleUnitPrice({
          basePrice: p.price,
          colorMode: p.colorMode,
          productColorPrices: p.colorPrices,
          variant,
          color,
        }) +
          patchesOf(p, places).extra) *
          100,
      ) / 100;
    const extrasCost = variant?.extrasCost ?? p.extrasCost ?? 0;
    let lines: Array<{ filamentId: string; grams: string }> = [];
    let weight = 0;
    if (isMulti) {
      // Gramos por color: los del tamaño/combo elegido; si no tiene, los del
      // producto (en multi la columna colorPrices guarda GRAMOS por color).
      const vg = variant?.colorGrams ?? {};
      const source = Object.values(vg).some((g) => g > 0) ? vg : p.colorPrices;
      const entries = Object.entries(source).filter(([, g]) => g > 0);
      lines = entries.map(([c, g]) => ({
        filamentId: matchFilamentId(p.material ?? "", c) ?? "",
        grams: String(g),
      }));
      weight = entries.reduce((a, [, g]) => a + g, 0);
      if (lines.length === 0 && (p.weightGrams ?? 0) > 0) {
        weight = p.weightGrams ?? 0;
        lines = [{ filamentId: "", grams: String(weight) }];
      }
    } else {
      // Color único: el peso del tamaño elegido (o del producto) va TODO al
      // color vendido (antes se repartía entre todos los colores: mal).
      weight =
        variant?.weightGrams && variant.weightGrams > 0
          ? variant.weightGrams
          : (p.weightGrams ?? 0);
      lines = [
        {
          filamentId: color
            ? (matchFilamentId(p.material ?? "", color) ?? "")
            : "",
          grams: weight > 0 ? String(weight) : "",
        },
      ];
    }
    return { unitPrice, lines, weight, extrasCost };
  }

  /** Aplica el producto + variante + color: precio ESPEJO del cobro online
   * (saleUnitPrice, testeado), gramos del tamaño/combo elegido para el stock
   * y detalle con lo vendido. Todo sigue editable a mano después. */
  function applySelection(
    p: ProductForSale,
    variantLabel: string | null,
    color: string | null,
    places?: string[],
  ) {
    const isMulti = p.colorMode === "multi";
    const {
      unitPrice: unit,
      lines,
      weight,
      extrasCost: extra,
    } = buildLine(p, variantLabel, color, places);
    // Insumo del producto/tamaño elegido (por unidad): precargado y editable.
    // Null = el producto no lleva insumo (no se muestra la fila).
    setProdExtraUnit(extra > 0 ? String(extra) : null);
    setColorLines(lines.length > 0 ? lines : [{ filamentId: "", grams: "" }]);
    setEstData({
      filamentId: lines.find((l) => l.filamentId)?.filamentId || null,
      material: p.material ?? "",
      grams: weight,
      printMinutes: p.printMinutes ?? 0,
    });
    setUnitPrice(unit);
    setForm((f) => ({
      ...f,
      detail: [
        p.name,
        variantLabel,
        !isMulti && color && p.colors.length > 1 ? color : null,
        patchesOf(p, places).label,
      ]
        .filter(Boolean)
        .join(" · ")
        .slice(0, 300),
      category: p.categoryName ?? f.category,
    }));
  }

  // --- Venta por LOTE: varias combinaciones en la MISMA venta (2026-08-09) ---
  //
  // El caso de Ale: vendió 10 Dumplings, cada uno de una combinación distinta.
  // Antes había que cargar 10 ventas (buscar el producto, elegir color,
  // cantidad 1, guardar... por cada una). Acá se listan TODAS las
  // combinaciones del producto con un campo de cantidad al lado: se llenan las
  // que se vendieron y sale UNA sola venta con el desglose adentro.
  const [batch, setBatch] = useState(false);
  /** Cantidad vendida por combinación (clave = label|color). Vacío = 0. */
  const [lineQty, setLineQty] = useState<Record<string, string>>({});

  /** Una combinación vendible (tamaño + color) de un producto, con su precio. */
  type BatchOption = {
    key: string;
    productId: string;
    productName: string;
    /** Minutos de impresión de UNA unidad (para costear cada producto). */
    printMinutes: number;
    variantLabel: string | null;
    /** Lo que se guarda en la línea: tamaño + parches elegidos. */
    lineLabel: string | null;
    color: string | null;
    unitPrice: number;
    weight: number;
    extrasCost: number;
    colorLines: Array<{ filamentId: string; grams: number }>;
  };

  /** Todas las combinaciones vendibles de UN producto, con su precio. */
  function optionsFor(p: ProductForSale): BatchOption[] {
    const isMulti = p.colorMode === "multi";
    const variants =
      p.variants.length > 0 ? p.variants.map((v) => v.label) : [];
    // Multicolor: cada tamaño/combinación ya trae sus colores adentro.
    // Color único: cada tamaño se cruza con cada color (o solo los colores si
    // el producto no tiene tamaños).
    const combos: Array<{ variantLabel: string | null; color: string | null }> =
      isMulti
        ? variants.length > 0
          ? variants.map((label) => ({ variantLabel: label, color: null }))
          : [{ variantLabel: null, color: null }]
        : variants.length > 0
          ? p.colors.length > 0
            ? variants.flatMap((label) =>
                p.colors.map((c) => ({ variantLabel: label, color: c })),
              )
            : variants.map((label) => ({ variantLabel: label, color: null }))
          : p.colors.map((c) => ({ variantLabel: null, color: c }));

    return combos.map((combo) => {
      const built = buildLine(p, combo.variantLabel, combo.color);
      return {
        // La clave lleva el producto: dos productos pueden tener el mismo
        // color/tamaño y no deben pisarse la cantidad.
        key: `${p.id}|${combo.variantLabel ?? ""}|${combo.color ?? ""}`,
        productId: p.id,
        productName: p.name,
        printMinutes: p.printMinutes ?? 0,
        variantLabel: combo.variantLabel,
        lineLabel:
          [combo.variantLabel, patchesOf(p).label]
            .filter(Boolean)
            .join(" · ") || null,
        color: combo.color,
        unitPrice: built.unitPrice,
        weight: built.weight,
        // Insumo POR UNIDAD de esta combinación (el vaso de su tamaño).
        extrasCost: built.extrasCost,
        colorLines: built.lines
          .filter((l) => l.filamentId && Number(l.grams) > 0)
          .map((l) => ({ filamentId: l.filamentId, grams: Number(l.grams) })),
      };
    });
  }

  /** Las combinaciones de TODOS los productos elegidos. */
  const batchOptions = pickedList.flatMap(optionsFor);

  /** Con un solo producto, el lote se ofrece si hay más de una combinación.
   * Con varios productos la venta va SIEMPRE por líneas (no hay otra forma
   * de decir cuántas de cada uno). */
  const batchAvailable = !multi && batchOptions.length > 1;

  const batchLines = batchOptions
    .map((o) => ({ ...o, qty: Math.floor(Number(lineQty[o.key]) || 0) }))
    .filter((o) => o.qty > 0);
  const batchUnits = batchLines.reduce((a, l) => a + l.qty, 0);
  const batchTotal = batchLines.reduce(
    (a, l) => a + Math.round(l.unitPrice * l.qty * 100) / 100,
    0,
  );
  /** Gramos totales por carrete (dos combinaciones pueden compartir color). */
  const batchGrams = (() => {
    const map = new Map<string, number>();
    for (const l of batchLines) {
      for (const cl of l.colorLines) {
        map.set(
          cl.filamentId,
          (map.get(cl.filamentId) ?? 0) + cl.grams * l.qty,
        );
      }
    }
    return [...map.entries()].map(([filamentId, grams]) => ({
      filamentId,
      grams,
    }));
  })();
  const batchGramsTotal = batchGrams.reduce((a, g) => a + g.grams, 0);
  const usandoLote = multi || (batch && batchAvailable);
  /** Insumos del producto en el lote: el de CADA combinación × su cantidad
   * (vaso 1L ≠ vaso 500cc). */
  const batchInsumos = batchLines.reduce((a, l) => a + l.extrasCost * l.qty, 0);
  // Insumo total del producto: en lote, por combinación; en carga simple, el
  // unitario (editable) × cantidad. Se suma al COSTO que va al servidor: el
  // precio ya lo incluye, así que baja la ganancia, no cambia el total.
  const prodInsumosTotal = usandoLote
    ? batchInsumos
    : (Number(prodExtraUnit) || 0) * qtyN;
  const extrasTotal = extrasCost + prodInsumosTotal;
  /** Lo que se le cobra al cliente, en los DOS modos: las piezas (precio de la
   *  calculadora/producto, o la suma de las combinaciones) más los insumos
   *  cargados a mano. Es el número que se muestra y el que se manda. */
  const totalCobrado = usandoLote
    ? Math.round((batchTotal + extrasCost) * 100) / 100
    : total;

  const setQty = (key: string, v: string) =>
    setLineQty((q) => ({ ...q, [key]: v }));
  /** Atajos por producto: todas sus combinaciones a 1, o volver todo a 0. */
  const fillAll = (p: ProductForSale, value: string) =>
    setLineQty((q) => ({
      ...q,
      ...Object.fromEntries(optionsFor(p).map((o) => [o.key, value])),
    }));

  /** Detalle automático con varios productos: "Porta sahumerio + Llavero". */
  const detailFor = (list: ProductForSale[]) =>
    list
      .map((x) => x.name)
      .join(" + ")
      .slice(0, 300);

  function pickProduct(id: string) {
    const p = products.find((x) => x.id === id);
    if (!p || pickedList.some((x) => x.id === id)) return;
    if (pickedList.length === 0) {
      // Primer producto: carga simple de siempre (variante + color).
      const firstVariant = p.variants[0]?.label ?? null;
      const firstColor =
        p.colorMode === "single" ? (p.colors[0] ?? null) : null;
      setPickedList([p]);
      setSaleVariant(firstVariant);
      setSaleColor(firstColor);
      setLineQty({});
      setBatch(false);
      applySelection(p, firstVariant, firstColor);
      return;
    }
    // Segundo en adelante: la venta pasa a ser por líneas (varios productos).
    const next = [...pickedList, p];
    setPickedList(next);
    setForm((f) => ({ ...f, detail: detailFor(next) }));
  }

  function removeProduct(id: string) {
    const next = pickedList.filter((x) => x.id !== id);
    setPatchPlaces((m) =>
      Object.fromEntries(Object.entries(m).filter(([k]) => k !== id)),
    );
    // Las cantidades del producto quitado no tienen que sobrevivir.
    setLineQty((q) =>
      Object.fromEntries(
        Object.entries(q).filter(([k]) => !k.startsWith(`${id}|`)),
      ),
    );
    setPickedList(next);
    if (next.length === 0) {
      setSaleVariant(null);
      setSaleColor(null);
      setBatch(false);
      setLineQty({});
      setProdExtraUnit(null);
      return;
    }
    if (next.length === 1) {
      // Vuelve a ser un solo producto: se conservan sus cantidades (queda en
      // lote si tiene más de una combinación) y se recalculan precio/gramos.
      const p = next[0]!;
      const firstVariant = p.variants[0]?.label ?? null;
      const firstColor =
        p.colorMode === "single" ? (p.colors[0] ?? null) : null;
      setSaleVariant(firstVariant);
      setSaleColor(firstColor);
      setBatch(true);
      applySelection(p, firstVariant, firstColor);
      return;
    }
    setForm((f) => ({ ...f, detail: detailFor(next) }));
  }
  // El reparto de la ganancia lo resuelve Ganancias (socios actuales); esta venta
  // ya no lleva un reparto propio (se sacó "Personalizar").
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState(0);

  const set = (k: keyof typeof form, v: string) =>
    setForm((f) => ({ ...f, [k]: v }));

  const fe = useFormErrors();
  // El pedido valida por sección (precio/colores/socios): banner + toast visible
  // en cualquier paso del wizard.
  const fail = (msg: string) => {
    setErr(msg);
    fe.fromAction({ message: msg });
  };

  async function submit() {
    setErr(null);
    // LOTE: el total y los gramos salen de las combinaciones cargadas, así que
    // no se pide la calculadora ni los colores de abajo (los trae cada línea).
    if (usandoLote) {
      if (batchLines.length === 0) {
        return fail(
          "Poné la cantidad vendida en al menos una combinación de colores.",
        );
      }
      if (batchGramsTotal <= 0) {
        return fail(
          "Las combinaciones elegidas no tienen gramos/carrete cargados: no se podría descontar el stock.",
        );
      }
      setBusy(true);
      try {
        const res = await runAction(
          () =>
            createManualSaleAction({
              ...form,
              // El servidor recalcula total/cantidad/gramos desde `items`
              // (regla de dinero): esto va solo para pasar la validación.
              total: totalCobrado,
              quantity: batchUnits,
              // Insumos manuales + el del producto por combinación (vasos).
              extrasCost: extrasTotal,
              // De esos insumos, los cargados a mano se COBRAN (la calculadora
              // no los contempla); el del catálogo ya está en el precio.
              chargedExtras: extrasCost,
              // Con varios productos la venta no tiene UNO principal: el
              // servidor lo resuelve desde las líneas (manualSaleProductId).
              productId: multi ? undefined : picked?.id,
              material: picked?.material ?? estData?.material,
              printMinutes: picked?.printMinutes ?? estData?.printMinutes ?? 0,
              items: batchLines.map((l) => ({
                productId: l.productId,
                productName: l.productName,
                printMinutes: l.printMinutes,
                variantLabel: l.lineLabel,
                color: l.color,
                quantity: l.qty,
                unitPrice: l.unitPrice,
                colorLines: l.colorLines,
              })),
            }),
          { silent: true },
        );
        if (!res.ok) return fe.fromAction(res.error);
        if (onDone) {
          onDone();
        } else {
          router.push("/admin/pedidos");
        }
      } catch {
        setErr("No se pudo registrar la venta. Intentá de nuevo.");
      } finally {
        setBusy(false);
      }
      return;
    }
    if (!estData) {
      return fail(
        "Calculá el precio con la calculadora (la amortización es obligatoria).",
      );
    }
    if (
      colorLines.filter((l) => l.filamentId && Number(l.grams) > 0).length === 0
    ) {
      return fail(
        "Elegí al menos un color/carrete y sus gramos (se descuenta del stock).",
      );
    }
    setBusy(true);
    try {
      const validLines = colorLines
        .filter((l) => l.filamentId && Number(l.grams) > 0)
        .map((l) => ({ filamentId: l.filamentId, grams: Number(l.grams) }));
      const gramsFinal = validLines.length
        ? validLines.reduce((a, l) => a + l.grams, 0)
        : estData.grams;
      const filamentFinal = validLines.length
        ? validLines[0]!.filamentId
        : (estData.filamentId ?? "");
      const res = await runAction(
        () =>
          createManualSaleAction({
            ...form,
            total,
            // Insumos manuales + el del producto (unitario × cantidad).
            extrasCost: extrasTotal,
            // `total` ya incluye los insumos cargados a mano: se avisa al
            // servidor para que la cuenta de ganancia cierre igual.
            chargedExtras: extrasCost,
            quantity: qtyN,
            // Producto elegido de la tienda (si lo hay): así la venta suma al
            // ranking real de "Más vendidos" del home (Ale, 2026-08-09).
            productId: picked?.id,
            filamentId: filamentFinal,
            material: estData.material,
            grams: gramsFinal,
            printMinutes: estData.printMinutes,
            colorLines: validLines.length ? validLines : undefined,
          }),
        { silent: true },
      );
      if (!res.ok) return fe.fromAction(res.error);
      if (onDone) {
        onDone();
      } else {
        router.push("/admin/pedidos");
      }
    } catch {
      setErr("No se pudo registrar la venta. Intentá de nuevo.");
    } finally {
      setBusy(false);
    }
  }

  /**
   * Las combinaciones de UN producto con su campo de cantidad al lado: se
   * llenan las que se vendieron. Se usa igual en la venta de un solo producto
   * (lote de colores) y en la de varios (una lista por producto).
   */
  function renderCombos(p: ProductForSale) {
    const opts = optionsFor(p);
    return (
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-dim text-[12px] font-medium">
            {opts.length > 1
              ? "¿Cuántas vendiste de cada una?"
              : "¿Cuántas vendiste?"}
          </span>
          {opts.length > 1 ? (
            <span className="ml-auto flex gap-1.5">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => fillAll(p, "1")}
                title="Una de cada combinación"
              >
                Una de c/u
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => fillAll(p, "")}
              >
                Limpiar
              </button>
            </span>
          ) : null}
        </div>
        <div className="max-h-72 overflow-auto rounded-lg border border-[var(--border)]">
          {opts.map((o) => {
            const qty = Math.floor(Number(lineQty[o.key]) || 0);
            return (
              <div
                key={o.key}
                className={cn(
                  "flex items-center gap-2 border-b border-[var(--border)] px-2.5 py-2 last:border-b-0",
                  qty > 0 && "bg-[rgba(var(--gold-rgb),.07)]",
                )}
              >
                {/* Los colores de la combinación, en círculos: se reconoce de
                    un vistazo cuál es cuál. */}
                <span className="flex shrink-0 -space-x-1">
                  {o.colorLines.slice(0, 4).map((cl, i) => (
                    <span
                      key={`${cl.filamentId}-${i}`}
                      aria-hidden
                      style={{
                        width: 16,
                        height: 16,
                        borderRadius: "50%",
                        background:
                          colorHex[filamentColorName(cl.filamentId)] ?? "#888",
                        border: "1.5px solid var(--surface-1)",
                      }}
                    />
                  ))}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="text-fg block truncate text-[12.5px]">
                    {o.variantLabel ?? o.color ?? p.name}
                    {o.variantLabel && o.color ? (
                      <span className="text-faint"> · {o.color}</span>
                    ) : null}
                  </span>
                  <span className="text-faint text-[11px]">
                    ${o.unitPrice.toLocaleString("es-AR")} c/u
                    {o.weight > 0 ? ` · ${o.weight} g` : ""}
                    {o.colorLines.length === 0 ? " · ⚠ sin carrete" : ""}
                  </span>
                </span>
                <input
                  className="input shrink-0 text-center"
                  style={{ width: 62 }}
                  type="number"
                  min={0}
                  max={9999}
                  placeholder="0"
                  aria-label={`Cantidad vendida de ${p.name}${
                    (o.variantLabel ?? o.color)
                      ? ` (${o.variantLabel ?? o.color})`
                      : ""
                  }`}
                  value={lineQty[o.key] ?? ""}
                  onChange={(e) => setQty(o.key, e.target.value)}
                />
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  /** Parches del producto: los mismos lugares que elige el cliente en la
   * tienda. Lo marcado se suma al precio unitario. */
  function renderPatches(p: ProductForSale) {
    if (p.patches?.mode === "included") {
      return (
        <div className="text-faint text-[11.5px]">
          Este diseño ya trae sus parches (incluidos en el precio).
        </div>
      );
    }
    const counts = patchCountsOffered(p.patches);
    if (p.patches?.mode !== "choice" || counts.length === 0) return null;
    const max = Math.max(...counts);
    const { places, extra } = patchesOf(p);
    return (
      <div>
        <div className="text-dim mb-1.5 text-[12px] font-medium">
          ¿Lleva parches?{" "}
          <span className="text-faint font-normal">
            (marcá dónde, hasta {max})
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          {PATCH_PLACES.map((place) => {
            const on = places.includes(place);
            return (
              <button
                key={place}
                type="button"
                aria-pressed={on}
                disabled={!on && places.length >= max}
                className={cn("chip", on && "active")}
                onClick={() => togglePatch(p, place)}
              >
                {place}
              </button>
            );
          })}
        </div>
        <div className="text-faint mt-1 text-[11.5px]">
          {places.length === 0
            ? "Sin parches."
            : `${places.length} ${places.length === 1 ? "parche" : "parches"}: +$${extra.toLocaleString("es-AR")} c/u${
                usandoLote ? " en todas las unidades de este producto" : ""
              }`}
        </div>
      </div>
    );
  }

  return (
    <div
      className={
        onDone
          ? "flex flex-col gap-4"
          : "ui-card flex max-w-2xl flex-col gap-4 p-6"
      }
    >
      <div className="flex items-center gap-2">
        {["Producto y cliente", "Precio e insumos", "Estado"].map(
          (label, i) => (
            <div key={label} className="flex flex-1 items-center gap-2">
              <div
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold ${
                  i === step
                    ? "bg-[var(--gold)] text-black"
                    : i < step
                      ? "bg-[rgba(var(--gold-rgb),.2)] text-[var(--gold-bright)]"
                      : "text-dim bg-[var(--surface-2)]"
                }`}
              >
                {i < step ? "✓" : i + 1}
              </div>
              <span
                className={`text-[12px] ${i === step ? "text-fg font-medium" : "text-faint"}`}
              >
                {label}
              </span>
            </div>
          ),
        )}
      </div>
      {err ? (
        <p className="bg-danger/10 text-danger rounded-md px-3 py-2 text-sm">
          {err}
        </p>
      ) : null}

      {step === 0 && (
        <>
          <p className="text-faint text-[12.5px] leading-relaxed">
            Registrá una venta ya realizada (por ejemplo, ventas anteriores al
            sistema). Queda en el historial y suma a la facturación.
          </p>

          {products.length > 0 ? (
            <div className="field">
              <label>Cargar desde un producto de la tienda (opcional)</label>
              <div className="flex flex-wrap gap-2">
                <input
                  className="input flex-1"
                  style={{ minWidth: 160 }}
                  placeholder="Buscar producto…"
                  value={prodSearch}
                  onChange={(e) => setProdSearch(e.target.value)}
                />
                <select
                  className="select"
                  style={{ maxWidth: 190 }}
                  value={prodCat}
                  onChange={(e) => setProdCat(e.target.value)}
                >
                  <option value="all">Todas las categorías</option>
                  {prodCategories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              {!prodSearch.trim() ? (
                <div className="text-faint mt-2 text-[11.5px]">
                  {pickedList.length > 0
                    ? "¿Se llevó otro producto? Buscalo arriba y se agrega a la misma venta."
                    : "Escribí arriba para buscar un producto de la tienda."}
                </div>
              ) : (
                <div className="mt-2 max-h-48 overflow-auto rounded-md border border-[var(--border)]">
                  {filteredProducts.length === 0 ? (
                    <div className="text-faint p-3 text-[12.5px]">
                      Sin resultados.
                    </div>
                  ) : (
                    filteredProducts.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        className="hover:bg-surface-2 flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm"
                        onClick={() => {
                          pickProduct(p.id);
                          setProdSearch("");
                        }}
                      >
                        <span className="truncate">
                          {p.name}
                          {p.categoryName ? (
                            <span className="text-faint">
                              {" "}
                              · {p.categoryName}
                            </span>
                          ) : null}
                        </span>
                        <span className="text-faint text-[12px]">
                          ${p.price.toLocaleString("es-AR")}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              )}
              {/* Productos elegidos. Con UNO: variante (tamaño/combinación) +
                  color, o el lote de combinaciones. Con VARIOS (2026-09-21):
                  cada producto lista sus combinaciones con la cantidad
                  vendida y sale UNA sola venta con todo adentro. */}
              {pickedList.length > 0 ? (
                <div className="mt-2 flex flex-col gap-2.5">
                  {pickedList.map((p) => (
                    <div
                      key={p.id}
                      className="flex flex-col gap-2.5 rounded-xl border border-[var(--border)] p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <b className="text-[13px]">{p.name}</b>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => removeProduct(p.id)}
                        >
                          Quitar
                        </button>
                      </div>

                      {/* Varias combinaciones en la MISMA venta: el caso de los
                          10 Dumplings, cada uno de un color distinto (Ale
                          2026-08-09). Con varios productos va siempre así. */}
                      {!multi && batchAvailable ? (
                        <label className="flex cursor-pointer items-start gap-2 rounded-lg bg-[var(--surface-2)] p-2.5">
                          <input
                            type="checkbox"
                            className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--gold)]"
                            checked={batch}
                            onChange={(e) => {
                              setBatch(e.target.checked);
                              // Al volver a la carga simple, el precio toma
                              // los parches marcados mientras estaba en lote.
                              if (!e.target.checked) {
                                applySelection(p, saleVariant, saleColor);
                              }
                            }}
                          />
                          <span>
                            <span className="text-fg block text-[13px] font-semibold">
                              Vendí varias combinaciones de colores
                            </span>
                            <span className="text-faint block text-[11.5px] leading-snug">
                              Cargá cuántas vendiste de cada una. Queda UNA sola
                              venta con el detalle adentro; el total y los
                              gramos se calculan solos.
                            </span>
                          </span>
                        </label>
                      ) : null}

                      {usandoLote ? renderCombos(p) : null}

                      {!usandoLote && p.variants.length > 0 ? (
                        <div>
                          <div className="text-dim mb-1.5 text-[12px] font-medium">
                            {p.variants.some((v) => v.label.includes(" + "))
                              ? "¿Qué combinación se vendió?"
                              : "¿Qué tamaño se vendió?"}
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {p.variants.map((v) => (
                              <button
                                key={v.label}
                                type="button"
                                className={cn(
                                  "chip",
                                  saleVariant === v.label && "active",
                                )}
                                onClick={() => {
                                  setSaleVariant(v.label);
                                  applySelection(p, v.label, saleColor);
                                }}
                              >
                                {v.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      ) : null}
                      {!usandoLote &&
                      p.colorMode === "single" &&
                      p.colors.length > 0 ? (
                        <div>
                          <div className="text-dim mb-1.5 text-[12px] font-medium">
                            ¿De qué color?
                            {saleColor ? (
                              <span className="text-primary ml-1.5 font-semibold">
                                {saleColor}
                              </span>
                            ) : null}
                          </div>
                          {/* MISMO muestrario que ve el cliente en la tienda y
                              que se usa al cargar un producto: un solo control
                              en toda la app (2026-08-03). El punto dorado marca
                              los colores que cuestan distinto. */}
                          <ColorSwatches
                            size="sm"
                            options={p.colors.map((c) => {
                              const price = saleUnitPrice({
                                basePrice: p.price,
                                colorMode: p.colorMode,
                                productColorPrices: p.colorPrices,
                                variant: pickedVariant,
                                color: c,
                              });
                              const distinto = price !== basePriceForPicked;
                              return {
                                name: c,
                                hex: colorHex[c] ?? "#888",
                                flag: distinto,
                                ...(distinto
                                  ? {
                                      note: `$${price.toLocaleString("es-AR")}`,
                                    }
                                  : {}),
                              };
                            })}
                            selected={saleColor ? [saleColor] : []}
                            onSelect={(c) => {
                              setSaleColor(c);
                              applySelection(p, saleVariant, c);
                            }}
                          />
                        </div>
                      ) : null}
                      {renderPatches(p)}
                      {!usandoLote && unitPrice != null ? (
                        <div className="text-faint text-[11.5px]">
                          Precio unitario:{" "}
                          <b className="text-fg">
                            ${unitPrice.toLocaleString("es-AR")}
                          </b>{" "}
                          (el mismo que cobra la tienda para esa elección) ·
                          gramos cargados abajo en “Colores usados”.
                        </div>
                      ) : null}
                    </div>
                  ))}

                  {usandoLote ? (
                    <>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px]">
                        <span className="text-faint">
                          Unidades: <b className="text-fg">{batchUnits}</b>
                        </span>
                        <span className="text-faint">
                          Total:{" "}
                          <b className="text-fg">
                            ${batchTotal.toLocaleString("es-AR")}
                          </b>
                        </span>
                        <span className="text-faint">
                          A descontar:{" "}
                          <b className="text-fg">{batchGramsTotal} g</b>
                        </span>
                        {batchInsumos > 0 ? (
                          <span className="text-faint">
                            Insumos:{" "}
                            <b className="text-fg">
                              ${batchInsumos.toLocaleString("es-AR")}
                            </b>
                          </span>
                        ) : null}
                      </div>
                      <p className="text-faint text-[11.5px] leading-relaxed">
                        No hace falta la calculadora ni cargar colores abajo: el
                        precio y los gramos salen{" "}
                        {multi ? "de cada producto" : "del producto"}. Los
                        insumos adicionales (paso 2) se suman al total y al
                        costo.
                      </p>
                    </>
                  ) : null}
                </div>
              ) : null}
              <div className="text-faint text-[11.5px]">
                Autocompleta detalle, material, gramos y precio. Ajustá lo que
                haga falta.
              </div>
            </div>
          ) : null}

          <div className="grid-2">
            <div className="field">
              <label htmlFor="ms-date">Fecha</label>
              <input
                id="ms-date"
                type="date"
                className="input"
                value={form.saleDate}
                onChange={(e) => set("saleDate", e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="ms-cust">Cliente</label>
              <input
                id="ms-cust"
                className="input"
                placeholder="Nombre del cliente"
                value={form.customerName}
                onChange={(e) => set("customerName", e.target.value)}
              />
            </div>
          </div>

          <div className="grid-2">
            <div className="field">
              <label htmlFor="ms-det">Detalle / producto</label>
              <input
                id="ms-det"
                className="input"
                placeholder="Ej: llavero personalizado"
                value={form.detail}
                onChange={(e) => set("detail", e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="ms-qty">Cantidad</label>
              <input
                id="ms-qty"
                type="number"
                min={1}
                max={9999}
                className="input"
                value={usandoLote ? batchUnits : form.quantity}
                readOnly={usandoLote}
                title={
                  usandoLote
                    ? "Sale de sumar las combinaciones cargadas arriba"
                    : undefined
                }
                onChange={(e) => handleQtyChange(e.target.value)}
              />
              {usandoLote ? (
                <div className="text-faint text-[11.5px]">
                  Suma de las combinaciones cargadas arriba.
                </div>
              ) : unitPrice != null && qtyN > 1 ? (
                <div className="text-faint text-[11.5px]">
                  {qtyN} × ${unitPrice.toLocaleString("es-AR")} c/u
                </div>
              ) : null}
            </div>
          </div>

          <div className="field">
            <label htmlFor="ms-cat">Categoría</label>
            <select
              id="ms-cat"
              className="select"
              value={form.category}
              onChange={(e) => set("category", e.target.value)}
            >
              <option value="">Sin categoría</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <div className="text-faint text-[11.5px]">
              Para que la venta sume en “ventas por categoría” del reporte.
            </div>
          </div>
        </>
      )}

      {step === 1 && (
        <>
          <div className="grid-2">
            <div className="field">
              <label htmlFor="ms-total">Total cobrado (ARS)</label>
              <input
                id="ms-total"
                type="number"
                className="input"
                placeholder="Se completa con la calculadora"
                value={totalCobrado > 0 ? totalCobrado : ""}
                readOnly
                title={
                  usandoLote
                    ? "Suma de las combinaciones vendidas + insumos cargados a mano"
                    : "Precio unitario (calculadora/producto) × cantidad + insumos cargados a mano"
                }
              />
              {/* Con insumos a mano el total no es "precio × cantidad" y sin
                  esta línea parece un error de la calculadora. */}
              {extrasCost > 0 ? (
                <div className="text-faint text-[11.5px]">
                  {(usandoLote ? batchTotal : piezasTotal).toLocaleString(
                    "es-AR",
                    { style: "currency", currency: "ARS" },
                  )}{" "}
                  de{usandoLote ? " las combinaciones" : " piezas"} +{" "}
                  {extrasCost.toLocaleString("es-AR", {
                    style: "currency",
                    currency: "ARS",
                  })}{" "}
                  de insumos cargados abajo (se cobran: la calculadora no los
                  cuenta).
                </div>
              ) : null}
              {usandoLote ? (
                <div className="text-faint text-[11.5px]">
                  Sale de sumar las combinaciones que cargaste
                  {batchUnits > 0 ? ` (${batchUnits} unidades)` : ""}: no hace
                  falta la calculadora. Los insumos que sumes abajo se agregan
                  al total.
                </div>
              ) : (
                <>
                  <div className="mt-1">
                    <EstimatorModalButton
                      estimator={estimator}
                      onUse={handleEstUse}
                      // Acá importa el carrete exacto: de ese se descuenta.
                      byType={false}
                    />
                  </div>
                  {/* Contrato de la cantidad (pedido de Ale): TODO va de la mano.
                      Se cotiza UNA pieza; precio, stock y costo escalan solos. */}
                  <div className="text-faint text-[11.5px]">
                    Cotizá <b className="text-fg">una unidad</b>: el total, los
                    gramos y el costo se multiplican solos por la cantidad
                    {qtyN > 1 ? ` (×${qtyN})` : ""}. ¿Ya sabés cuánto cobrás
                    (ej: $2.500 el parche)? Ponelo en la calculadora en{" "}
                    <b className="text-fg">“¿Ya sabés cuánto cobrás?”</b> y se
                    usa ese precio; la ganancia sale exacta.
                  </div>
                </>
              )}
            </div>
            <div className="field">
              <label htmlFor="ms-pay">Método de pago</label>
              <select
                id="ms-pay"
                className="select"
                value={form.paymentMethod}
                onChange={(e) => set("paymentMethod", e.target.value)}
              >
                {PAYS.map((p) => (
                  <option key={p.v} value={p.v}>
                    {p.l}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {usandoLote ? (
            <div className="field">
              <label>Colores usados (descuenta stock)</label>
              <p className="text-faint text-[12px] leading-relaxed">
                Salen de las combinaciones que cargaste arriba. Se descuentan{" "}
                <b className="text-fg">{batchGramsTotal} g</b> en total
                {batchGrams.length > 0
                  ? ` (${batchGrams.length} carrete${batchGrams.length > 1 ? "s" : ""})`
                  : ""}
                . Si un color pide más de lo que hay, la venta se registra igual
                y te avisa por notificación.
              </p>
              <div className="mt-2 flex flex-col gap-1.5">
                {batchGrams.map((g) => (
                  <div key={g.filamentId} className="flex items-center gap-2">
                    <span
                      aria-hidden
                      style={{
                        width: 18,
                        height: 18,
                        flex: "0 0 auto",
                        borderRadius: "50%",
                        background:
                          colorHex[filamentColorName(g.filamentId)] ?? "#888",
                        border: "1px solid rgba(128,128,128,.35)",
                      }}
                    />
                    <span className="text-dim flex-1 truncate text-[12.5px]">
                      {filamentColorName(g.filamentId) || "Sin carrete"}
                    </span>
                    <b className="text-fg text-[12.5px]">{g.grams} g</b>
                  </div>
                ))}
              </div>
            </div>
          ) : colorLines.length > 0 ? (
            <div className="field">
              <label>Colores usados (descuenta stock)</label>
              <p className="text-faint text-[12px] leading-relaxed">
                Obligatorio: elegí el/los color(es) y los gramos de{" "}
                <b className="text-fg">una unidad</b> (el stock descuenta gramos
                × cantidad, igual que el precio). Si falta stock, la venta se
                registra igual y te avisa por notificación.
              </p>
              {colorLines.map((ln, i) => (
                <div key={i} className="mt-2 flex items-center gap-2">
                  {/* Círculo del color elegido: mismo lenguaje visual que el
                      muestrario de arriba, para no leer el nombre y adivinar. */}
                  <span
                    aria-hidden
                    style={{
                      width: 22,
                      height: 22,
                      flex: "0 0 auto",
                      borderRadius: "50%",
                      background: ln.filamentId
                        ? (colorHex[filamentColorName(ln.filamentId)] ?? "#888")
                        : "transparent",
                      border: ln.filamentId
                        ? "1px solid rgba(128,128,128,.35)"
                        : "1px dashed var(--border)",
                    }}
                  />
                  <select
                    className="select flex-1"
                    value={ln.filamentId}
                    onChange={(e) =>
                      setColorLine(i, "filamentId", e.target.value)
                    }
                  >
                    <option value="">— Elegí color / carrete —</option>
                    {estimator.filaments.map((f) => (
                      <option key={f.id} value={f.id}>
                        {filamentTag(f)}
                      </option>
                    ))}
                  </select>
                  <input
                    className="input"
                    style={{ width: 100 }}
                    type="number"
                    min={0}
                    placeholder="gramos"
                    value={ln.grams}
                    onChange={(e) => setColorLine(i, "grams", e.target.value)}
                  />
                  <span className="text-faint text-[12px]">g</span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon"
                    onClick={() => removeColorLine(i)}
                    aria-label="Quitar color"
                  >
                    ×
                  </button>
                </div>
              ))}
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={addColorLine}
                >
                  + Agregar color
                </button>
                <span className="text-faint ml-auto text-[12px]">
                  Calculado: {calcGrams ?? "—"} g · Colores: {colorGramsTotal} g
                  {qtyN > 1 ? (
                    <>
                      {" · A descontar del stock: "}
                      <b className="text-fg">{colorGramsTotal * qtyN} g</b> (
                      {qtyN} × {colorGramsTotal} g)
                    </>
                  ) : null}
                </span>
              </div>
              {gramsMismatch ? (
                <p className="bg-warning/10 text-warning mt-2 rounded-md px-3 py-2 text-[12px]">
                  ⚠ El total de los colores ({colorGramsTotal} g) no coincide
                  con el peso calculado ({calcGrams} g). Ajustá los gramos: del
                  stock se descuenta lo que pongas acá.
                </p>
              ) : null}
            </div>
          ) : null}
          <div className="field">
            <label>Insumos adicionales (opcional)</label>
            <p className="text-faint text-[12px] leading-relaxed">
              Argollas, vaso del chop, polímero, etc. Lo que cargues acá se suma
              al <b className="text-fg">total cobrado</b> y al costo: la
              calculadora no cotiza insumos, así que si no se cobran los paga el
              negocio. El “insumo del producto” de más abajo es distinto: ya
              está incluido en el precio de venta, así que solo va al costo.
            </p>
            {/* Insumo del PRODUCTO elegido (viene del catálogo, por tamaño):
                precargado y editable. En lote sale por combinación (arriba). */}
            {picked && !usandoLote && prodExtraUnit !== null ? (
              <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-[var(--surface-2)] px-2.5 py-2">
                <span className="text-dim text-[12.5px]">
                  Insumo del producto{" "}
                  <span className="text-faint">(c/u, según el tamaño)</span>
                </span>
                <div className="ml-auto flex items-center gap-1">
                  <span className="text-faint text-[12px]">$</span>
                  <input
                    className="input"
                    style={{ width: 110 }}
                    type="number"
                    min={0}
                    value={prodExtraUnit}
                    onChange={(e) => setProdExtraUnit(e.target.value)}
                  />
                </div>
                {qtyN > 1 ? (
                  <span className="text-faint text-[12px]">
                    × {qtyN} = $
                    {((Number(prodExtraUnit) || 0) * qtyN).toLocaleString(
                      "es-AR",
                    )}
                  </span>
                ) : null}
              </div>
            ) : null}
            {extras.map((e, i) => (
              <div key={i} className="mt-2 flex items-center gap-2">
                <input
                  className="input flex-1"
                  placeholder="Ej: argollas, vaso de aluminio"
                  value={e.name}
                  onChange={(ev) => setExtra(i, "name", ev.target.value)}
                />
                <input
                  className="input"
                  style={{ width: 120 }}
                  type="number"
                  min={0}
                  placeholder="Costo c/u"
                  value={e.cost}
                  onChange={(ev) => setExtra(i, "cost", ev.target.value)}
                />
                <span className="text-faint text-[12px]">×</span>
                <input
                  className="input"
                  style={{ width: 80 }}
                  type="number"
                  min={1}
                  placeholder="Cant."
                  value={e.qty}
                  onChange={(ev) => setExtra(i, "qty", ev.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-ghost btn-icon"
                  onClick={() => removeExtra(i)}
                  aria-label="Quitar insumo"
                >
                  ×
                </button>
              </div>
            ))}
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={addExtra}
              >
                + Agregar insumo
              </button>
              {extrasTotal > 0 ? (
                <span className="text-faint ml-auto text-[12px]">
                  Insumos: ${extrasTotal.toLocaleString("es-AR")}
                  {prodInsumosTotal > 0 ? (
                    <>
                      {" "}
                      (${extrasCost.toLocaleString("es-AR")} se cobran, $
                      {prodInsumosTotal.toLocaleString("es-AR")} ya están en el
                      precio)
                    </>
                  ) : null}
                </span>
              ) : null}
            </div>
          </div>
        </>
      )}

      {step === 2 && (
        <>
          <div className="field">
            <label htmlFor="ms-status">Estado</label>
            <select
              id="ms-status"
              className="select"
              value={form.status}
              onChange={(e) => set("status", e.target.value)}
            >
              {STATUSES.map((s) => (
                <option key={s.v} value={s.v}>
                  {s.l}
                </option>
              ))}
            </select>
          </div>

          <p className="text-faint text-[12px] leading-relaxed">
            La ganancia se reparte entre los socios actuales según sus
            porcentajes (Ganancias y socios), igual que las compras de la
            tienda.
          </p>
        </>
      )}

      <div className="flex justify-between gap-2 border-t border-[var(--border)] pt-4">
        <div className="flex gap-2">
          <Button
            type="button"
            variant="secondary"
            onClick={() =>
              onCancel ? onCancel() : router.push("/admin/pedidos")
            }
          >
            Cancelar
          </Button>
          {step > 0 ? (
            <Button
              type="button"
              variant="secondary"
              onClick={() => setStep((v) => Math.max(0, v - 1))}
            >
              ← Atrás
            </Button>
          ) : null}
        </div>
        {step < 2 ? (
          <Button
            type="button"
            onClick={() => setStep((v) => Math.min(2, v + 1))}
          >
            Siguiente →
          </Button>
        ) : (
          <Button type="button" onClick={submit} loading={busy}>
            {busy ? "Registrando…" : "Registrar venta"}
          </Button>
        )}
      </div>
    </div>
  );
}
