// Reservas: entrega con remito. Se carga el peso real de lo que se lleva, se
// calcula el importe final, se descuenta la seña, la reserva queda entregada y
// sale un remito en PDF. Desde una reserva ya entregada se vuelve a mandar.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { launch } from "./lib/harness.mjs";
import { buildSeed } from "./lib/seed.mjs";

// "Hoy" en las pruebas es el martes 10/11/2026.
function reserva(extra) {
  return { fechaReserva: "2026-11-02", cliente: "Cliente", contacto: "", item: "LECHÓN", kg: 10, precioKg: 14500, sena: 0, fechaRetiro: "2026-12-24", obs: "", estado: "pendiente", creadoEn: "2026-11-02T10:00:00.000Z", creadoPor: "nacho", ...extra };
}
const RESERVAS = {
  a: reserva({ cliente: "Marta Gómez", contacto: "11 5555-1234", cantidad: 2, kg: 10, kgHasta: 12, sena: 50000, sucursal: "caballito", creadoEn: "2026-11-02T10:00:00.000Z" }),
  b: reserva({ cliente: "Marta Gómez", contacto: "11 5555-1234", item: "CORDERO", kg: 8, precioKg: 20000, sena: 10000, sucursal: "caballito", creadoEn: "2026-11-02T10:05:00.000Z" }),
  c: reserva({ cliente: "Pedro Ruiz", kg: 9, precioKg: null, sena: 20000, creadoEn: "2026-11-02T11:00:00.000Z" }),
};
async function abrir(opts = {}) {
  const seed = buildSeed();
  seed.reservas = JSON.parse(JSON.stringify(RESERVAS));
  const h = await launch({ rol: "director", etiqueta: "rsv-ent", seed, compartir: false, ...opts }); // sin menú de compartir: se descarga
  await h.ir("pedidos.html");
  await h.page.getByText("Reservas fin de año").first().click();
  await h.page.getByRole("tab", { name: "Lista" }).click();
  return h;
}
const boton = (p, t) => p.getByRole("button", { name: t, exact: true });
const pdfTexto = async (d) => fs.readFileSync(await d.path()).toString("latin1");
const SALIDA = process.env.SERSALE_GUARDAR_PDF;
async function esperar(h, cond, ms = 15000) {
  const fin = Date.now() + ms;
  for (;;) {
    const db = await h.dump();
    if (cond(db.reservas || {})) return db.reservas;
    if (Date.now() > fin) throw new Error("no se cumplió a tiempo: " + JSON.stringify(db.reservas));
    await new Promise((r) => setTimeout(r, 120));
  }
}

test("entrega con remito: peso real de cada cosa, importe final, seña descontada; quedan entregadas y sale el remito", async () => {
  const h = await abrir();
  const p = h.page;
  try {
    await p.locator("[data-reserva]", { hasText: "CORDERO" }).getByRole("button", { name: "Entregar con remito a Marta Gómez" }).click();
    await p.getByText("Entrega con remito").waitFor();
    // Trae las dos cosas que tiene pendientes. Lo reservado con rango no propone peso; lo de peso justo, sí.
    assert.equal(await p.locator("[data-entrega]").count(), 2);
    assert.equal(await p.getByLabel("Kilos reales de LECHÓN").inputValue(), "");
    assert.equal(await p.getByLabel("Kilos reales de CORDERO").inputValue(), "8");
    assert.equal(await p.locator('label[for="rse-kg-a"]').innerText(), "Kilos reales (en total)");

    await boton(p, "✓ Entregar y emitir remito").click();
    await p.locator(".ss-toast", { hasText: "Poné los kilos reales de LECHÓN." }).waitFor();
    await p.getByLabel("Kilos reales de LECHÓN").pressSequentially("21,4"); // los dos lechones juntos
    await p.getByLabel("Kilos reales de CORDERO").fill("");
    await p.getByLabel("Kilos reales de CORDERO").pressSequentially("8,35");
    // 21,4 × 14.500 = 310.300; 8,35 × 20.000 = 167.000; total 477.300; seña 60.000.
    const tot = p.locator("#rse-totales");
    await tot.getByText("$477.300").waitFor();
    await tot.getByText("$60.000").waitFor();
    await tot.getByText("$417.300").waitFor();

    const [d] = await Promise.all([p.waitForEvent("download"), boton(p, "✓ Entregar y emitir remito").click()]);
    const nro = d.suggestedFilename().match(/^Remito (R-261110-\d{4}) - Marta Gómez\.pdf$/);
    assert.ok(nro, d.suggestedFilename());
    if (SALIDA) fs.copyFileSync(await d.path(), SALIDA + "/remito-marta.pdf");
    const t = await pdfTexto(d);
    for (const x of ["REMITO DE ENTREGA", "N\xb0 " + nro[1], "Marta G\xf3mez", "10/11/2026", "11 5555-1234", "Caballito", "2 \xd7 LECH\xd3N", "21,4 kg", "$14.500", "$310.300", "CORDERO", "8,35 kg", "$167.000",
      "Total", "$477.300", "Se\xf1a ya abonada", "$60.000", "Abona al retirar", "$417.300", "Recib\xed conforme"]) {
      assert.ok(t.includes(x), "el remito dice «" + x + "»");
    }

    const r = await esperar(h, (x) => x.a.estado === "entregada" && x.b.estado === "entregada");
    assert.deepEqual([r.a.kgReal, r.a.remitoNro, r.b.kgReal, r.b.remitoNro], [21.4, nro[1], 8.35, nro[1]]);
    assert.ok(r.a.entregadaEn && r.a.kg === 10 && r.a.kgHasta === 12 && r.a.precioKg === 14500, "lo reservado no se pisa");
    assert.equal(r.c.estado, "pendiente");

    // Vuelve a la lista. La entregada muestra lo entregado y el remito se puede mandar de nuevo.
    await p.getByRole("tab", { name: "Lista" }).waitFor();
    await boton(p, "Entregadas (2)").click();
    const marta = p.locator("[data-reserva]", { hasText: "LECHÓN" }).filter({ hasText: "Marta Gómez" });
    await marta.locator('[data-entregado="a"]').getByText("21,4 kg").waitFor();
    const [d2] = await Promise.all([p.waitForEvent("download"), marta.getByRole("button", { name: "Enviar el remito de Marta Gómez" }).click()]);
    assert.equal(d2.suggestedFilename(), d.suggestedFilename());
    const t2 = await pdfTexto(d2);
    assert.ok(t2.includes("$477.300") && t2.includes("CORDERO"), "el remito reenviado trae todo lo de esa entrega");
  } finally {
    await h.close();
  }
});

test("entrega con remito: se puede llevar una sola cosa, poner el precio que faltaba y la seña mayor al total queda a favor", async () => {
  const h = await abrir();
  const p = h.page;
  try {
    // Marta se lleva solo el cordero: el lechón sigue pendiente.
    await p.locator("[data-reserva]", { hasText: "CORDERO" }).getByRole("button", { name: "Entregar con remito a Marta Gómez" }).click();
    await p.getByLabel("Se lleva LECHÓN").uncheck();
    let [d] = await Promise.all([p.waitForEvent("download"), boton(p, "✓ Entregar y emitir remito").click()]);
    let r = await esperar(h, (x) => x.b.estado === "entregada");
    assert.equal(r.a.estado, "pendiente");
    assert.equal("kgReal" in r.a, false);
    let t = await pdfTexto(d);
    assert.ok(t.includes("CORDERO") && !t.includes("LECH\xd3N") && t.includes("$160.000") && t.includes("$150.000"));

    // Pedro no tenía precio: se pone al entregar y queda guardado. Seña 20.000 > total 13.500.
    await p.getByRole("tab", { name: "Lista" }).waitFor();
    await p.locator("[data-reserva]", { hasText: "Pedro Ruiz" }).getByRole("button", { name: "Entregar con remito a Pedro Ruiz" }).click();
    await p.locator("#rse-totales").getByText("Falta algún peso o precio para calcular el total.").waitFor();
    await p.getByLabel("Precio por kg de LECHÓN").pressSequentially("1500");
    await p.locator("#rse-totales").getByText("A favor del cliente").waitFor();
    [d] = await Promise.all([p.waitForEvent("download"), boton(p, "✓ Entregar y emitir remito").click()]);
    r = await esperar(h, (x) => x.c.estado === "entregada");
    assert.deepEqual([r.c.kgReal, r.c.precioKg], [9, 1500]);
    t = await pdfTexto(d);
    assert.ok(t.includes("Saldo a favor del cliente") && t.includes("$6.500"));
  } finally {
    await h.close();
  }
});
