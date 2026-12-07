import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { cn } from "./utils";

/**
 * Clases pegadas (2026-12-06): con un template como
 *   className={`admin-shell${abierto ? " nav-collapsed" : ""}`}
 * el formateador (prettier-plugin-tailwindcss) le borra el espacio inicial a
 * " nav-collapsed" y queda "admin-shellnav-collapsed": la clase nunca aplica.
 * Así estuvieron rotos desde julio el botón de menú del panel, la conversación
 * elegida en A medida y el ícono/color elegido en Categorías. Se usa cn().
 */
const SRC = path.resolve(__dirname, "..");
const GLUED =
  /className=\{`[^`]*[A-Za-z0-9_-]\$\{[^}]*\?[^}]*["'][A-Za-z][^"']*["'][^}]*\}/;

function tsxFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return tsxFiles(full);
    return name.endsWith(".tsx") ? [full] : [];
  });
}

describe("clases de CSS", () => {
  it("ningún className pega una clase condicional a otra sin espacio", () => {
    const found: string[] = [];
    for (const file of tsxFiles(SRC)) {
      readFileSync(file, "utf8")
        .split("\n")
        .forEach((line, i) => {
          if (GLUED.test(line)) {
            found.push(`${path.relative(SRC, file)}:${i + 1}: ${line.trim()}`);
          }
        });
    }
    expect(found).toEqual([]);
  });

  it("cn() separa las clases como corresponde", () => {
    expect(cn("admin-shell", true && "nav-collapsed")).toBe(
      "admin-shell nav-collapsed",
    );
    expect(cn("admin-shell", false && "nav-collapsed")).toBe("admin-shell");
    expect(cn("icon-pick", "on")).toBe("icon-pick on");
  });

  it("el detector reconoce el error y deja pasar lo que está bien", () => {
    expect(
      GLUED.test('className={`admin-shell${c ? "nav-collapsed" : ""}`}'),
    ).toBe(true);
    expect(GLUED.test('className={`icon-pick${a === b ? "on" : ""}`}')).toBe(
      true,
    );
    expect(GLUED.test("className={`tl-item tl-${state}`}")).toBe(false);
    expect(
      GLUED.test('className={cn("admin-shell", c && "nav-collapsed")}'),
    ).toBe(false);
  });
});
