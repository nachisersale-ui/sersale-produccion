// Reservas: de dónde vino el cliente (en el local o por WhatsApp), opcional.
// Y la protección para cambios que no salen aunque hay conexión: el sistema
// reinicia la conexión y, si siguen sin salir, el cartel ofrece reintentar.
import test from "node:test";
import assert from "node:assert/strict";
import { launch } from "./lib/harness.mjs";
import { buildSeed } from "./lib/seed.mjs";

// "Hoy" en las pruebas es el martes 10/11/2026.
const VIEJA = { fechaReserva: "2026-11-02", cliente: "Pedro Ruiz", contacto: "", item: "LECHÓN", kg: 9, precioKg: 14500, sena: 0, fechaRetiro: "2026-12-24", obs: "", estado: "pendiente", creadoEn: "2026-11-02T10:00:00.000Z", creadoPor: "nacho" };
async function abrir(antes) {
  const seed = buildSeed();
  seed.reservas = { v: { ...VIEJA } };
  const h = await launch({ rol: "director", etiqueta: "rsv-canal", seed });
  if (antes) await antes(h);
  await h.ir("pedidos.html");
  await h.page.getByText("Reservas fin de año").first().click();
  await h.page.getByRole("tab", { name: "Por día" }).waitFor();
  return h;
}
const boton = (p, t) => p.getByRole("button", { name: t, exact: true });
async function esperar(h, cond, ms = 15000) {
  const fin = Date.now() + ms;
  for (;;) {
    const db = await h.dump();
    if (cond(db.reservas || {})) return db.reservas;
    if (Date.now() > fin) throw new Error("no se cumplió a tiempo: " + JSON.stringify(db.reservas));
    await new Promise((r) => setTimeout(r, 120));
  }
}

test("cómo reservó: se elige al cargar (o no), se ve en la reserva y se puede cambiar o sacar", async () => {
  const h = await abrir();
  const p = h.page;
  try {
    await boton(p, "+ Nueva").click();
    await p.getByText("Nueva reserva").waitFor();
    const grupo = p.getByRole("group", { name: "Cómo reservó" });
    assert.deepEqual(await grupo.locator("button").evaluateAll((bs) => bs.map((b) => [b.innerText, b.getAttribute("aria-pressed")])), [["En el local", "false"], ["Por WhatsApp", "false"]]);
    await grupo.locator('[data-canal="whatsapp"]').click();
    await p.locator("#rsv-cliente").fill("Carla Núñez");
    await p.locator("#rsv-item").selectOption("LECHÓN");
    await p.locator("#rsv-kg").pressSequentially("9");
    await boton(p, "✓ Guardar reserva").click();
    let r = await esperar(h, (x) => Object.values(x).some((v) => v.cliente === "Carla Núñez"));
    assert.equal(Object.values(r).find((v) => v.cliente === "Carla Núñez").canal, "whatsapp");

    await p.getByRole("tab", { name: "Lista" }).click();
    const carla = p.locator("[data-reserva]", { hasText: "Carla Núñez" });
    await carla.locator('[data-canal="whatsapp"]').getByText("por whatsapp").waitFor();
    // Una reserva vieja no dice nada, y guardarla sin tocar no le escribe nada.
    const pedro = p.locator("[data-reserva]", { hasText: "Pedro Ruiz" });
    assert.equal(await pedro.locator("[data-canal]").count(), 0);
    await pedro.getByRole("button", { name: "Editar" }).click();
    await p.getByText("Editar reserva").waitFor();
    await boton(p, "✓ Guardar cambios").click();
    await pedro.waitFor();
    await h.sincronizar();
    assert.deepEqual((await h.dump()).reservas.v, VIEJA);
    // Se le pone "en el local" y después se saca (tocando de nuevo el mismo botón).
    await pedro.getByRole("button", { name: "Editar" }).click();
    await grupo.locator('[data-canal="presencial"]').click();
    await boton(p, "✓ Guardar cambios").click();
    r = await esperar(h, (x) => x.v.canal === "presencial");
    await pedro.locator('[data-canal="presencial"]').getByText("en el local").waitFor();
    await pedro.getByRole("button", { name: "Editar" }).click();
    assert.equal(await grupo.locator('[data-canal="presencial"]').getAttribute("aria-pressed"), "true");
    await grupo.locator('[data-canal="presencial"]').click();
    await boton(p, "✓ Guardar cambios").click();
    r = await esperar(h, (x) => x.v.canal === null);
    assert.equal(r.v.kg, 9);
  } finally {
    await h.close();
  }
});

test("cambios que no salen con conexión: el cartel deja de decir «Enviando…» para siempre, avisa que no se enviaron y al tocarlo se envían", async () => {
  // Para la prueba, "trabado" es a los 4 segundos (en el sistema, 45).
  const h = await abrir((h) => h.context.addInitScript(() => { window.__SERSALE_TRABADO_MS__ = 4000; }));
  const p = h.page;
  try {
    // Hay "conexión", pero los cambios no llegan a la base (el canal de escritura no responde).
    const red = { caida: true };
    await p.route(/\/Write\/channel/,(route) => (red.caida ? route.abort("connectionfailed") : route.continue()));
    await p.getByRole("tab", { name: "Lista" }).click();
    const pedro = p.locator("[data-reserva]", { hasText: "Pedro Ruiz" });
    await pedro.getByRole("button", { name: "Editar" }).click();
    await p.getByLabel("Cantidad", { exact: true }).fill("2");
    await boton(p, "✓ Guardar cambios").click();
    const cartel = p.locator(".ss-sin-conexion");
    await cartel.getByText(/1 cambio/).waitFor({ timeout: 15000 }); // "Enviando 1 cambio…" o "Señal débil · … 1 cambio sin enviar"
    assert.equal("cantidad" in (await h.dump()).reservas.v, false, "todavía no llegó a la base");
    // No queda "Enviando…" para siempre: avisa y ofrece reintentar.
    await cartel.getByText("1 cambio no se pudo enviar · siguen guardados en el teléfono · tocá acá para reintentar").waitFor({ timeout: 25000 });
    assert.equal(await cartel.evaluate((e) => e.classList.contains("ss-trabado")), true);

    // Vuelve a andar: al tocar el cartel la página se recarga y el cambio guardado se envía.
    red.caida = false;
    await Promise.all([p.waitForEvent("load"), cartel.click()]);
    const r = await esperar(h, (x) => x.v.cantidad === 2);
    assert.equal(r.v.kg, 9);
    await p.waitForFunction(() => !document.querySelector(".ss-sin-conexion"), null, { timeout: 15000 });
  } finally {
    await h.close();
  }
});
