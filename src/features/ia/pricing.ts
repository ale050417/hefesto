import { dayKeyAr } from "@/lib/date-ar";

/**
 * Modelos, esfuerzos, precios y cuentas del saldo del asistente IA. Módulo
 * puro (sin base ni red): lo usan el servidor, la pantalla y los tests.
 *
 * Precios de la API de Anthropic en dólares por millón de tokens, tomados de
 * platform.claude.com/docs/en/about-claude/pricing el 2026-12-05. Si Anthropic
 * los cambia hay que actualizarlos acá: el saldo que ve el operador sale de
 * esta tabla, no de la factura.
 */

export const IA_MODELS = [
  {
    id: "claude-sonnet-5-5",
    label: "Sonnet 5.5",
    hint: "Rápido y barato. Para casi todo.",
  },
  {
    id: "claude-opus-5-5",
    label: "Opus 5.5",
    hint: "El más capaz. Cuesta el doble.",
  },
] as const;
export type IaModel = (typeof IA_MODELS)[number]["id"];
export const IA_MODEL_IDS = IA_MODELS.map((m) => m.id) as [
  IaModel,
  ...IaModel[],
];

export const IA_EFFORTS = [
  { id: "low", label: "Bajo" },
  { id: "medium", label: "Medio" },
  { id: "high", label: "Alto" },
  { id: "xhigh", label: "Muy alto" },
  { id: "max", label: "Máximo" },
] as const;
export type IaEffort = (typeof IA_EFFORTS)[number]["id"];
export const IA_EFFORT_IDS = IA_EFFORTS.map((e) => e.id) as [
  IaEffort,
  ...IaEffort[],
];

export const DEFAULT_MODEL: IaModel = "claude-sonnet-5-5";

/**
 * Tipos de conversación: el asistente de siempre y la sección «Diseño 3D»
 * (pedido de Ale, 2026-12-23), que siempre usa Opus 5.6.
 */
export const IA_KINDS = ["chat", "design3d"] as const;
export type IaKind = (typeof IA_KINDS)[number];
export const DESIGN_MODEL = "claude-opus-5-6";
export const DESIGN_MODEL_LABEL = "Opus 5.6";
export const DESIGN_DEFAULT_EFFORT: IaEffort = "high";
export const DEFAULT_EFFORT: IaEffort = "medium";

type Price = { input: number; output: number; cacheRead: number };

const PRICES: Record<string, Price> = {
  "claude-opus-5-6": { input: 4, output: 20, cacheRead: 0.2 },
  "claude-sonnet-5-6": { input: 2, output: 10, cacheRead: 0.1 },
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1 },
  // Modelos a los que la API puede derivar un pedido que el elegido rechazó.
  "claude-opus-5": { input: 5, output: 25, cacheRead: 0.5 },
  "claude-opus-4-8": { input: 5, output: 25, cacheRead: 0.5 },
  "claude-sonnet-5": { input: 2, output: 10, cacheRead: 0.2 },
};
/** Modelo que no está en la tabla: se cobra al precio más caro conocido. */
const FALLBACK_PRICE: Price = { input: 5, output: 25, cacheRead: 0.5 };
/** Guardar en caché (5 minutos) cuesta 1,25 veces la entrada normal. */
const CACHE_WRITE_FACTOR = 1.25;
/** Búsqueda web: USD 10 cada 1.000 búsquedas. */
const WEB_SEARCH_USD = 0.01;

export function priceOf(model: string): Price {
  return PRICES[model] ?? FALLBACK_PRICE;
}

/** Los campos de `usage` de la API que hacen al costo. */
export type UsageLike = {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  server_tool_use?: { web_search_requests?: number | null } | null;
  /** Un intento por modelo cuando la API derivó el pedido a otro modelo. */
  iterations?: Array<{
    model?: string | null;
    input_tokens?: number | null;
    output_tokens?: number | null;
    cache_creation_input_tokens?: number | null;
    cache_read_input_tokens?: number | null;
  }> | null;
};

export type UsageTotals = {
  inputTokens: number;
  outputTokens: number;
  cacheWriteTokens: number;
  cacheReadTokens: number;
  webSearches: number;
  costUsd: number;
};

export const ZERO_USAGE: UsageTotals = {
  inputTokens: 0,
  outputTokens: 0,
  cacheWriteTokens: 0,
  cacheReadTokens: 0,
  webSearches: 0,
  costUsd: 0,
};

function tokensCost(
  model: string,
  u: {
    input_tokens?: number | null;
    output_tokens?: number | null;
    cache_creation_input_tokens?: number | null;
    cache_read_input_tokens?: number | null;
  },
): Omit<UsageTotals, "webSearches"> {
  const p = priceOf(model);
  const inputTokens = u.input_tokens ?? 0;
  const outputTokens = u.output_tokens ?? 0;
  const cacheWriteTokens = u.cache_creation_input_tokens ?? 0;
  const cacheReadTokens = u.cache_read_input_tokens ?? 0;
  const costUsd =
    (inputTokens * p.input +
      outputTokens * p.output +
      cacheWriteTokens * p.input * CACHE_WRITE_FACTOR +
      cacheReadTokens * p.cacheRead) /
    1_000_000;
  return {
    inputTokens,
    outputTokens,
    cacheWriteTokens,
    cacheReadTokens,
    costUsd,
  };
}

/**
 * Cuánto costó una respuesta. Si la API derivó el pedido a otro modelo,
 * `usage.iterations` trae un intento por modelo y cada uno se cobra a su
 * precio; el `usage` de arriba describe solo el último intento.
 */
export function costOfResponse(model: string, usage: UsageLike): UsageTotals {
  const attempts =
    usage.iterations && usage.iterations.length > 0
      ? usage.iterations.map((it) => tokensCost(it.model ?? model, it))
      : [tokensCost(model, usage)];
  const webSearches = usage.server_tool_use?.web_search_requests ?? 0;
  const total = attempts.reduce(
    (acc, a) => ({
      inputTokens: acc.inputTokens + a.inputTokens,
      outputTokens: acc.outputTokens + a.outputTokens,
      cacheWriteTokens: acc.cacheWriteTokens + a.cacheWriteTokens,
      cacheReadTokens: acc.cacheReadTokens + a.cacheReadTokens,
      costUsd: acc.costUsd + a.costUsd,
    }),
    { ...ZERO_USAGE },
  );
  return {
    ...total,
    webSearches,
    costUsd: total.costUsd + webSearches * WEB_SEARCH_USD,
  };
}

export function addUsage(a: UsageTotals, b: UsageTotals): UsageTotals {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cacheWriteTokens: a.cacheWriteTokens + b.cacheWriteTokens,
    cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
    webSearches: a.webSearches + b.webSearches,
    costUsd: a.costUsd + b.costUsd,
  };
}

/**
 * Tope de tokens de salida de una respuesta según el saldo que queda: así una
 * sola respuesta no se puede pasar del saldo por más que unos centavos.
 */
export function maxTokensFor(model: string, availableUsd: number): number {
  const affordable = Math.floor((availableUsd / priceOf(model).output) * 1e6);
  return Math.max(1024, Math.min(64_000, affordable));
}

/* ---------- El mes del saldo ---------- */

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * Día ("AAAA-MM-DD", hora de Argentina) en que arrancó el mes de saldo en
 * curso: el último día `renewalDay` que ya pasó o es hoy.
 */
export function periodStartKey(renewalDay: number, now: Date = new Date()) {
  const [y, m, d] = dayKeyAr(now).split("-").map(Number) as [
    number,
    number,
    number,
  ];
  if (d >= renewalDay) return `${y}-${pad(m)}-${pad(renewalDay)}`;
  return m === 1
    ? `${y - 1}-12-${pad(renewalDay)}`
    : `${y}-${pad(m - 1)}-${pad(renewalDay)}`;
}

/** Día en que se renueva el saldo (el arranque del mes que viene). */
export function nextRenewalKey(renewalDay: number, now: Date = new Date()) {
  const [y, m] = periodStartKey(renewalDay, now).split("-").map(Number) as [
    number,
    number,
  ];
  return m === 12
    ? `${y + 1}-01-${pad(renewalDay)}`
    : `${y}-${pad(m + 1)}-${pad(renewalDay)}`;
}

/** Medianoche de Argentina de un día "AAAA-MM-DD". */
export function keyToDate(key: string): Date {
  return new Date(`${key}T00:00:00-03:00`);
}

export type BudgetStatus = {
  /** Saldo del mes (lo fijo). */
  limitUsd: number;
  /** Lo que el dueño sumó a mano este mes. */
  topupUsd: number;
  spentUsd: number;
  availableUsd: number;
  /** "AAAA-MM-DD" */
  periodStart: string;
  renewsOn: string;
};

export function budgetStatus(
  budget: {
    limitUsd: number;
    renewalDay: number;
    topupUsd: number;
    topupPeriod: string | null;
  },
  spentUsd: number,
  now: Date = new Date(),
): BudgetStatus {
  const periodStart = periodStartKey(budget.renewalDay, now);
  const topupUsd = budget.topupPeriod === periodStart ? budget.topupUsd : 0;
  return {
    limitUsd: budget.limitUsd,
    topupUsd,
    spentUsd,
    availableUsd: Math.max(0, budget.limitUsd + topupUsd - spentUsd),
    periodStart,
    renewsOn: nextRenewalKey(budget.renewalDay, now),
  };
}
