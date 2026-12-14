import { describe, expect, it, vi } from "vitest";
import type { ProductDetailView } from "@/features/products/types";
import type { CreateOrderInput } from "../repository";
import type { Order } from "../types";
import {
  createOrder,
  OrderError,
  type CreateOrderParams,
  type OrderServiceDeps,
} from "./orderService";

// --- Fábricas de prueba ---------------------------------------------------

function makeProduct(over: Partial<ProductDetailView> = {}): ProductDetailView {
  return {
    id: "11111111-1111-1111-1111-111111111111",
    name: "Dragón articulado",
    slug: "dragon",
    categoryId: null,
    price: 1000,
    salePrice: null,
    effectivePrice: 1000,
    isOnSale: false,
    discountPercent: null,
    hasVariants: false,
    displayPrice: 1000,
    priceFrom: false,
    saleApplies: false,
    needsChoice: false,
    lineColor: null,
    isNew: false,
    isFeatured: false,
    material: "PLA",
    category: { name: "Figuras", slug: "figuras" },
    primaryImage: null,
    description: null,
    printTimeMinutes: null,
    weightGrams: null,
    dimensions: null,
    patches: null,
    colorMode: "single",
    colors: [],
    colorPrices: {},
    layerHeight: null,
    infillPercent: null,
    productionTime: null,
    images: [],
    variants: [],
    ...over,
  };
}

// Construye deps con un mapa slug -> producto y captura lo que se persiste.
function makeDeps(products: Record<string, ProductDetailView | null>) {
  const persist = vi.fn(
    async (input: CreateOrderInput): Promise<Order> =>
      ({
        id: "order-1",
        ...input.order,
        createdAt: new Date(),
        updatedAt: new Date(),
      }) as unknown as Order,
  );
  const deps: OrderServiceDeps = {
    getProduct: async (slug) => products[slug] ?? null,
    getCoupon: async () => null,
    // Config de envío por defecto de los tests: barrios cargados, sin mínimo
    // de envío gratis. Los tests que miran el envío la sobreescriben.
    getShipping: async () => ({
      city: "Puerto Iguazú",
      freeOver: 0,
      zones: [
        { name: "San Lucas", price: 1000 },
        { name: "Centro", price: 700 },
      ],
    }),
    persist,
    generateOrderNumber: () => "HEF-TEST-0001",
  };
  return { deps, persist };
}

function params(over: Partial<CreateOrderParams> = {}): CreateOrderParams {
  return {
    customerId: "cust-1",
    paymentMethod: "mercadopago",
    // Por defecto los tests compran con RETIRO en el local: envío 0, así el
    // total sigue siendo solo la mercadería y no cambia lo que ya verificaban.
    delivery: {
      type: "pickup",
      fullName: "Ada Lovelace",
      phone: "1122334455",
    },
    items: [{ productId: "p1", slug: "dragon", variantId: null, quantity: 1 }],
    ...over,
  };
}

// --- Tests ----------------------------------------------------------------

describe("createOrder", () => {
  it("recalcula el total desde la base (ignora cualquier precio del cliente)", async () => {
    const { deps, persist } = makeDeps({
      dragon: makeProduct({ price: 1000, effectivePrice: 1000 }),
    });

    await createOrder(
      params({
        items: [
          { productId: "p1", slug: "dragon", variantId: null, quantity: 2 },
        ],
      }),
      deps,
    );

    const input = persist.mock.calls[0]![0];
    expect(input.order.subtotal).toBe("2000.00");
    expect(input.order.total).toBe("2000.00");
    expect(input.items[0]!.unitPrice).toBe("1000.00");
    expect(input.items[0]!.lineTotal).toBe("2000.00");
  });

  it("usa el precio de oferta (effectivePrice) cuando el producto está en oferta", async () => {
    const { deps, persist } = makeDeps({
      dragon: makeProduct({
        price: 1000,
        salePrice: 800,
        effectivePrice: 800,
        isOnSale: true,
      }),
    });

    await createOrder(params(), deps);

    expect(persist.mock.calls[0]![0].items[0]!.unitPrice).toBe("800.00");
  });

  it("usa el precio de la variante cuando existe (reemplaza al precio base)", async () => {
    const product = makeProduct({
      hasVariants: true,
      effectivePrice: 1000,
      variants: [
        { id: "v-grande", label: "Grande", price: 1500, colorPrices: {} },
      ],
    });
    const { deps, persist } = makeDeps({ dragon: product });

    await createOrder(
      params({
        items: [
          {
            productId: "p1",
            slug: "dragon",
            variantId: "v-grande",
            quantity: 1,
          },
        ],
      }),
      deps,
    );

    const item = persist.mock.calls[0]![0].items[0]!;
    expect(item.unitPrice).toBe("1500.00");
    expect(item.variantLabel).toBe("Grande");
  });

  it("cae al precio base si la variante no tiene precio propio (price null)", async () => {
    const product = makeProduct({
      hasVariants: true,
      effectivePrice: 1000,
      variants: [
        { id: "v-chica", label: "Chica", price: null, colorPrices: {} },
      ],
    });
    const { deps, persist } = makeDeps({ dragon: product });

    await createOrder(
      params({
        items: [
          {
            productId: "p1",
            slug: "dragon",
            variantId: "v-chica",
            quantity: 1,
          },
        ],
      }),
      deps,
    );

    expect(persist.mock.calls[0]![0].items[0]!.unitPrice).toBe("1000.00");
  });

  it("MATRIZ tamaño × color: cobra el precio del color DENTRO del tamaño", async () => {
    const product = makeProduct({
      hasVariants: true,
      effectivePrice: 1000,
      colorMode: "single",
      colors: ["Azul", "Morado"],
      // Precio por color del PRODUCTO (no debe usarse cuando hay tamaño):
      colorPrices: { Morado: 9999 },
      variants: [
        {
          id: "v-10",
          label: "10 cm",
          price: 10000,
          // El morado sale más caro que el azul EN ESTE tamaño.
          colorPrices: { Morado: 12500 },
        },
      ],
    });
    const { deps, persist } = makeDeps({ dragon: product });

    await createOrder(
      params({
        items: [
          {
            productId: "p1",
            slug: "dragon",
            variantId: "v-10",
            quantity: 1,
            color: "Morado",
          },
        ],
      }),
      deps,
    );

    const item = persist.mock.calls[0]![0].items[0]!;
    expect(item.unitPrice).toBe("12500.00"); // matriz, no 10000 ni 9999
    expect(item.variantLabel).toBe("10 cm · Morado");
  });

  it("matriz sin celda para el color: queda el precio del TAMAÑO (no el del producto)", async () => {
    const product = makeProduct({
      hasVariants: true,
      effectivePrice: 1000,
      colorMode: "single",
      colors: ["Azul", "Morado"],
      colorPrices: { Azul: 7777 }, // del producto: NO aplica con tamaño elegido
      variants: [
        {
          id: "v-10",
          label: "10 cm",
          price: 10000,
          colorPrices: { Morado: 12500 }, // Azul no tiene celda
        },
      ],
    });
    const { deps, persist } = makeDeps({ dragon: product });

    await createOrder(
      params({
        items: [
          {
            productId: "p1",
            slug: "dragon",
            variantId: "v-10",
            quantity: 1,
            color: "Azul",
          },
        ],
      }),
      deps,
    );

    expect(persist.mock.calls[0]![0].items[0]!.unitPrice).toBe("10000.00");
  });

  it("cobra el precio EXACTO del color elegido (color único)", async () => {
    const { deps, persist } = makeDeps({
      dragon: makeProduct({
        effectivePrice: 1000,
        colorMode: "single",
        colors: ["Amarillo", "Dorado"],
        colorPrices: { Dorado: 1300, Amarillo: 800 },
      }),
    });

    await createOrder(
      params({
        items: [
          {
            productId: "p1",
            slug: "dragon",
            variantId: null,
            color: "Dorado",
            quantity: 2,
          },
        ],
      }),
      deps,
    );

    const item = persist.mock.calls[0]![0].items[0]!;
    expect(item.unitPrice).toBe("1300.00");
    expect(item.lineTotal).toBe("2600.00");
    expect(item.variantLabel).toBe("Dorado");
  });

  it("un color más barato también manda (precio absoluto, no recargo)", async () => {
    const { deps, persist } = makeDeps({
      dragon: makeProduct({
        effectivePrice: 1000,
        colorMode: "single",
        colors: ["Amarillo", "Dorado"],
        colorPrices: { Dorado: 1300, Amarillo: 800 },
      }),
    });

    await createOrder(
      params({
        items: [
          {
            productId: "p1",
            slug: "dragon",
            variantId: null,
            color: "Amarillo",
            quantity: 1,
          },
        ],
      }),
      deps,
    );

    expect(persist.mock.calls[0]![0].items[0]!.unitPrice).toBe("800.00");
  });

  it("color sin precio propio cae al precio base (color único)", async () => {
    const { deps, persist } = makeDeps({
      dragon: makeProduct({
        effectivePrice: 1000,
        colorMode: "single",
        colors: ["Negro", "Dorado"],
        colorPrices: { Dorado: 1300 },
      }),
    });

    await createOrder(
      params({
        items: [
          {
            productId: "p1",
            slug: "dragon",
            variantId: null,
            color: "Negro",
            quantity: 1,
          },
        ],
      }),
      deps,
    );

    expect(persist.mock.calls[0]![0].items[0]!.unitPrice).toBe("1000.00");
  });

  it("no ajusta el precio en multicolor (combinación fija)", async () => {
    const { deps, persist } = makeDeps({
      dragon: makeProduct({
        effectivePrice: 1000,
        colorMode: "multi",
        colors: ["Negro", "Dorado"],
        colorPrices: { Dorado: 300 },
      }),
    });

    await createOrder(
      params({
        items: [
          {
            productId: "p1",
            slug: "dragon",
            variantId: null,
            color: "Negro + Dorado",
            quantity: 1,
          },
        ],
      }),
      deps,
    );

    expect(persist.mock.calls[0]![0].items[0]!.unitPrice).toBe("1000.00");
  });

  it("rechaza un color que no pertenece al producto (modo color único)", async () => {
    const { deps } = makeDeps({
      dragon: makeProduct({
        colorMode: "single",
        colors: ["Negro"],
        colorPrices: {},
      }),
    });
    await expect(
      createOrder(
        params({
          items: [
            {
              productId: "p1",
              slug: "dragon",
              variantId: null,
              color: "Inexistente",
              quantity: 1,
            },
          ],
        }),
        deps,
      ),
    ).rejects.toMatchObject({ code: "INVALID_COLOR" });
  });

  it("combina tamaño y color en el label de la línea", async () => {
    const { deps, persist } = makeDeps({
      dragon: makeProduct({
        hasVariants: true,
        effectivePrice: 1000,
        variants: [
          { id: "v-grande", label: "Grande", price: 1500, colorPrices: {} },
        ],
        colorMode: "single",
        colors: ["Negro"],
        colorPrices: {},
      }),
    });

    await createOrder(
      params({
        items: [
          {
            productId: "p1",
            slug: "dragon",
            variantId: "v-grande",
            color: "Negro",
            quantity: 1,
          },
        ],
      }),
      deps,
    );

    expect(persist.mock.calls[0]![0].items[0]!.variantLabel).toBe(
      "Grande · Negro",
    );
  });

  it("suma varias líneas correctamente", async () => {
    const { deps, persist } = makeDeps({
      dragon: makeProduct({ effectivePrice: 1000 }),
      anillo: makeProduct({
        id: "p2",
        name: "Anillo",
        slug: "anillo",
        effectivePrice: 250,
      }),
    });

    await createOrder(
      params({
        items: [
          { productId: "p1", slug: "dragon", variantId: null, quantity: 2 }, // 2000
          { productId: "p2", slug: "anillo", variantId: null, quantity: 3 }, // 750
        ],
      }),
      deps,
    );

    expect(persist.mock.calls[0]![0].order.subtotal).toBe("2750.00");
  });

  it("nace en pending_payment y con el número generado", async () => {
    const { deps, persist } = makeDeps({ dragon: makeProduct() });

    await createOrder(params(), deps);

    const order = persist.mock.calls[0]![0].order;
    expect(order.status).toBe("pending_payment");
    expect(order.orderNumber).toBe("HEF-TEST-0001");
    expect(order.discountAmount).toBe("0.00");
  });

  it("rechaza el carrito vacío", async () => {
    const { deps } = makeDeps({});
    await expect(createOrder(params({ items: [] }), deps)).rejects.toThrowError(
      OrderError,
    );
  });

  it("rechaza cantidad inválida", async () => {
    const { deps } = makeDeps({ dragon: makeProduct() });
    await expect(
      createOrder(
        params({
          items: [
            { productId: "p1", slug: "dragon", variantId: null, quantity: 0 },
          ],
        }),
        deps,
      ),
    ).rejects.toMatchObject({ code: "INVALID_QUANTITY" });
  });

  it("rechaza un producto que ya no está disponible", async () => {
    const { deps } = makeDeps({ dragon: null });
    await expect(createOrder(params(), deps)).rejects.toMatchObject({
      code: "PRODUCT_UNAVAILABLE",
    });
  });

  it("exige elegir tamaño si el producto tiene variantes", async () => {
    const product = makeProduct({
      hasVariants: true,
      variants: [{ id: "v1", label: "Grande", price: 1500, colorPrices: {} }],
    });
    const { deps } = makeDeps({ dragon: product });
    await expect(
      createOrder(
        params({
          items: [
            { productId: "p1", slug: "dragon", variantId: null, quantity: 1 },
          ],
        }),
        deps,
      ),
    ).rejects.toMatchObject({ code: "VARIANT_REQUIRED" });
  });

  it("rechaza una variante que no pertenece al producto", async () => {
    const product = makeProduct({
      hasVariants: true,
      variants: [{ id: "v1", label: "Grande", price: 1500, colorPrices: {} }],
    });
    const { deps } = makeDeps({ dragon: product });
    await expect(
      createOrder(
        params({
          items: [
            {
              productId: "p1",
              slug: "dragon",
              variantId: "v-falsa",
              quantity: 1,
            },
          ],
        }),
        deps,
      ),
    ).rejects.toMatchObject({ code: "VARIANT_NOT_FOUND" });
  });

  it("no persiste nada cuando una línea falla", async () => {
    const { deps, persist } = makeDeps({ dragon: null });
    await expect(createOrder(params(), deps)).rejects.toThrow();
    expect(persist).not.toHaveBeenCalled();
  });

  it("aplica un cupón válido (descuento y total)", async () => {
    const { deps, persist } = makeDeps({
      dragon: makeProduct({ effectivePrice: 1000 }),
    });
    deps.getCoupon = async () =>
      ({
        id: "c1",
        type: "percentage",
        value: "10",
        minPurchase: "0",
        maxUses: null,
        usedCount: 0,
        startsAt: null,
        expiresAt: null,
        isActive: true,
      }) as unknown as Awaited<ReturnType<typeof deps.getCoupon>>;

    await createOrder(
      params({
        couponCode: "DESC10",
        items: [
          { productId: "p1", slug: "dragon", variantId: null, quantity: 2 },
        ],
      }),
      deps,
    );

    const input = persist.mock.calls[0]![0];
    expect(input.order.subtotal).toBe("2000.00");
    expect(input.order.discountAmount).toBe("200.00");
    expect(input.order.total).toBe("1800.00");
    expect(input.redeemCoupon).toEqual({ couponId: "c1" });
  });

  it("EXIGE color cuando el producto tiene colores (sin él se cobraba la base)", async () => {
    // Camino real del bug: "Agregar" desde favoritos mandaba color null y el
    // servidor cobraba la base aunque ese color valiera el triple.
    const { deps } = makeDeps({
      dragon: makeProduct({
        price: 300,
        effectivePrice: 300,
        colors: ["Amarillo", "Arcoíris"],
        colorPrices: { Arcoíris: 3000 },
      }),
    });

    await expect(
      createOrder(
        params({
          items: [
            { productId: "p1", slug: "dragon", variantId: null, quantity: 1 },
          ],
        }),
        deps,
      ),
    ).rejects.toMatchObject({ code: "COLOR_REQUIRED" });
  });

  it("multicolor NO exige color (la combinación es fija)", async () => {
    const { deps, persist } = makeDeps({
      dragon: makeProduct({
        price: 5000,
        effectivePrice: 5000,
        colorMode: "multi",
        colors: ["Rojo", "Azul"],
        colorPrices: { Rojo: 30, Azul: 20 },
      }),
    });

    await createOrder(params(), deps);

    expect(persist.mock.calls[0]![0].items[0]!.unitPrice).toBe("5000.00");
  });

  it("un producto sin colores cargados sigue comprándose sin elegir color", async () => {
    const { deps, persist } = makeDeps({ dragon: makeProduct({ colors: [] }) });
    await createOrder(params(), deps);
    expect(persist.mock.calls[0]![0].items[0]!.unitPrice).toBe("1000.00");
  });

  it("rechaza un cupón inexistente", async () => {
    const { deps } = makeDeps({ dragon: makeProduct() });
    deps.getCoupon = async () => null;
    await expect(
      createOrder(params({ couponCode: "NOPE" }), deps),
    ).rejects.toMatchObject({ code: "INVALID_COUPON" });
  });

  // --- Envío (plata: entra al total que paga el cliente) -------------------

  it("retiro en el local: el total no lleva envío", async () => {
    const { deps, persist } = makeDeps({
      dragon: makeProduct({ price: 1000, effectivePrice: 1000 }),
    });
    await createOrder(params(), deps);
    const order = persist.mock.calls[0]![0].order;
    expect(order.shippingCost).toBe("0.00");
    expect(order.total).toBe("1000.00");
  });

  it("envío al barrio: suma el precio configurado al total", async () => {
    const { deps, persist } = makeDeps({
      dragon: makeProduct({ price: 1000, effectivePrice: 1000 }),
    });
    await createOrder(
      params({
        delivery: {
          type: "local",
          fullName: "Ada Lovelace",
          phone: "1122334455",
          zone: "San Lucas",
          street: "Los Lapachos 123",
        },
      }),
      deps,
    );
    const order = persist.mock.calls[0]![0].order;
    expect(order.subtotal).toBe("1000.00");
    expect(order.shippingCost).toBe("1000.00");
    expect(order.total).toBe("2000.00");
  });

  it("el precio del envío sale de la CONFIG, no de lo que mande el navegador", async () => {
    const { deps, persist } = makeDeps({
      dragon: makeProduct({ price: 1000, effectivePrice: 1000 }),
    });
    // El cliente elige "Centro" ($700 en la config). No hay forma de que mande
    // otro número: el schema solo acepta el NOMBRE del barrio.
    await createOrder(
      params({
        delivery: {
          type: "local",
          fullName: "Ada Lovelace",
          phone: "1122334455",
          zone: "Centro",
          street: "Los Lapachos 123",
        },
      }),
      deps,
    );
    expect(persist.mock.calls[0]![0].order.shippingCost).toBe("700.00");
  });

  it("un barrio que ya no existe rechaza el pedido (no cobra envío 0)", async () => {
    const { deps } = makeDeps({ dragon: makeProduct() });
    await expect(
      createOrder(
        params({
          delivery: {
            type: "local",
            fullName: "Ada Lovelace",
            phone: "1122334455",
            zone: "Barrio Fantasma",
            street: "Los Lapachos 123",
          },
        }),
        deps,
      ),
    ).rejects.toMatchObject({ code: "ZONE_NOT_FOUND" });
  });

  it("el cupón descuenta la mercadería, NUNCA el envío", async () => {
    const { deps, persist } = makeDeps({
      dragon: makeProduct({ price: 1000, effectivePrice: 1000 }),
    });
    deps.getCoupon = async () =>
      ({
        id: "c1",
        type: "percentage",
        value: "50",
        minPurchase: "0",
        maxUses: null,
        usedCount: 0,
        startsAt: null,
        expiresAt: null,
        isActive: true,
      }) as unknown as Awaited<ReturnType<typeof deps.getCoupon>>;
    await createOrder(
      params({
        couponCode: "MITAD",
        delivery: {
          type: "local",
          fullName: "Ada Lovelace",
          phone: "1122334455",
          zone: "San Lucas",
          street: "Los Lapachos 123",
        },
      }),
      deps,
    );
    const order = persist.mock.calls[0]![0].order;
    // 1000 - 500 (cupón) + 1000 (envío) = 1500. El envío NO se descuenta.
    expect(order.discountAmount).toBe("500.00");
    expect(order.shippingCost).toBe("1000.00");
    expect(order.total).toBe("1500.00");
  });

  it("la dirección guardada completa la ciudad desde la config", async () => {
    const { deps, persist } = makeDeps({ dragon: makeProduct() });
    await createOrder(
      params({
        delivery: {
          type: "local",
          fullName: "Ada Lovelace",
          phone: "1122334455",
          zone: "San Lucas",
          street: "Los Lapachos 123",
        },
      }),
      deps,
    );
    const addr = persist.mock.calls[0]![0].order.shippingAddress as Record<
      string,
      string
    >;
    expect(addr.city).toBe("Puerto Iguazú");
    expect(addr.zone).toBe("San Lucas");
    expect(addr.deliveryType).toBe("local");
  });
});

describe("chops con parches", () => {
  const chop = () =>
    makeProduct({
      colors: [],
      patches: { mode: "choice", prices: { "1": 2000, "2": 3500 } },
    });
  const line = (patches: string[] | null) => ({
    productId: "p1",
    slug: "dragon",
    variantId: null,
    patches,
    quantity: 1,
  });

  it("suma el precio de la cantidad de parches y lo dice en la línea", async () => {
    const { deps, persist } = makeDeps({ dragon: chop() });
    await createOrder(params({ items: [line(["Abajo", "Frente"])] }), deps);
    const item = persist.mock.calls[0]![0].items[0]!;
    expect(item.unitPrice).toBe("4500.00");
    expect(item.variantLabel).toBe("Parches: Frente, Abajo");
  });

  it("rechaza una cantidad sin precio y lugares que no existen", async () => {
    const { deps } = makeDeps({ dragon: chop() });
    await expect(
      createOrder(
        params({ items: [line(["Frente", "Abajo", "Derecha"])] }),
        deps,
      ),
    ).rejects.toMatchObject({ code: "INVALID_PATCHES" });
    await expect(
      createOrder(params({ items: [line(["Atrás"])] }), deps),
    ).rejects.toMatchObject({ code: "INVALID_PATCHES" });
  });

  it("parches incluidos: precio fijo y aviso en la línea", async () => {
    const { deps, persist } = makeDeps({
      dragon: makeProduct({ colors: [], patches: { mode: "included" } }),
    });
    await createOrder(params({ items: [line(null)] }), deps);
    const item = persist.mock.calls[0]![0].items[0]!;
    expect(item.unitPrice).toBe("1000.00");
    expect(item.variantLabel).toBe("Con los parches del diseño");
  });
});
