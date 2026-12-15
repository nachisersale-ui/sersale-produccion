// Cupo diario de Firebase: abrir Pedidos no puede bajar de más. Cada registro que
// se baja es una lectura; el 14/12/2026 se agotaron las del día y la base dejó de
// responder. Acá se mira qué consultas le abre la pantalla a la base.
import test from "node:test";
import assert from "node:assert/strict";
import { launch, erroresReales } from "./lib/harness.mjs";

const pedido = (extra) => ({ cliente: "Almacén Don Pepe", tipo: "reparto", estado: "pendiente", items: [{ producto: "Queso Tybo", cantidad: 1, unidad: "kg" }], fechaPedido: "2026-11-09", fechaPedidoISO: "2026-11-09T12:00:00.000Z", ...extra });
const SEED = {
  clientes: { c1: { nombre: "Almacén Don Pepe" } },
  cuentas_corrientes: { cc1: { nombre: "Almacén Don Pepe", saldo: 1000 } },
  cc_movimientos: { m1: { cliente: "Almacén Don Pepe", tipo: "pedido", monto: 1000, fecha: "2026-11-05" } },
  precios_cliente: { pr1: { cliente: "Almacén Don Pepe", producto: "Queso Tybo", precio: 9990, fecha: "2026-11-01T10:00:00.000Z" } },
  pedidos: {
    // A propósito: el orden por id no es el orden por fecha de entrega.
    a: pedido({ cliente: "Tercero SA", fechaEntrega: "2026-11-20" }),
    b: pedido({ cliente: "Primero SA", fechaEntrega: "2026-11-10" }),
    c: pedido({ cliente: "Segundo SA", fechaEntrega: "2026-11-12" }),
    d: pedido({ cliente: "Entregado SA", fechaEntrega: "2026-11-09", estado: "despachado" }),
  },
};

/** Consultas en vivo que la página le abrió a la base: ["pedidos", "pedidos", "clientes"…] */
function espiar(h) {
  const abiertas = [];
  h.page.on("request", (r) => {
    if (!/\/Listen\/channel/.test(r.url()) || r.method() !== "POST") return;
    for (const [, v] of new URLSearchParams(r.postData() || "")) {
      let m;
      try { m = JSON.parse(v); } catch { continue; }
      const q = m && m.addTarget && m.addTarget.query && m.addTarget.query.structuredQuery;
      if (q) abiertas.push(q.from[0].collectionId);
    }
  });
  return { abiertas, veces: (col) => abiertas.filter((x) => x === col).length };
}

for (const rol of ["director", "operario"]) {
  test(`cupo: abrir Pedidos (${rol}) baja los pedidos una sola vez, y ni los movimientos ni los precios`, async () => {
    const h = await launch({ rol, etiqueta: "cupo", seed: SEED });
    const p = h.page;
    const red = espiar(h);
    try {
      await h.ir("pedidos.html");
      await h.sincronizar();
      if (rol === "director") await p.getByText("Depósito", { exact: true }).first().click();
      await p.getByText("Primero SA").first().waitFor();
      await p.waitForTimeout(800);
      assert.equal(red.veces("pedidos"), 1, "pedidos: " + red.abiertas.join(", "));
      assert.equal(red.veces("cc_movimientos"), 0);
      assert.equal(red.veces("precios_cliente"), 0);

      // El Depósito sigue ordenado por fecha de entrega y sin los despachados.
      const texto = await p.locator("body").innerText();
      const lugares = ["Primero SA", "Segundo SA", "Tercero SA"].map((x) => texto.indexOf(x));
      assert.ok(lugares[0] >= 0 && lugares[0] < lugares[1] && lugares[1] < lugares[2], "orden: " + lugares);
      assert.ok(!texto.includes("Entregado SA"));
      // Y se sigue enterando solo de lo que carga otro teléfono.
      await h.sembrar({ pedidos: { e: pedido({ cliente: "Recién Cargado SA", fechaEntrega: "2026-11-11" }) } });
      await p.getByText("Recién Cargado SA").first().waitFor();
      assert.deepEqual(erroresReales(h.errores), []);
    } finally {
      await h.close();
    }
  });
}

test("cupo: los movimientos y los precios se bajan recién cuando se piden, una vez, y llegan completos", async () => {
  const h = await launch({ rol: "director", etiqueta: "cupo-pedir", seed: SEED });
  const red = espiar(h);
  try {
    await h.ir("pedidos.html");
    await h.sincronizar();
    const leer = (col) => h.page.evaluate(async (c) => {
      const m = await import("/js/fb.js");
      return (await m.getDocs(m.collection(m.db, c))).docs.map((d) => d.id);
    }, col);
    assert.deepEqual(await leer("precios_cliente"), ["pr1"]);
    assert.deepEqual(await leer("cc_movimientos"), ["m1"]);
    await leer("precios_cliente");
    assert.equal(red.veces("precios_cliente"), 1);
    assert.equal(red.veces("cc_movimientos"), 1);
  } finally {
    await h.close();
  }
});
