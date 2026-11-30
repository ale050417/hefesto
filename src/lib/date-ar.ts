/**
 * Fechas en hora de ARGENTINA. El servidor (Vercel) corre en UTC: con
 * `toISOString()` una venta cargada después de las 21:00 quedaba con la fecha
 * de mañana. Módulo puro: sirve en cliente y servidor.
 */
export const AR_TIME_ZONE = "America/Argentina/Buenos_Aires";

const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: AR_TIME_ZONE });

/** Día "YYYY-MM-DD" de esa fecha en Argentina (hoy si no se pasa). */
export function dayKeyAr(date: Date = new Date()): string {
  return dayFmt.format(date);
}

const DAY_MS = 86_400_000;

/**
 * Medianoche (hora de Argentina) de hace `daysBack` días. Argentina no tiene
 * horario de verano: el offset es -03:00 fijo.
 */
export function startOfDayAr(daysBack = 0, now: Date = new Date()): Date {
  const key = dayKeyAr(new Date(now.getTime() - daysBack * DAY_MS));
  return new Date(`${key}T00:00:00-03:00`);
}

/** Primer día del mes (hora de Argentina) de esa fecha, a medianoche. */
export function startOfMonthAr(now: Date = new Date()): Date {
  return new Date(`${dayKeyAr(now).slice(0, 7)}-01T00:00:00-03:00`);
}

/** Primer día del mes siguiente (hora de Argentina). */
export function startOfNextMonthAr(now: Date = new Date()): Date {
  const [y, m] = dayKeyAr(now).split("-").map(Number) as [number, number];
  const ny = m === 12 ? y + 1 : y;
  const nm = m === 12 ? 1 : m + 1;
  return new Date(`${ny}-${String(nm).padStart(2, "0")}-01T00:00:00-03:00`);
}
