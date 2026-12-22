import { describe, expect, it } from "vitest";
import { buildReminders, reminderBody, reminderEmail } from "./reminder";

const NOW = new Date("2026-12-21T12:00:00.000Z").getTime();
const item = (title: string, hours: number, customerName = "Laura") => ({
  title,
  customerName,
  since: new Date(NOW - hours * 3_600_000),
});

describe("buildReminders", () => {
  it("no avisa nada antes de un día", () => {
    expect(
      buildReminders({ quotes: [item("Chop", 23)], orders: [] }, NOW),
    ).toEqual([]);
  });

  it("separa presupuestos de pedidos, del más viejo al más nuevo", () => {
    const r = buildReminders(
      {
        quotes: [item("Llavero", 24)],
        orders: [item("Chop", 30), item("Trofeo", 80), item("Nuevo", 2)],
      },
      NOW,
    );
    expect(r).toEqual([
      {
        title: "Te estás tardando mucho con un presupuesto",
        lines: ["Llavero de Laura: hace 1 día"],
        link: "/admin/consultas",
      },
      {
        title: "Te estás tardando mucho en terminar 2 pedidos",
        lines: ["Trofeo de Laura: hace 3 días", "Chop de Laura: hace 1 día"],
        link: "/admin/produccion",
      },
    ]);
  });

  it("la notificación resume; el correo lleva todo y escapa el texto", () => {
    const [r] = buildReminders(
      {
        quotes: [1, 2, 3, 4, 5].map((n) => item(`<b>P${n}</b>`, 24 * n)),
        orders: [],
      },
      NOW,
    );
    expect(reminderBody(r!)).toMatch(/ · y 2 más$/);
    const mail = reminderEmail([r!], "https://hefesto.test");
    expect(mail.html.match(/<li>/g)).toHaveLength(5);
    expect(mail.html).not.toContain("<b>P1");
    expect(mail.html).toContain("https://hefesto.test/admin/consultas");
  });
});
