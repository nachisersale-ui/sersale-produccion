// Planilla para el depósito: cantidades exactas por kilaje con una casilla por
// unidad para ir tachando, y los días uno atrás del otro sin gastar hojas de más.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { launch, erroresReales } from "./lib/harness.mjs";
import { buildSeed } from "./lib/seed.mjs";

const pad = (n) => String(n).padStart(2, "0");
const reserva = (i, extra) => ({ fechaReserva: "2026-11-02", cliente: "Cliente " + pad(i), contacto: "", item: "LECHÓN", kg: 10, precioKg: 14500, sena: 0, fechaRetiro: "2026-12-24", obs: "", estado: "pendiente", creadoEn: `2026-11-02T10:00:${pad(i)}.000Z`, creadoPor: "nacho", ...extra });
const armar = (lista) => Object.fromEntries(lista.map((x, i) => ["r" + pad(i), reserva(i, x)]));

async function planilla(reservas, carpeta) {
  const seed = buildSeed();
  seed.reservas = armar(reservas);
  const h = await launch({ rol: "director", etiqueta: "rsv-plan", seed });
  try {
    await h.ir("pedidos.html");
    await h.page.getByText("Reservas fin de año").first().click();
    const boton = h.page.getByRole("button", { name: "🖨️ Planilla para el depósito" });
    await boton.waitFor();
    const [d] = await Promise.all([h.page.waitForEvent("download"), boton.click()]);
    const crudo = fs.readFileSync(await d.path());
    if (process.env.PDF_DIR) fs.writeFileSync(process.env.PDF_DIR + "/" + carpeta + ".pdf", crudo);
    assert.deepEqual(erroresReales(h.errores), []);
    const t = crudo.toString("latin1");
    return {
      t,
      hojas: (t.match(/\/Type\s*\/Page\b/g) || []).length,
      textos: [...t.matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)].map((m) => m[1].replace(/\\(.)/g, "$1")),
      // Casillas: cuadrados sin relleno ("x y ancho alto re" + S).
      casillas: [...t.matchAll(/[\d.-]+ [\d.-]+ ([\d.-]+) ([\d.-]+) re\s+S/g)].filter((m) => Math.abs(Math.abs(m[1]) - Math.abs(m[2])) < 0.01).length,
    };
  } finally {
    await h.close();
  }
}

test("planilla: dice cuántas unidades hay de cada kilaje y pone una casilla por unidad para tachar", async () => {
  const r = await planilla([
    { cantidad: 2, kg: 10, kgHasta: 12 },
    { kg: 10, kgHasta: 12, fechaRetiro: "2026-12-31" },
    { kg: 9 }, { kg: 9 },
    { item: "CORDERO", kg: 12.5, cantidad: 14 }, // más de las que entran en un renglón de casillas
  ], "kilajes");
  // Cantidad y kilaje van juntos: "3" + "de 10 a 12 kg" (suma los dos días y las dos unidades).
  const par = (kilaje) => r.textos[r.textos.indexOf("de " + kilaje) - 1];
  assert.equal(par("10 a 12 kg"), "3");
  assert.equal(par("9 kg"), "2");
  assert.equal(par("12,5 kg"), "14");
  assert.ok(r.textos.includes("5 unidades  \xb7  48 a 54 kg"), "total de lechón");
  // 3 + 2 + 14 para tachar stock, más una por cada una de las 5 reservas.
  assert.equal(r.casillas, 19 + 5);
  // Cada día repite las suyas.
  assert.ok(r.textos.some((x) => x.includes("LECH\xd3N: 2 de 9 kg, 2 de 10 a 12 kg")));
  assert.ok(r.textos.some((x) => x === "LECH\xd3N: 1 de 10 a 12 kg"));
});

test("planilla: una reserva sola en su día no gasta una hoja, y con muchas no se pierde ni se corta ninguna", async () => {
  // Ocho días de una reserva cada uno: antes, ocho hojas.
  const sueltas = await planilla(Array.from({ length: 8 }, (_, i) => ({ fechaRetiro: `2026-12-${20 + i}`, kg: 8 + i })), "sueltas");
  assert.equal(sueltas.hojas, 1);

  // Como en las fiestas: 46 reservas en cuatro días.
  const items = ["LECHÓN", "CORDERO", "COCHINILLO", "PERNIL"];
  const muchas = await planilla(Array.from({ length: 46 }, (_, i) => ({
    item: items[i % 7 < 4 ? 0 : i % 4], kg: 8 + (i % 6), kgHasta: i % 3 ? null : 10 + (i % 6), cantidad: i % 10 === 0 ? 2 : null,
    fechaRetiro: ["2026-12-23", "2026-12-24", "2026-12-24", "2026-12-31", ""][i % 5], sucursal: i % 4 ? "patricios" : "caballito", obs: i % 5 ? "" : "Abierto al medio, retira el hermano a la tarde",
  })), "muchas");
  assert.ok(muchas.hojas <= 2, "hojas: " + muchas.hojas);
  for (let i = 0; i < 46; i++) assert.equal(muchas.textos.filter((x) => x === "Cliente " + pad(i)).length, 1, "Cliente " + pad(i));
  // Las observaciones largas se leen enteras, y ningún renglón corta entre la cantidad y los kilos.
  assert.ok(muchas.textos.some((x) => /tarde$/.test(x)));
  assert.ok(!muchas.textos.some((x) => /\bde$|\d$/.test(x) && x.includes("|")));
  assert.ok(muchas.textos.includes("Hoja 1 de " + muchas.hojas));
  // Nada por debajo del borde de la hoja (A4 = 841,89 pt de alto; en PDF, y cuenta desde abajo).
  const ys = [...muchas.t.matchAll(/([\d.-]+) ([\d.-]+) Td/g)].map((m) => Number(m[2]));
  assert.ok(Math.min(...ys) > 12, "lo más bajo: " + Math.min(...ys));
});
