import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Toda tabla creada en una migración tiene que tener RLS: sin RLS se lee y
 * escribe con la anon key (auditoría 2026-11-30: filament_catalog y
 * manual_sale_items habían quedado abiertas).
 */
describe("RLS en todas las tablas", () => {
  it("cada CREATE TABLE tiene su ENABLE ROW LEVEL SECURITY", () => {
    const dir = join(__dirname, "migrations");
    const sql = readdirSync(dir)
      .filter((f) => f.endsWith(".sql"))
      .map((f) => readFileSync(join(dir, f), "utf8"))
      .join("\n");
    const created = [
      ...sql.matchAll(
        /CREATE TABLE (?:IF NOT EXISTS )?"?(?:public"?\."?)?(\w+)"?/gi,
      ),
    ].map((m) => m[1]!.toLowerCase());
    const withRls = new Set(
      [
        ...sql.matchAll(
          /ALTER TABLE (?:ONLY )?"?(?:public"?\."?)?(\w+)"? ENABLE ROW LEVEL SECURITY/gi,
        ),
      ].map((m) => m[1]!.toLowerCase()),
    );
    const missing = [...new Set(created)].filter((t) => !withRls.has(t));
    expect(missing).toEqual([]);
  });
});
