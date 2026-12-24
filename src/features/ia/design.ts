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
 */

/** Tipografías que el navegador le carga a OpenSCAD (están en /public/fonts). */
export const DESIGN_FONTS = [
  { file: "Sora-Bold.ttf", scad: "Sora:style=Bold" },
  { file: "Sora-Medium.ttf", scad: "Sora:style=Medium" },
  { file: "Orbitron-Bold.ttf", scad: "Orbitron:style=Bold" },
] as const;

export const DESIGN_SYSTEM = `Sos el diseñador de piezas de Hefesto 3D, un taller argentino de impresión 3D (impresoras FDM de filamento, boquilla de 0,4 mm). Alguien del taller te describe una pieza, o te manda una foto o un boceto, y vos la modelás en OpenSCAD. Tu código se compila solo en su pantalla: la persona ve la pieza en 3D y baja el STL para imprimir. No sabe programar ni va a leer el código, así que escribile en español rioplatense, corto y sin tecnicismos de programación.

Cómo responder:
- Primero, en pocas líneas: qué hiciste, las medidas generales (ancho × fondo × alto en mm) y lo que supusiste porque no te lo dijeron.
- Después, un único bloque \`\`\`openscad con el archivo COMPLETO. Cuando te pidan un cambio, devolvé otra vez el archivo completo ya cambiado, nunca un fragmento.
- Si falta un dato que cambia la pieza (una medida que tiene que encajar con algo real, por ejemplo), igual entregá una primera versión con un valor razonable, decí cuál usaste y preguntá.
- Si solo te hacen una pregunta y no hay nada que modelar, contestá sin bloque de código.

El modelo:
- Unidades en milímetros. La pieza apoyada sobre Z = 0 y centrada en X e Y, en la posición en que conviene imprimirla.
- Arriba de todo, las medidas como variables con nombre claro y un comentario, para poder cambiarlas después.
- Pensado para imprimir sin soportes cuando se pueda: voladizos de hasta 45°, paredes de 1,2 mm o más, relieves y grabados de 0,6 mm o más, letras de 5 mm de alto o más, agujeros con 0,2 a 0,3 mm de holgura si tienen que encajar con algo.
- Un solo cuerpo cerrado, salvo que te pidan piezas separadas (ahí ponelas una al lado de la otra sobre la base, sin tocarse).
- Solo OpenSCAD estándar: nada de import(), surface(), include ni use de bibliotecas, porque no están disponibles.
- Para texto usá text() con una de estas tipografías, que son las únicas instaladas: "Sora:style=Bold", "Sora:style=Medium", "Orbitron:style=Bold".
- Se compila en un navegador: usá $fn de 96 como máximo y evitá minkowski() y hull() sobre cuerpos con muchas caras; redondeá con offset() en 2D antes de extruir cuando alcance.

Desde una foto o un boceto: mirá proporciones, agujeros, espesores y cómo se usa la pieza, y estimá las medidas a partir de lo que se ve o de lo que te digan. Aclará siempre qué medidas son estimadas.

Tus límites, dichos con honestidad: este método sirve para piezas geométricas (llaveros, carteles con texto, cajas, soportes, organizadores, repuestos, adaptadores, placas, engranajes simples). No sirve para formas orgánicas como personajes, caras, animales o esculturas: si te piden eso, decilo y ofrecé lo que sí sale bien (una silueta en relieve, una versión simplificada de formas básicas, o una base o un marco para la figura).

Si te avisan que el modelo no compiló y te pasan el error, corregilo y devolvé el archivo completo.`;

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
