/**
 * Destino interno seguro para `?redirect=` / `?next=`. Solo rutas del mismo
 * sitio: "//evil.com" o "/\evil.com" empiezan con "/" pero el navegador los
 * trata como otro dominio (redirección abierta → phishing).
 */
export function safeInternalPath(
  value: string | null | undefined,
  fallback = "/",
): string {
  if (typeof value !== "string" || !value.startsWith("/")) return fallback;
  if (value.startsWith("//") || value.startsWith("/\\")) return fallback;
  // Caracteres de control (tab, salto) que algunos navegadores ignoran.
  if (/[\u0000-\u001f\u007f]/.test(value)) return fallback;
  return value;
}
