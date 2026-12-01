// Reservas: comprobante en PDF para mandarle al cliente por WhatsApp. Junta todo lo
// que el cliente tiene pendiente, con retiro, sucursal, seña y saldo. Se ofrece al
// guardar una reserva nueva y está en cada reserva.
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
  a: reserva({ cliente: "Marta Gómez", contacto: "11 5555-1234\nRetira el marido", cantidad: 2, kg: 10, kgHasta: 12, sena: 50000, sucursal: "caballito", obs: "NOTA INTERNA", creadoEn: "2026-11-02T10:00:00.000Z" }),
  b: reserva({ cliente: "marta gomez", contacto: "11 5555-1234\nRetira el marido", item: "CORDERO", kg: 8, precioKg: 20000, sena: 10000, sucursal: "caballito", creadoEn: "2026-11-02T10:05:00.000Z" }),
  c: reserva({ cliente: "Marta Gómez", contacto: "otra persona", item: "COCHINILLO", kg: 5, creadoEn: "2026-11-02T10:06:00.000Z" }), // mismo nombre, otro contacto: otra clienta
  d: reserva({ cliente: "Pedro Ruiz", kg: 9, precioKg: null, sena: 20000, fechaRetiro: "", creadoEn: "2026-11-02T11:00:00.000Z" }),
};
async function abrir(opts = {}) {
  const seed = buildSeed();
  seed.reservas = JSON.parse(JSON.stringify(RESERVAS));
  const h = await launch({ rol: "director", etiqueta: "rsv-comp", seed, ...opts });
  await h.ir("pedidos.html");
  await h.page.getByText("Reservas fin de año").first().click();
  await h.page.getByRole("tab", { name: "Por día" }).waitFor();
  return h;
}
const boton = (p, t) => p.getByRole("button", { name: t, exact: true });
const pdfTexto = async (d) => fs.readFileSync(await d.path()).toString("latin1");
const SALIDA = process.env.SERSALE_GUARDAR_PDF; // para mirar el PDF a mano

test("comprobante: junta lo pendiente del cliente con retiro, sucursal, seña y saldo; no lleva las observaciones internas", async () => {
  const h = await abrir({ compartir: false }); // sin menú de compartir: se descarga
  const p = h.page;
  try {
    await p.getByRole("tab", { name: "Lista" }).click();
    const marta = p.locator("[data-reserva]", { hasText: "CORDERO" });
    let [d] = await Promise.all([p.waitForEvent("download"), marta.getByRole("button", { name: "Enviar el comprobante de marta gomez" }).click()]);
    assert.equal(d.suggestedFilename(), "Comprobante de reserva - Marta Gómez.pdf");
    if (SALIDA) fs.copyFileSync(await d.path(), SALIDA + "/comprobante-marta.pdf");
    let t = await pdfTexto(d);
    for (const x of ["FRIGOR\xcdFICO SERSALE S.R.L.", "COMPROBANTE DE RESERVA", "Emitido el 10/11/2026", "Marta G\xf3mez", "02/11/2026", "11 5555-1234", "Retira el marido",
      "Jueves 24/12/2026", "Caballito", "Senillosa 626, CABA",
      "2 \xd7 LECH\xd3N", "10 a 12 kg c/u", "$14.500", "$290.000 a $348.000", "CORDERO", "8 kg", "$20.000", "$160.000",
      "Total estimado", "$450.000 a $508.000", "Se\xf1a recibida", "$60.000", "Saldo al retirar", "$390.000 a $448.000"]) {
      assert.ok(t.includes("(" + x) || t.includes(x), "el comprobante dice «" + x + "»");
    }
    assert.ok(!t.includes("COCHINILLO"), "no mezcla a otra persona con el mismo nombre");
    assert.ok(!t.includes("NOTA INTERNA"), "las observaciones son internas: no van");

    // Sin precio ni fecha: lo dice sin inventar importes.
    const pedro = p.locator("[data-reserva]", { hasText: "Pedro Ruiz" });
    [d] = await Promise.all([p.waitForEvent("download"), pedro.getByRole("button", { name: "Enviar el comprobante de Pedro Ruiz" }).click()]);
    if (SALIDA) fs.copyFileSync(await d.path(), SALIDA + "/comprobante-pedro.pdf");
    t = await pdfTexto(d);
    for (const x of ["Fecha a confirmar", "Parque Patricios", "24 de Noviembre 1926, CABA", "A convenir", "A confirmar", "$20.000"]) assert.ok(t.includes(x), "dice «" + x + "»");
  } finally {
    await h.close();
  }
});

test("comprobante: al guardar una reserva nueva el aviso ofrece enviarlo, y en el teléfono se comparte solo el archivo", async () => {
  const h = await abrir();
  const p = h.page;
  try {
    await boton(p, "+ Nueva").click();
    await p.getByText("Nueva reserva").waitFor();
    await p.locator("#rsv-cliente").fill("Carla Núñez");
    await p.locator("#rsv-item").selectOption("LECHÓN");
    await p.locator("#rsv-kg").pressSequentially("9");
    await boton(p, "Guardar y cargar otro ítem de este cliente").click();
    await p.locator(".ss-toast", { hasText: "Reserva guardada: Carla Núñez · LECHÓN" }).waitFor();
    assert.equal(await p.locator(".ss-toast-btn").count(), 0, "todavía está cargando ítems: no se ofrece");
    await p.locator("#rsv-item").selectOption("CORDERO");
    await p.locator("#rsv-kg").pressSequentially("7");
    await boton(p, "✓ Guardar reserva").click();
    const aviso = p.locator(".ss-toast", { hasText: "Reserva guardada: Carla Núñez · CORDERO" });
    await aviso.getByRole("button", { name: "Enviar comprobante" }).click();
    await p.waitForFunction(() => window.__compartidos.length === 1);
    const c = await h.compartidos();
    assert.deepEqual([c[0].titulo, c[0].texto, c[0].url], [null, null, null], "sale solo el PDF");
    assert.deepEqual(c[0].archivos.map((a) => [a.nombre, a.tipo]), [["Comprobante de reserva - Carla Núñez.pdf", "application/pdf"]]);
    assert.equal(h.llamadas.descargas.length, 0);

    // Editar no ofrece nada (el botón queda en la reserva).
    await p.getByRole("tab", { name: "Lista" }).click();
    await p.locator("[data-reserva]", { hasText: "Pedro Ruiz" }).getByRole("button", { name: "Editar" }).click();
    await p.locator("#rsv-obs").fill("algo");
    await boton(p, "✓ Guardar cambios").click();
    await p.locator(".ss-toast", { hasText: "Reserva actualizada" }).waitFor();
    assert.equal(await p.locator(".ss-toast", { hasText: "Reserva actualizada" }).locator(".ss-toast-btn").count(), 0);
  } finally {
    await h.close();
  }
});
