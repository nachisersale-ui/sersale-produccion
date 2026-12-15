// Reservas: cuántas unidades hay reservadas de cada kilaje, por producto
// ("LECHÓN: 2 de 9 kg, 3 de 10 a 12 kg"), para saber cuántas hay que conseguir.
import test from "node:test";
import assert from "node:assert/strict";
import { launch, erroresReales } from "./lib/harness.mjs";
import { buildSeed } from "./lib/seed.mjs";

let n = 0;
function reserva(extra) {
  n += 1;
  return { fechaReserva: "2026-11-02", cliente: "Cliente " + n, contacto: "", item: "LECHÓN", kg: 10, precioKg: 14500, sena: 0, fechaRetiro: "2026-12-24", obs: "", estado: "pendiente", creadoEn: `2026-11-02T10:00:${String(n).padStart(2, "0")}.000Z`, creadoPor: "nacho", ...extra };
}
const RESERVAS = {
  a: reserva({ cantidad: 2, kg: 10, kgHasta: 12 }),
  b: reserva({ kg: 9 }),
  c: reserva({ item: "lechon", kg: 10, kgHasta: 12, fechaRetiro: "2026-12-31", sucursal: "caballito" }),
  d: reserva({ kg: 9, kgHasta: null }),
  e: reserva({ kg: 10 }),
  f: reserva({ item: "CORDERO", kg: 12.5 }),
  g: reserva({ kg: 9, estado: "entregada" }), // ya se entregó: no se cuenta
};
const kilajes = (p, item) => p.locator(`[data-rsv-kilajes="${item}"] [data-rsv-kilaje]`).allInnerTexts();

test("kilajes: por producto y en la lista se ve cuántos hay reservados de cada kilaje, sin los entregados y respetando la sucursal", async () => {
  const seed = buildSeed();
  seed.reservas = JSON.parse(JSON.stringify(RESERVAS));
  const h = await launch({ rol: "director", etiqueta: "rsv-kil", seed });
  const p = h.page;
  try {
    await h.ir("pedidos.html");
    await p.getByText("Reservas fin de año").first().click();
    await p.getByRole("tab", { name: "Por producto" }).click();
    await p.locator('[data-rsv-kilajes="LECHÓN"]').waitFor();
    const LECHON = ["2 de 9 kg", "1 de 10 kg", "3 de 10 a 12 kg"];
    assert.deepEqual(await kilajes(p, "LECHÓN"), LECHON, "del más chico al más grande; las 2 unidades cuentan 2");
    assert.deepEqual(await kilajes(p, "CORDERO"), ["1 de 12,5 kg"]);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "entra en el ancho del teléfono");
    if (process.env.FOTO) await p.screenshot({ path: process.env.FOTO });

    // Lo mismo en el resumen de la Lista.
    await p.getByRole("tab", { name: "Lista" }).click();
    await p.locator('[data-rsv-kilajes="LECHÓN"]').waitFor();
    assert.deepEqual(await kilajes(p, "LECHÓN"), LECHON);

    // Una sucursal sola.
    await p.getByRole("button", { name: /^Caballito/ }).first().click();
    await p.waitForFunction(() => document.querySelectorAll('[data-rsv-kilajes="LECHÓN"] [data-rsv-kilaje]').length === 1);
    assert.deepEqual(await kilajes(p, "LECHÓN"), ["1 de 10 a 12 kg"]);
    assert.deepEqual(erroresReales(h.errores), []);
  } finally {
    await h.close();
  }
});
