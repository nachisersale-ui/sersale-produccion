// Leer pedido: foto o texto → el formulario de siempre ya completo. La función
// (netlify/functions/leer-pedido.mjs) le pregunta a la inteligencia artificial y la
// pantalla (src/pedidos/07-lector-pedidos.jsx) abre la venta rápida o el pedido nuevo.
// Acá la IA es de mentira: se prueba qué se le manda, qué se hace con lo que contesta
// y que nada se guarde sin que la persona confirme.
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { launch, erroresReales } from "./lib/harness.mjs";
import { manejar, armarPedido, limpiar } from "../netlify/functions/leer-pedido.mjs";

// ───────────── La función ─────────────
const llave = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const AHORA = Date.parse("2026-12-15T12:00:00Z");
const b64u = (x) => Buffer.from(x).toString("base64url");
function pase(uid) {
  const seg = AHORA / 1000;
  const base = b64u(JSON.stringify({ alg: "RS256", kid: "k1", typ: "JWT" })) + "." +
    b64u(JSON.stringify({ iss: "https://securetoken.google.com/sersale-produccion", aud: "sersale-produccion", sub: uid, iat: seg - 60, exp: seg + 3000 }));
  return base + "." + crypto.sign("RSA-SHA256", Buffer.from(base), llave.privateKey).toString("base64url");
}
const json = (estado, cuerpo) => new Response(JSON.stringify(cuerpo), { status: estado, headers: { "Content-Type": "application/json" } });
const renglon = (x) => ({ dice: "", producto: "", cantidad: null, unidad: "kg", precio: null, obs: "", duda: "", ...x });
const LEIDO = { renglones: [renglon({ dice: "20 azules 122,4", producto: "20 azules", cantidad: 122.4 })], fecha: null, observaciones: "", avisos: [] };
const contesta = (r, extra = {}) => json(200, { stop_reason: "end_turn", usage: { input_tokens: 10, output_tokens: 5 }, content: [{ type: "thinking", thinking: "" }, { type: "text", text: JSON.stringify(r) }], ...extra });
function mundo({ ia = () => contesta(LEIDO), env = { ANTHROPIC_API_KEY: " clave-de-prueba\n" } } = {}) {
  const alaIA = [];
  return {
    alaIA, env, ahora: () => AHORA,
    fetch: async (url, opts = {}) => {
      url = String(url);
      if (url.includes("/jwk/securetoken")) return json(200, { keys: [{ ...llave.publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS256", use: "sig" }] });
      if (url.includes("/documents/accesos/")) return json(200, { fields: { activo: { booleanValue: true }, rol: { stringValue: url.endsWith("uid-nacho") ? "director" : "operario" } } });
      if (url === "https://api.anthropic.com/v1/messages") { alaIA.push({ opts, cuerpo: JSON.parse(opts.body) }); return ia(); }
      throw new Error("pedido inesperado: " + url);
    },
  };
}
const PEDIDO = { modo: "venta_rapida", cliente: "Bruno", hoy: "martes 2026-12-15", texto: "", fotos: [{ tipo: "image/jpeg", datos: "AAAA" }], historial: ["20 azules: 122.4 kg"] };
const pedir = (m, p, cuerpo = PEDIDO, metodo = "POST") =>
  manejar(new Request("https://crm.test/api/leer-pedido", { method: metodo, headers: p ? { Authorization: "Bearer " + p } : {}, body: metodo === "POST" ? JSON.stringify(cuerpo) : undefined }), m);
const sinRegistros = async (f) => {
  const { log, error } = console;
  console.log = console.error = () => {};
  try { return await f(); } finally { console.log = log; console.error = error; }
};

test("función: solo le lee pedidos a un Director con sesión; sin eso no se gasta en la IA", async () => {
  await sinRegistros(async () => {
    const m = mundo();
    assert.equal((await pedir(m, null)).status, 401);
    assert.equal((await pedir(m, "trucho.trucho.trucho")).status, 401);
    assert.equal((await pedir(m, pase("uid-operario"))).status, 403);
    assert.equal((await pedir(m, pase("uid-nacho"), null, "GET")).status, 405);
    assert.equal(m.alaIA.length, 0);
    const res = await pedir(m, pase("uid-nacho"));
    assert.equal(res.status, 200);
    assert.deepEqual((await res.json()).renglones, LEIDO.renglones);
    const { opts, cuerpo } = m.alaIA[0];
    assert.equal(opts.headers["x-api-key"], "clave-de-prueba");
    assert.equal(cuerpo.output_config.format.type, "json_schema");
    const [foto, txt] = cuerpo.messages[0].content;
    assert.deepEqual(foto, { type: "image", source: { type: "base64", media_type: "image/jpeg", data: "AAAA" } });
    for (const x of ["Bruno", "martes 2026-12-15", "VENTA RÁPIDA", "20 azules: 122.4 kg"]) assert.ok(txt.text.includes(x), x);
  });
});

test("función: si falta la clave, no hay saldo, la IA falla o contesta a medias, lo dice y no devuelve renglones", async () => {
  await sinRegistros(async () => {
    const falla = async (opciones, cuerpo) => { const r = await pedir(mundo(opciones), pase("uid-nacho"), cuerpo); return [r.status, await r.json()]; };
    const error = (estado, message) => () => json(estado, { type: "error", error: { type: "x", message } });
    assert.deepEqual(await falla({ env: {} }), [503, { error: "configurar" }]);
    assert.deepEqual(await falla({ ia: error(401, "invalid x-api-key") }), [503, { error: "clave" }]);
    assert.deepEqual(await falla({ ia: error(400, "Your credit balance is too low to access the Anthropic API.") }), [503, { error: "saldo" }]);
    assert.deepEqual(await falla({ ia: error(529, "Overloaded") }), [503, { error: "ocupada" }]);
    assert.deepEqual(await falla({ ia: error(400, "otra cosa") }), [502, { error: "ia" }]);
    assert.deepEqual(await falla({ ia: () => contesta(LEIDO, { stop_reason: "max_tokens" }) }), [502, { error: "ia" }]);
    assert.deepEqual(await falla({ ia: () => { throw Object.assign(new Error("x"), { name: "TimeoutError" }); } }), [502, { error: "demora" }]);
    assert.deepEqual(await falla({}, { ...PEDIDO, fotos: [] }), [400, { error: "datos" }], "sin foto ni texto");
    assert.deepEqual(await falla({}, { ...PEDIDO, modo: "constructor" }), [400, { error: "datos" }]);
    assert.deepEqual(await falla({}, { ...PEDIDO, fotos: [{ tipo: "text/html", datos: "AAAA" }] }), [400, { error: "datos" }]);
  });
});

test("función: en un pedido manda el catálogo, y lo que vuelve se controla antes de llegar al formulario", () => {
  const { cuerpo } = armarPedido({ modo: "pedido", cliente: "Pizzeria Del Sol", hoy: "martes 2026-12-15", texto: "20 paletas", catalogo: { Fiambres: ["Fiambre Cocido de Paleta de Cerdo", "Peperoni"] }, historial: [] });
  const t = cuerpo.messages[0].content[0].text;
  assert.ok(t.includes("Fiambre Cocido de Paleta de Cerdo | Peperoni") && t.includes("<pedido>\n20 paletas\n</pedido>") && t.includes("no tiene cargas anteriores"));
  const r = limpiar({ renglones: [renglon({ producto: "A", cantidad: -3, unidad: "litros", precio: 0 }), renglon({ producto: "B", cantidad: "12" }), renglon({})], fecha: "mañana", observaciones: null, avisos: ["", "ojo"] }, "pedido");
  assert.deepEqual(r, { renglones: [renglon({ producto: "A" }), renglon({ producto: "B" })], fecha: null, observaciones: "", avisos: ["ojo"] });
});

// ───────────── La pantalla ─────────────
// "Hoy" en las pruebas es el martes 10/11/2026.
const vr = (dia, items) => ({ cliente: "Bruno", tipo: "retiro", estado: "despachado", origen: "venta_rapida", cuentaCorriente: true, fechaEntrega: dia, fechaPedido: dia, fechaPedidoISO: dia + "T15:00:00.000Z", obs: "Venta rapida", items });
const remito = (dia, items) => ({ cliente: "Pizzeria Del Sol", tipo: "retiro", estado: "despachado", cuentaCorriente: true, fechaEntrega: dia, fechaPedido: dia, fechaPedidoISO: dia + "T15:00:00.000Z", obs: "", items });
const SEED = {
  clientes: { g: { nombre: "Bruno", cuentaCorriente: true }, e: { nombre: "Pizzeria Del Sol", cuentaCorriente: true } },
  cuentas_corrientes: { cg: { nombre: "Bruno", saldo: 1000 }, ce: { nombre: "Pizzeria Del Sol", saldo: 0 } },
  cc_movimientos: {},
  pedidos: {
    g1: vr("2026-11-04", [{ producto: "20 azules", cantidad: 122.4, unidad: "kg", precio: 6150 }]),
    g2: vr("2026-10-30", [{ producto: "30 azules", cantidad: 180.7, unidad: "kg", precio: 5500 }, { producto: "4 españoles", cantidad: 10.7, unidad: "kg", precio: 14750 }]),
    e1: remito("2026-11-03", [{ categoria: "Paletas Cocidas", producto: "Fiambre Cocido de Paleta de Cerdo", cantidad: "20", unidad: "piezas", kgReal: 122.5 }]),
    e2: remito("2026-10-28", [{ categoria: "Paletas Cocidas", producto: "Fiambre Cocido de Paleta de Cerdo", cantidad: "20", unidad: "piezas", kgReal: 120.3 }]),
  },
};
async function abrir(respuesta) {
  const h = await launch({ rol: "director", etiqueta: "lector", seed: SEED });
  const mandado = [];
  await h.page.route("**/api/leer-pedido", (route) => {
    mandado.push(route.request().postDataJSON());
    const r = typeof respuesta === "function" ? respuesta(mandado.length) : respuesta;
    return route.fulfill({ status: r.estado || 200, contentType: "application/json", body: JSON.stringify(r.cuerpo || r) });
  });
  await h.ir("pedidos.html");
  await h.page.getByRole("button", { name: /Leer pedido/ }).click();
  await h.page.getByText("1. El pedido").waitFor();
  return { h, p: h.page, mandado };
}
const boton = (p, t) => p.getByRole("button", { name: t, exact: true });
async function elegirCliente(p, nombre) {
  await p.getByRole("button", { name: /Seleccioná un cliente/ }).click();
  await p.getByPlaceholder("Buscar cliente...").fill(nombre.slice(0, 5));
  await boton(p, nombre).click();
}
async function esperar(h, cond, ms = 15000) {
  const fin = Date.now() + ms;
  for (;;) {
    const db = await h.dump();
    if (cond(db)) return db;
    if (Date.now() > fin) throw new Error("no se cumplió a tiempo");
    await new Promise((r) => setTimeout(r, 120));
  }
}
const nuevos = (db) => Object.entries(db.pedidos).filter(([id]) => !SEED.pedidos[id]).map(([, x]) => x);
const foto = async (p) => p.evaluate(async () => {
  const c = document.createElement("canvas");
  c.width = 3000; c.height = 4000;
  c.getContext("2d").fillRect(0, 0, 50, 50);
  return c.toDataURL("image/png").split(",")[1];
});

test("venta rápida (Bruno): con la foto propone venta rápida, completa kilos y el último precio, y se guarda recién al confirmar", async () => {
  const { h, p, mandado } = await abrir({ renglones: [
    renglon({ dice: "25 azules 151,3", producto: "25 azules", cantidad: 151.3 }),
    renglon({ dice: "4 españ. 10,7 a 15.500", producto: "4 españoles", cantidad: 10.7, precio: 15500 }),
    renglon({ dice: "6 panceta 13?2", producto: "6 panceta doble", cantidad: 13.2, duda: "no se lee bien la coma" }),
  ], fecha: "2026-11-09", observaciones: "", avisos: [] });
  try {
    await p.locator('input[type="file"]').setInputFiles({ name: "pedido.png", mimeType: "image/png", buffer: Buffer.from(await foto(p), "base64") });
    await p.getByRole("img", { name: "Foto 1" }).waitFor();
    await elegirCliente(p, "Bruno");
    assert.equal(await boton(p, "⚡ Venta rápida").getAttribute("aria-pressed"), "true");
    if (process.env.FOTO) await p.screenshot({ path: process.env.FOTO + "/lector-1.png" });
    await boton(p, "Leer pedido").click();
    await p.getByText("Registrar en cuenta corriente").waitFor();

    // Lo que se mandó: la foto achicada y cómo se le carga siempre, sin precios.
    assert.equal(mandado[0].modo, "venta_rapida");
    assert.equal(mandado[0].fotos[0].tipo, "image/jpeg");
    assert.deepEqual(mandado[0].historial, ["20 azules: 122.4 kg", "30 azules: 180.7 kg; 4 españoles: 10.7 kg"]);
    const medida = await p.evaluate(async (d) => { const i = new Image(); i.src = "data:image/jpeg;base64," + d; await i.decode(); return [i.naturalWidth, i.naturalHeight]; }, mandado[0].fotos[0].datos);
    assert.deepEqual(medida, [1350, 1800]);

    const valores = (ph) => p.locator(`input[placeholder="${ph}"]`).evaluateAll((l) => l.map((e) => e.value));
    assert.deepEqual(await valores("Producto"), ["25 azules", "4 españoles", "6 panceta doble"]);
    assert.deepEqual(await valores("Cant."), ["151,3", "10,7", "13,2"]);
    assert.deepEqual(await valores("Precio"), ["6.150", "15.500", ""], "el último precio de azules, el escrito, y sin inventar el que falta");
    // El precio entra entero en su campo: en el iPhone se veía "6.15" en vez de "6.150".
    const medidas = await p.locator(`input[placeholder="Precio"]`).evaluateAll((l) => l.map((e) => [e.scrollWidth, e.clientWidth]));
    assert.ok(medidas.every(([texto, campo]) => texto <= campo && campo >= 80), "precio sin cortar: " + JSON.stringify(medidas));
    const notas = await p.locator("[data-lec-nota]").allInnerTexts();
    assert.match(notas[0], /Dice: «25 azules 151,3»[^]*Precio: el último que le cobraste/);
    assert.match(notas[1], /El último que le cobraste fue \$14\.750/);
    assert.match(notas[2], /Revisar: no se lee bien la coma · falta el precio/);
    assert.match(await p.locator("[data-lec-aviso]").innerText(), /El pedido dice 09\/11\/2026/);
    if (process.env.FOTO) await p.screenshot({ path: process.env.FOTO + "/lector-2.png" });

    // Con un renglón en amarillo, pregunta antes de registrar; nada se guardó todavía.
    await p.locator('input[placeholder="Precio"]').nth(2).fill("9990");
    await boton(p, "Registrar venta").click();
    await p.getByText("Queda un renglón sin revisar").waitFor();
    await boton(p, "Revisar").click();
    assert.equal(nuevos(await h.dump()).length, 0);
    await boton(p, "✓ Revisado").click();
    await boton(p, "Registrar venta").click();

    const db = await esperar(h, (d) => nuevos(d).length === 1 && Object.keys(d.cc_movimientos || {}).length === 1);
    const v = nuevos(db)[0];
    assert.equal(v.origen, "venta_rapida");
    assert.deepEqual(v.items, [
      { producto: "25 azules", cantidad: 151.3, unidad: "kg", precio: 6150, kgReal: 151.3 },
      { producto: "4 españoles", cantidad: 10.7, unidad: "kg", precio: 15500, kgReal: 10.7 },
      { producto: "6 panceta doble", cantidad: 13.2, unidad: "kg", precio: 9990, kgReal: 13.2 },
    ]);
    const total = Math.round(151.3 * 6150 + 10.7 * 15500 + 13.2 * 9990);
    assert.equal(db.cuentas_corrientes.cg.saldo, 1000 + total);

    // Queda listo para el que sigue.
    await p.getByRole("button", { name: /Seleccioná un cliente/ }).waitFor();
    assert.equal(await p.getByRole("img", { name: "Foto 1" }).count(), 0);
    assert.deepEqual(erroresReales(h.errores), []);
  } finally {
    await h.close();
  }
});

test("pedido (Pizzeria Del Sol): con el texto propone pedido, abre Nuevo Pedido completo y lo guarda pendiente, sin datos del lector", async () => {
  const { h, p, mandado } = await abrir({ renglones: [
    renglon({ dice: "20 paletas", producto: "fiambre cocido de paleta de cerdo", cantidad: 20, unidad: "piezas" }),
    renglon({ dice: "2 cosas raras", producto: "Cosa rara", cantidad: 2, unidad: "unidades", obs: "chicas" }),
  ], fecha: "2026-11-12", observaciones: "Retira a la mañana", avisos: ["Hay un renglón tachado"] });
  try {
    await p.getByLabel("Texto del pedido").fill("Hola! 20 paletas y 2 cosas raras para el jueves");
    await elegirCliente(p, "Pizzeria Del Sol");
    assert.equal(await boton(p, "📋 Pedido con remito").getAttribute("aria-pressed"), "true");
    assert.equal(await p.locator("[data-lec-habitual]").innerText(), "Lo habitual: pedido con remito (2 de las últimas 2).");
    await boton(p, "Leer pedido").click();
    await p.getByText("Nuevo Pedido", { exact: true }).waitFor();
    assert.equal(mandado[0].modo, "pedido");
    assert.ok(mandado[0].catalogo["Paletas Cocidas"].includes("Fiambre Cocido de Paleta de Cerdo"));

    await p.getByRole("button", { name: /Pizzeria Del Sol/ }).waitFor();
    assert.equal(await p.locator('input[type="date"]').inputValue(), "2026-11-12");
    assert.equal(await p.locator("[data-lec-aviso]").innerText(), "⚠️ Hay un renglón tachado");
    assert.equal(await p.locator("[data-lec-duda]").count(), 1, "solo el que no está en el catálogo");
    await p.getByLabel("Cliente con cuenta corriente").and(p.locator(":checked")).waitFor();
    await boton(p, "Ver el pedido original").click();
    await p.getByText("Hola! 20 paletas y 2 cosas raras para el jueves").waitFor();
    if (process.env.FOTO) await p.screenshot({ path: process.env.FOTO + "/lector-3.png", fullPage: true });
    await boton(p, "✓ Guardar Pedido").click();
    await boton(p, "Está bien, guardar").click();

    const db = await esperar(h, (d) => nuevos(d).length === 1);
    const g = nuevos(db)[0];
    assert.deepEqual([g.cliente, g.estado, g.tipo, g.fechaEntrega, g.obs, g.cuentaCorriente, g.origen], ["Pizzeria Del Sol", "pendiente", "retiro", "2026-11-12", "Retira a la mañana", true, undefined]);
    assert.deepEqual(g.items, [
      { categoria: "Paletas Cocidas", producto: "Fiambre Cocido de Paleta de Cerdo", cantidad: "20", unidad: "piezas", obs: "" },
      { categoria: "Artículos Varios", producto: "Cosa rara", cantidad: "2", unidad: "unidades", obs: "chicas" },
    ]);
    assert.deepEqual(erroresReales(h.errores), []);
  } finally {
    await h.close();
  }
});

test("cuidados: avisa si una cantidad es disparatada o si el pedido ya está cargado, y si la lectura falla no se pierde lo cargado", async () => {
  const azules = (cantidad, producto = "20 azules") => ({ renglones: [renglon({ dice: "x", producto, cantidad })], fecha: null, observaciones: "", avisos: [] });
  const { h, p } = await abrir((n) => [
    { estado: 503, cuerpo: { error: "configurar" } },
    { renglones: [], fecha: null, observaciones: "", avisos: ["Es una foto de un perro."] },
    azules(1224),
    azules(99),
  ][n - 1]);
  try {
    // Sin nada cargado o sin cliente no se manda nada.
    await boton(p, "Leer pedido").click();
    await p.getByText("Cargá la foto o pegá el texto del pedido").waitFor();
    await p.getByLabel("Texto del pedido").fill("20 azules 122,4");
    await boton(p, "Leer pedido").click();
    await p.getByText("Elegí para qué cliente es").waitFor();
    await elegirCliente(p, "Bruno");

    await boton(p, "Leer pedido").click();
    await p.getByRole("alert").getByText("Falta conectar la inteligencia artificial").waitFor();
    assert.equal(await p.getByLabel("Texto del pedido").inputValue(), "20 azules 122,4");
    await boton(p, "Leer pedido").click();
    await p.getByRole("alert").getByText("No encontré productos en lo que cargaste. Es una foto de un perro.").waitFor();

    await boton(p, "Leer pedido").click();
    await p.locator("[data-lec-duda]").getByText("es mucho más de lo que lleva siempre").waitFor();
    await boton(p, "Cerrar").click();

    // Otro teléfono ya cargó lo mismo hoy.
    await h.sembrar({ pedidos: { g9: vr("2026-11-10", [{ producto: "20 azules", cantidad: 99, unidad: "kg", precio: 6150 }]) } });
    await p.waitForFunction(async () => { const m = await import("/js/fb.js"); return (await m.getDocs(m.collection(m.db, "pedidos"))).docs.some((d) => d.id === "g9"); });
    await boton(p, "Leer pedido").click();
    await p.getByText("Parece que ya está cargado").waitFor();
    await boton(p, "No cargar").click();
    await p.getByText("1. El pedido").waitFor();
    assert.equal(await p.getByText("Registrar en cuenta corriente").count(), 0);
  } finally {
    await h.close();
  }
});
