/** Redondea a centavos (evita 0.1 + 0.2 = 0.30000000000000004). */
export const round2 = (n: number): number =>
  Math.round((n + Number.EPSILON) * 100) / 100;
