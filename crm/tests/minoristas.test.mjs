// Pedidos minoristas (src/pedidos/02b-minoristas.jsx): apartado propio en Comercial,
// clasificación por cliente (ficha) y por pedido, y etiqueta en las tarjetas.
import test from "node:test";
import assert from "node:assert/strict";
import { launch, erroresReales } from "./lib/harness.mjs";
import { buildSeed } from "./lib/seed.mjs";

const MANANA = "2026-11-11";
const valores = (o) => Object.values(o || {});
const entradas = (o) => Object.entries(o || {});
const boton = (h, t) => h.page.locator("button", { hasText: t });
const toast = (h, t) => h.page.locator(".ss-toast", { hasText: t });
const filtro = (h, t) => h.page.locator("[data-pmn-filtro] button", { hasText: t });
const venta = (h, t) => h.page.locator("[data-pmn-venta] button", { hasText: t });
const activo = (p) => !["despachado", "cancelado"].includes(p.estado);

async function hastaQue(h, cond, que, ms = 15000) {
  const fin = Date.now() + ms;
  while (Date.now() < fin) {
    const db = await h.dump();
    if (cond(db)) return db;
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error("La base no llegó al estado esperado: " + que);
}
async function abrir(seed) {
  const h = await launch({ rol: "director", etiqueta: "pmn", seed });
  await h.ir("pedidos.html");
  await h.sincronizar();
  await h.page.getByText("¿Quién sos?").waitFor();
  return h;
}
async function irAComercial(h) {
  await boton(h, "Cargar y gestionar pedidos").click();
  await h.page.getByText(/Activos \(\d+\)/).waitFor();
}
const volver = (h) => h.page.locator(".chapa button", { hasText: "←" }).first().click();
async function elegirCliente(h, buscar, nombre) {
  await h.page.locator("button", { hasText: /Seleccioná un cliente|▼/ }).first().click();
  await h.page.getByPlaceholder("Buscar cliente...").fill(buscar);
  await h.page.locator("button", { hasText: nombre }).first().click();
}
async function cargarPedido(h) {
  await boton(h, "Retira por local").click();
  await h.page.locator('input[type="date"]').fill(MANANA);
  await h.page.getByPlaceholder("Buscar producto y agregarlo...").fill("queso tybo");
  await boton(h, "Queso Tybo").first().click();
  await h.page.getByPlaceholder("Cantidad").first().fill("3");
}
/** Guarda el pedido del formulario y devuelve el documento nuevo. */
async function guardarYLeer(h, yaEstaban) {
  await boton(h, "Guardar Pedido").click();
  await toast(h, "Pedido guardado").waitFor();
  const db = await hastaQue(h, (d) => entradas(d.pedidos).some(([id]) => !yaEstaban.has(id)), "pedido guardado");
  const [id, p] = entradas(db.pedidos).find(([i]) => !yaEstaban.has(i));
  yaEstaban.add(id);
  await h.page.getByText(/Activos \(\d+\)/).waitFor();
  return { id, p, db };
}
/** Un cliente con ficha y pedidos activos, y otro distinto con al menos un pedido activo. */
function elegirDelSeed(seed) {
  const activos = valores(seed.pedidos).filter(activo);
  const conFicha = (n) => valores(seed.clientes).some((c) => c.nombre === n);
  const cuenta = {};
  activos.forEach((p) => { cuenta[p.cliente] = (cuenta[p.cliente] || 0) + 1; });
  const nombres = Object.keys(cuenta).filter(conFicha);
  assert.ok(nombres.length >= 2, "el seed tiene al menos dos clientes con pedidos activos");
  return { total: activos.length, uno: nombres[0], deUno: cuenta[nombres[0]], otro: nombres[1] };
}

test("minoristas: marcar al cliente como minorista pasa sus pedidos ya cargados al apartado Minoristas, sin tocarlos", async () => {
  const seed = buildSeed();
  const { total, uno, deUno } = elegirDelSeed(seed);
  const h = await abrir(seed);
  try {
    // Sin nada clasificado todo es mayorista, como siempre.
    await irAComercial(h);
    await filtro(h, `Mayoristas (${total})`).waitFor();
    await filtro(h, "Minoristas (0)").waitFor();
    assert.equal(await filtro(h, "Mayoristas").getAttribute("aria-pressed"), "true", "arranca en Mayoristas");
    await h.page.getByText(`Activos (${total})`).waitFor();
    assert.equal(await h.page.locator("[data-minorista]").count(), 0);
    await volver(h);

    // Se tilda "Cliente minorista" en la ficha.
    await boton(h, "Agregar, editar y eliminar clientes").click();
    await h.page.getByText(/Clientes registrados \(\d+\)/).waitFor();
    await h.page.locator(`button[aria-label="Editar ${uno}"]`).click();
    await h.page.getByLabel(/Cliente minorista/).check();
    await boton(h, "Actualizar").click();
    await toast(h, "Cliente actualizado").waitFor();
    const db = await hastaQue(h, (d) => valores(d.clientes).some((c) => c.nombre === uno && c.minorista === true), "ficha marcada");
    assert.deepEqual(db.pedidos, seed.pedidos, "los pedidos no se tocan: se separan por la ficha del cliente");
    assert.equal(valores(db.clientes).filter((c) => "minorista" in c).length, 1, "a las otras fichas no se les agrega el campo");
    await h.page.locator("[data-minorista]", { hasText: "Minorista" }).waitFor();
    await volver(h);

    // Comercial: sus pedidos salieron de Mayoristas y están en Minoristas.
    await irAComercial(h);
    await filtro(h, `Mayoristas (${total - deUno})`).waitFor();
    await filtro(h, `Minoristas (${deUno})`).waitFor();
    await h.page.getByText(`Activos (${total - deUno})`).waitFor();
    assert.equal(await h.page.getByText(uno, { exact: true }).count(), 0, "en Mayoristas ya no aparece");
    await filtro(h, "Minoristas").click();
    await h.page.getByText(`Activos (${deUno})`).waitFor();
    assert.equal(await h.page.getByText(uno, { exact: true }).count(), deUno);
    assert.equal(await h.page.locator("[data-minorista]").count(), deUno, "cada tarjeta lleva la etiqueta");
    await filtro(h, "Ambos").click();
    await h.page.getByText(`Activos (${total})`).waitFor();
    assert.equal(await h.page.locator("[data-minorista]").count(), deUno);

    // El apartado elegido queda recordado al volver a entrar.
    await filtro(h, "Minoristas").click();
    await volver(h);
    await irAComercial(h);
    assert.equal(await filtro(h, "Minoristas").getAttribute("aria-pressed"), "true");
    await h.page.getByText(`Activos (${deUno})`).waitFor();
    await volver(h);

    // Depósito: todo junto, con la etiqueta en los minoristas.
    await boton(h, "Ver pedidos a preparar y despachar").click();
    await h.page.locator("[data-minorista]").first().waitFor();
    assert.equal(await h.page.locator("[data-pmn-filtro]").count(), 0, "el depósito no separa");
    assert.equal(await h.page.locator("button", { hasText: "Pasar a M" }).count(), 0);
    assert.deepEqual(erroresReales(h.errores), []);
  } finally {
    await h.close();
  }
});

test("minoristas: un pedido ya cargado se pasa a Minoristas desde su tarjeta y se puede devolver", async () => {
  const seed = buildSeed();
  const { total, otro } = elegirDelSeed(seed);
  const [idPedido] = entradas(seed.pedidos).find(([, p]) => activo(p) && p.cliente === otro);
  const deOtro = valores(seed.pedidos).filter((p) => activo(p) && p.cliente === otro).length;
  const h = await abrir(seed);
  try {
    await irAComercial(h);
    await h.page.getByText(otro, { exact: true }).first().click();
    await boton(h, "Pasar a Minoristas").click();
    await toast(h, `El pedido de ${otro} pasó a Minoristas`).waitFor();
    let db = await hastaQue(h, (d) => valores(d.pedidos).some((p) => p.venta === "minorista"), "pedido clasificado");
    const tocados = entradas(db.pedidos).filter(([, p]) => "venta" in p);
    assert.equal(tocados.length, 1, "solo ese pedido");
    assert.deepEqual({ ...tocados[0][1], venta: undefined }, { ...seed.pedidos[tocados[0][0]], venta: undefined }, "no cambia nada más del pedido");
    assert.equal(seed.pedidos[tocados[0][0]].cliente, otro);
    assert.deepEqual(db.clientes, seed.clientes, "la ficha del cliente no se toca");
    await filtro(h, `Mayoristas (${total - 1})`).waitFor();
    await filtro(h, "Minoristas (1)").waitFor();
    await h.page.getByText(`Activos (${total - 1})`).waitFor();
    assert.equal(await h.page.getByText(otro, { exact: true }).count(), deOtro - 1, "sus otros pedidos siguen en Mayoristas");

    // Desde Minoristas se devuelve.
    await filtro(h, "Minoristas").click();
    await h.page.getByText("Activos (1)").waitFor();
    await h.page.getByText(otro, { exact: true }).first().click();
    await boton(h, "Pasar a Mayoristas").click();
    await toast(h, `El pedido de ${otro} pasó a Mayoristas`).waitFor();
    db = await hastaQue(h, (d) => d.pedidos[tocados[0][0]].venta === "mayorista", "pedido devuelto");
    await filtro(h, `Mayoristas (${total})`).waitFor();
    await h.page.getByText("Activos (0)").waitFor();
    assert.ok(idPedido);
    assert.deepEqual(erroresReales(h.errores), []);
  } finally {
    await h.close();
  }
});

test("minoristas: el pedido nuevo pregunta la venta, viene elegida por el cliente y se guarda solo lo que cambia", async () => {
  const seed = buildSeed();
  const { uno, otro } = elegirDelSeed(seed);
  const [idUno] = entradas(seed.clientes).find(([, c]) => c.nombre === uno);
  seed.clientes[idUno].minorista = true;
  const yaEstaban = new Set(Object.keys(seed.pedidos));
  const h = await abrir(seed);
  try {
    // Cliente ya clasificado como minorista: viene elegido Minorista y el pedido no guarda nada propio.
    await irAComercial(h);
    await boton(h, "+ Nuevo").click();
    await h.page.getByText("Nuevo Pedido", { exact: true }).waitFor();
    assert.equal(await venta(h, "Mayorista").getAttribute("aria-pressed"), "true", "sin cliente arranca en Mayorista");
    await elegirCliente(h, uno, uno);
    await h.page.locator('[data-pmn-venta] button[aria-pressed="true"]', { hasText: "Minorista" }).waitFor();
    await cargarPedido(h);
    let r = await guardarYLeer(h, yaEstaban);
    assert.equal(r.p.cliente, uno);
    assert.equal("venta" in r.p, false, "sigue a la ficha del cliente");

    // Cliente mayorista con un pedido puntual minorista: se guarda en el pedido y la ficha queda igual.
    await boton(h, "+ Nuevo").click();
    await h.page.getByText("Nuevo Pedido", { exact: true }).waitFor();
    await elegirCliente(h, otro, otro);
    await h.page.locator('[data-pmn-venta] button[aria-pressed="true"]', { hasText: "Mayorista" }).waitFor();
    await venta(h, "Minorista").click();
    await cargarPedido(h);
    r = await guardarYLeer(h, yaEstaban);
    assert.equal(r.p.cliente, otro);
    assert.equal(r.p.venta, "minorista");
    assert.equal(valores(r.db.clientes).find((c) => c.nombre === otro).minorista, undefined, "la ficha no se marca sola");

    // Cliente nuevo escrito a mano, minorista: el pedido y la ficha que se crea quedan como minoristas.
    await boton(h, "+ Nuevo").click();
    await h.page.getByText("Nuevo Pedido", { exact: true }).waitFor();
    await elegirCliente(h, "Vecina Marta", "Otro (cliente nuevo)");
    await venta(h, "Minorista").click();
    await cargarPedido(h);
    r = await guardarYLeer(h, yaEstaban);
    assert.equal(r.p.cliente, "Vecina Marta");
    assert.equal(r.p.venta, "minorista");
    const db = await hastaQue(h, (d) => valores(d.clientes).some((c) => c.nombre === "Vecina Marta"), "ficha creada");
    assert.equal(valores(db.clientes).find((c) => c.nombre === "Vecina Marta").minorista, true);

    // Un pedido común de un mayorista no lleva el campo.
    await boton(h, "+ Nuevo").click();
    await h.page.getByText("Nuevo Pedido", { exact: true }).waitFor();
    await elegirCliente(h, otro, otro);
    await cargarPedido(h);
    r = await guardarYLeer(h, yaEstaban);
    assert.equal("venta" in r.p, false);
    assert.deepEqual(erroresReales(h.errores), []);
  } finally {
    await h.close();
  }
});

test("minoristas: al editar un pedido se puede cambiar la venta, y volver a la del cliente borra la marca propia", async () => {
  const seed = buildSeed();
  const { total, otro } = elegirDelSeed(seed);
  const h = await abrir(seed);
  try {
    await irAComercial(h);
    await h.page.getByText(otro, { exact: true }).first().click();
    await boton(h, "✏️").first().click();
    await h.page.getByText("Editar Pedido", { exact: true }).waitFor();
    assert.equal(await venta(h, "Mayorista").getAttribute("aria-pressed"), "true");
    await venta(h, "Minorista").click();
    await boton(h, "Guardar Cambios").click();
    await toast(h, "Pedido actualizado").waitFor();
    let db = await hastaQue(h, (d) => valores(d.pedidos).some((p) => p.venta === "minorista"), "venta guardada");
    const [id, p] = entradas(db.pedidos).find(([, x]) => x.venta === "minorista");
    assert.equal(p.cliente, otro);
    assert.deepEqual(p.items, seed.pedidos[id].items, "los productos quedan igual");
    await filtro(h, `Mayoristas (${total - 1})`).waitFor();

    // Se vuelve a editar y se lo deja como dice la ficha (mayorista): la marca propia se limpia.
    await filtro(h, "Minoristas").click();
    await h.page.getByText(otro, { exact: true }).first().click();
    await boton(h, "✏️").first().click();
    await h.page.getByText("Editar Pedido", { exact: true }).waitFor();
    assert.equal(await venta(h, "Minorista").getAttribute("aria-pressed"), "true");
    await venta(h, "Mayorista").click();
    await boton(h, "Guardar Cambios").click();
    await toast(h, "Pedido actualizado").waitFor();
    db = await hastaQue(h, (d) => d.pedidos[id].venta == null, "marca limpia");
    await filtro(h, `Mayoristas (${total})`).waitFor();
    assert.deepEqual(erroresReales(h.errores), []);
  } finally {
    await h.close();
  }
});