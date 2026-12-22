import { describe, expect, it } from "vitest";
import { RELEASES, pendingSteps, type Release } from "./releases";

const all = () => true;
const releases: Release[] = [
  { id: "3", steps: [{ title: "c", body: "" }] },
  {
    id: "2",
    steps: [{ title: "b", body: "", perm: ["consultas", "editar"] }],
  },
  { id: "1", steps: [{ title: "a", body: "" }] },
];
const titles = (seen: string | null, can = all as (m: string) => boolean) =>
  pendingSteps(releases, seen, can).map((s) => s.title);

describe("pendingSteps", () => {
  it("la primera vez muestra solo la última guía", () => {
    expect(titles(null)).toEqual(["c"]);
  });
  it("después, todo lo que se perdió; al día, nada", () => {
    expect(titles("1")).toEqual(["c", "b"]);
    expect(titles("3")).toEqual([]);
  });
  it("no muestra lo que la persona no puede usar", () => {
    expect(titles("1", () => false)).toEqual(["c"]);
  });
  it("los ids no se repiten", () => {
    expect(new Set(RELEASES.map((r) => r.id)).size).toBe(RELEASES.length);
  });
});
