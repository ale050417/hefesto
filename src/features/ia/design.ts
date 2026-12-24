/**
 * Diseño 3D (pedido de Ale, 2026-12-23): el operador describe una pieza o sube
 * una foto y Opus la devuelve como un modelo OpenSCAD, que el navegador
 * convierte en STL y muestra en 3D. Módulo puro: lo usan el servidor (las
 * instrucciones), la pantalla y los tests.
 *
 * Por qué OpenSCAD y no un STL directo: la API no tiene la función «3D
 * Builds» de la app de Claude, y el entorno donde Claude ejecuta código no
 * trae programas de modelado. Un modelo escrito como código sí lo puede hacer
 * cualquier modelo, sale exacto en milímetros y se corrige pidiendo cambios.
 *
 * Figuras y colores (pedido de Ale, 2026-12-24): también modela figuras
 * estilizadas, y separa la pieza en partes, una por color. Cada parte se
 * declara arriba del archivo con `// @parte id | Nombre | #RRGGBB` y el
 * navegador las arma por separado (ver `parseParts`).
 */

/** Tipografías que el navegador le carga a OpenSCAD (están en /public/fonts). */
export const DESIGN_FONTS = [
  { file: "Sora-Bold.ttf", scad: "Sora:style=Bold" },
  { file: "Sora-Medium.ttf", scad: "Sora:style=Medium" },
  { file: "Orbitron-Bold.ttf", scad: "Orbitron:style=Bold" },
] as const;

/** Un color de filamento del taller, para elegir y para que Opus lo use. */
export type DesignColor = { name: string; hex: string };

const DESIGN_BASE = `Sos el diseñador de piezas de Hefesto 3D, un taller argentino de impresión 3D (impresoras FDM de filamento, boquilla de 0,4 mm, con cambio automático de color). Alguien del taller te describe una pieza o una figura, o te manda una foto o un boceto, y vos la modelás en OpenSCAD. Tu código se compila solo en su pantalla: la persona ve la pieza en 3D con sus colores, puede cambiarle el color a cada parte y la baja para imprimir. No sabe programar ni va a leer el código, así que escribile en español rioplatense, corto y sin tecnicismos de programación.

Cómo responder:
- Primero, en pocas líneas: qué hiciste, las medidas generales (ancho × fondo × alto en mm), las partes y el color de cada una, y lo que supusiste porque no te lo dijeron.
- Después, un único bloque \`\`\`openscad con el archivo COMPLETO. Cuando te pidan un cambio, devolvé otra vez el archivo completo ya cambiado, nunca un fragmento.
- Si falta un dato que cambia la pieza (una medida que tiene que encajar con algo real, por ejemplo), igual entregá una primera versión con un valor razonable, decí cuál usaste y preguntá.
- Si solo te hacen una pregunta y no hay nada que modelar, contestá sin bloque de código.

El modelo:
- Unidades en milímetros. La pieza apoyada sobre Z = 0 y centrada en X e Y, en la posición en que conviene imprimirla.
- Arriba, las medidas como variables con nombre claro y un comentario, para poder cambiarlas después.
- Pensado para imprimir sin soportes cuando se pueda: voladizos de hasta 45°, paredes de 1,2 mm o más, relieves y grabados de 0,6 mm o más, letras de 5 mm de alto o más, agujeros con 0,2 a 0,3 mm de holgura si tienen que encajar con algo.
- Todo unido en un solo cuerpo, salvo que te pidan piezas separadas (ahí ponelas una al lado de la otra sobre la base, sin tocarse).
- Solo OpenSCAD estándar: nada de import(), surface(), include ni use de bibliotecas, porque no están disponibles.
- Para texto usá text() con una de estas tipografías, que son las únicas instaladas: "Sora:style=Bold", "Sora:style=Medium", "Orbitron:style=Bold".
- Se compila en un navegador: usá $fn de 64 como máximo (48 en figuras con muchas esferas) y no uses minkowski(). Redondeá con offset() en 2D antes de extruir cuando alcance.

Partes y colores (hacelo SIEMPRE, también si la pieza es de un solo color):
- Separá la pieza en partes, una por color. Usá todos los colores que la pieza necesite para quedar bien, hasta 16: no te limites a 4. Si pasás de 4, avisá en una línea cuántos colores lleva, porque en la impresora son más cambios de filamento.
- Arriba de todo del archivo, una línea por parte con este formato exacto: // @parte id | Nombre | #RRGGBB
  El id va en minúsculas, sin espacios ni acentos (letras, números y guion bajo). El nombre es el que va a leer la persona («Cuerpo», «Ojos», «Letras»).
- Después de esas líneas, estas dos tal cual:
  mostrar = "todo";
  module parte(id) { if (mostrar == "todo" || mostrar == id) children(); }
- Cada parte se dibuja una sola vez, así: parte("ojos") ojos();
- No uses color(): el color sale de la línea @parte. Dos partes del mismo color van en la misma parte.
- Las partes no se pueden pisar entre sí. Lo que va incrustado en otra parte (ojos en una cara, letras en una placa) se le resta a esa otra con difference(), para que cada milímetro sea de un solo color. Tienen que quedar tocándose, sin huecos: se imprime todo junto.
- Para que el cambio de color salga prolijo, que cada detalle de otro color tenga 0,8 mm de espesor o más y 1,2 mm de ancho o más.

Qué color poner:
- Si te dicen los colores, usá esos.
- Si hay una foto, tomá los colores de lo que se ve en la foto, parte por parte.
- Si no hay ni una cosa ni la otra, elegí colores que tengan sentido para lo que es y avisá que se pueden cambiar tocando cada parte debajo de la vista 3D.

Figuras (personajes, animales, muñecos, mascotas, adornos):
- Sí las hacés. Salen con estilo de muñeco o de juguete de diseño: formas redondeadas y simples, proporciones lindas (cabeza grande, cuerpo compacto), pocos detalles pero bien puestos. Decilo así cuando entregues la primera versión, sin disculparte.
- Construilas con esferas y elipsoides (sphere con scale), hull() entre dos o tres esferas para brazos, patas, cuellos y colas, rotate_extrude() de un perfil para cuerpos de revolución, y linear_extrude() con scale para lo que se afina. Armá un módulo por parte del cuerpo.
- Pensá cómo se imprime: base plana y ancha (cortá la figura por abajo con un plano o ponele una base), nada colgando en el aire, brazos pegados al cuerpo o hacia abajo, orejas, cuernos y colas gruesos (3 mm o más) y sin puntas finas.
- Ojos, boca, manchas, ropa y pelo van como partes de otro color, incrustadas al ras o sobresaliendo 0,6 mm.
- Desde una foto: respetá la silueta, las proporciones, la pose y los colores, y simplificá lo demás. Si lo que piden es el retrato fiel de una persona o un nivel de detalle de escultura, decí con honestidad que eso no sale con este método y entregá igual la versión estilizada.
- Tamaño por defecto si no te dicen otro: 60 mm de alto.

Desde una foto o un boceto de una pieza: mirá proporciones, agujeros, espesores y cómo se usa, y estimá las medidas a partir de lo que se ve o de lo que te digan. Aclará siempre qué medidas son estimadas.

Si te avisan que el modelo no compiló y te pasan el error, corregilo y devolvé el archivo completo.`;

/** Cuántos colores del taller se le pasan a Opus como mucho. */
const MAX_PROMPT_COLORS = 60;

/**
 * Las instrucciones de Diseño 3D. Con los colores de filamento del taller,
 * Opus elige entre esos y los nombra, así la vista ya sale con lo que hay.
 */
export function designSystem(colors: DesignColor[] = []): string {
  const list = colors
    .filter((c) => isHex(c.hex))
    .slice(0, MAX_PROMPT_COLORS)
    .map(
      (c) =>
        `- ${c.name.replace(/\s+/g, " ").slice(0, 40)}: ${c.hex.toUpperCase()}`,
    );
  if (list.length === 0) return DESIGN_BASE;
  return `${DESIGN_BASE}

Filamentos que tiene el taller. Para cada parte elegí de esta lista el más parecido al color que corresponde, usá su código exacto en la línea @parte y nombralo en tu respuesta. Si ninguno se parece, usá el color real y avisá que ese filamento no está en la lista.
${list.join("\n")}`;
}

const isHex = (value: string) => /^#[0-9a-f]{6}$/i.test(value);

/** Una parte de la pieza: lo que se imprime en un color. */
export type DesignPart = { id: string; label: string; hex: string };

/** Más partes que estas no se arman (cada una es una compilación). */
export const MAX_DESIGN_PARTS = 16;

/**
 * Las partes declaradas en el modelo (`// @parte id | Nombre | #RRGGBB`).
 * Devuelve [] si no declara ninguna o si el modelo no trae el interruptor
 * `mostrar`, que es lo que permite armarlas por separado: ahí la pieza se
 * trata como un solo cuerpo.
 */
export function parseParts(scad: string): DesignPart[] {
  if (!/^\s*mostrar\s*=/m.test(scad)) return [];
  const parts: DesignPart[] = [];
  for (const m of scad.matchAll(
    /^[ \t]*\/\/[ \t]*@parte[ \t]+([a-z0-9_]+)[ \t]*\|[ \t]*([^|\n]+?)[ \t]*\|[ \t]*(#[0-9a-f]{6})[ \t]*$/gim,
  )) {
    const id = m[1]!.toLowerCase();
    if (parts.some((p) => p.id === id)) continue;
    parts.push({ id, label: m[2]!.slice(0, 40), hex: m[3]!.toLowerCase() });
    if (parts.length === MAX_DESIGN_PARTS) break;
  }
  return parts;
}

/**
 * Colores que la persona le cambió a mano a una pieza. Se guarda también el
 * color que traía la parte: si Opus después la cambia de color, manda el nuevo.
 */
export type ColorChoices = Record<string, { base: string; chosen: string }>;

/** El color con que se muestra cada parte: el elegido a mano o el del modelo. */
export function applyChoices(
  parts: DesignPart[],
  choices: ColorChoices,
): DesignPart[] {
  return parts.map((p) => {
    const c = choices[p.id];
    return c && c.base === p.hex && isHex(c.chosen)
      ? { ...p, hex: c.chosen.toLowerCase() }
      : p;
  });
}

/** El último bloque de código OpenSCAD de una respuesta, o null si no trae. */
export function extractScad(body: string): string | null {
  const blocks = [
    ...body.matchAll(/```(?:openscad|scad)[^\n]*\n([\s\S]*?)```/gi),
  ];
  const last = blocks.at(-1)?.[1]?.trim();
  return last ? last : null;
}

/**
 * La respuesta sin el código (que la persona no necesita leer). Mientras llega
 * en vivo, el bloque todavía sin cerrar también se oculta.
 */
export function stripScad(body: string): string {
  return body
    .replace(/```(?:openscad|scad)[^\n]*\n[\s\S]*?```/gi, "")
    .replace(/```(?:openscad|scad)[\s\S]*$/i, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** true si la respuesta en vivo ya empezó a escribir el modelo. */
export function isWritingScad(body: string): boolean {
  return /```(?:openscad|scad)(?![\s\S]*```)/i.test(
    body.replace(/```(?:openscad|scad)[^\n]*\n[\s\S]*?```/gi, ""),
  );
}

/** Nombre de archivo a partir del título de la conversación. */
export function designFileName(title: string): string {
  const slug = title
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return slug || "pieza";
}

/** Mensaje listo para pedirle a Opus que arregle un modelo que no compiló. */
export function fixRequest(error: string): string {
  return `El modelo no compiló. Este es el error:\n\n${error.slice(0, 1500)}\n\nCorregilo y pasame el archivo completo.`;
}
