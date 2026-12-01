// Leads (leads.html + netlify/functions/leads.mjs): pantalla de solo lectura con
// la planilla de seguimiento de leads. La función solo le responde a un Director
// con sesión; la planilla se lee con una cuenta de servicio.
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { launch, erroresReales } from "./lib/harness.mjs";
import { manejar, leerFilas } from "../netlify/functions/leads.mjs";

// ───────────── La función ─────────────
const CAB = ["N°", "Nombre", "WhatsApp", "Negocio", "Tipo", "Localidad (estimada por característica)", "Volumen mensual", "Productos de interés", "Urgencia", "Fecha 1er contacto", "Enviado", "Etiqueta Lead", "Estado", "Última respuesta del lead", "Próximo paso"];
const FILAS = [
  CAB,
  ["1", "Laura Benítez", "+54 9 11 5555-0001", "Parrilla El Fogón", "Restaurante", "Lanús", "300 kg", "Vacío, entraña", "Alta", "28/11/2026", "Catálogo", "Caliente", "Respondió", "Pasame precios de vacío", "Mandar catálogo"],
  ["2", "Diego Farías", "3415550002", "Distribuidora DF", "Mayorista", "Rosario", "", "", "Media", "28/11/2026", "Catálogo", "", "Respondió - propone representación", "Quiero representarlos", "Definir si interesa"],
  ["3", "Los Primos", "011 5555-0003", "Carnicería Los Primos", "Carnicería", "Quilmes", "", "", "", "29/11/2026", "Catálogo", "", "Contactado - sin respuesta"],
  ["4", "Ana Ruiz", "1155550004", "", "", "", "", "", "", "", "", "", "Descartado", "No me interesa", ""],
  [],
];

const llave = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const robot = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const AHORA = Date.parse("2026-12-01T12:00:00Z");
const b64u = (x) => Buffer.from(x).toString("base64url");
function pase(uid, cambios = {}, firmante = llave.privateKey) {
  const seg = AHORA / 1000;
  const base = b64u(JSON.stringify({ alg: "RS256", kid: "k1", typ: "JWT" })) + "." +
    b64u(JSON.stringify({ iss: "https://securetoken.google.com/sersale-produccion", aud: "sersale-produccion", sub: uid, iat: seg - 60, exp: seg + 3000, ...cambios }));
  return base + "." + crypto.sign("RSA-SHA256", Buffer.from(base), firmante).toString("base64url");
}
const json = (estado, cuerpo) => new Response(JSON.stringify(cuerpo), { status: estado, headers: { "Content-Type": "application/json" } });
/** Internet de mentira para la función. Anota a quién se llamó. */
function mundo({ accesos = { "uid-nacho": { activo: true, rol: "director" } }, planilla = () => json(200, { values: FILAS }), env } = {}) {
  const llamadas = [];
  return {
    llamadas,
    ahora: () => AHORA,
    env: env || { LEADS_PLANILLA_ID: "planilla-1", GOOGLE_CUENTA_DE_SERVICIO: JSON.stringify({ client_email: "robot@prueba.iam.gserviceaccount.com", private_key: robot.privateKey.export({ type: "pkcs8", format: "pem" }) }) },
    fetch: async (url, opts = {}) => {
      url = String(url);
      llamadas.push({ url, opts });
      if (url.includes("/jwk/securetoken")) return json(200, { keys: [{ ...llave.publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS256", use: "sig" }] });
      if (url.includes("/documents/accesos/")) {
        const a = accesos[decodeURIComponent(url.split("/accesos/")[1])];
        return a ? json(200, { fields: { activo: { booleanValue: a.activo }, rol: { stringValue: a.rol } } }) : json(404, { error: {} });
      }
      if (url.startsWith("https://oauth2.googleapis.com/token")) {
        const afirmacion = new URLSearchParams(opts.body).get("assertion").split(".");
        assert.ok(crypto.verify("RSA-SHA256", Buffer.from(afirmacion[0] + "." + afirmacion[1]), robot.publicKey, Buffer.from(afirmacion[2], "base64url")), "el pedido a Google va firmado por la cuenta de servicio");
        assert.equal(JSON.parse(Buffer.from(afirmacion[1], "base64url")).scope, "https://www.googleapis.com/auth/spreadsheets.readonly", "solo lectura");
        return json(200, { access_token: "pase-google", expires_in: 3600 });
      }
      if (url.startsWith("https://sheets.googleapis.com/")) return planilla(url, opts);
      throw new Error("pedido inesperado: " + url);
    },
  };
}
const pedir = (m, p, metodo = "GET") => manejar(new Request("https://crm.test/api/leads", { method: metodo, headers: p ? { Authorization: "Bearer " + p } : {} }), m);

test("función: a un Director con sesión le pasa los leads de la planilla, leída en solo lectura", async () => {
  const m = mundo();
  const res = await pedir(m, pase("uid-nacho"));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-store");
  const d = await res.json();
  assert.equal(d.leads.length, 4, "las filas vacías no cuentan");
  assert.deepEqual(d.leads[0], { fila: 2, nro: "1", nombre: "Laura Benítez", whatsapp: "+54 9 11 5555-0001", negocio: "Parrilla El Fogón", tipo: "Restaurante", localidad: "Lanús", volumen: "300 kg", productos: "Vacío, entraña", urgencia: "Alta", fecha: "28/11/2026", enviado: "Catálogo", etiqueta: "Caliente", estado: "Respondió", respuesta: "Pasame precios de vacío", paso: "Mandar catálogo" });
  assert.deepEqual([d.leads[2].respuesta, d.leads[2].paso], ["", ""], "las celdas que faltan al final de la fila quedan vacías");
  const hoja = m.llamadas.find((l) => l.url.startsWith("https://sheets.googleapis.com/"));
  assert.ok(hoja.url.includes("/spreadsheets/planilla-1/values/"));
  assert.equal(hoja.opts.headers.Authorization, "Bearer pase-google");
  assert.equal(hoja.opts.method || "GET", "GET", "nunca escribe en la planilla");
  // La clave también se puede cargar en base64.
  const b = mundo();
  b.env = { ...b.env, GOOGLE_CUENTA_DE_SERVICIO: Buffer.from(b.env.GOOGLE_CUENTA_DE_SERVICIO).toString("base64") };
  assert.equal((await pedir(b, pase("uid-nacho"))).status, 200);
});

test("función: sin sesión, con un pase trucho o sin ser Director no entrega nada y ni siquiera lee la planilla", async () => {
  const otra = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const casos = [
    [null, 401],
    ["no.es.un-pase", 401],
    [pase("uid-nacho", {}, otra.privateKey), 401], // firmado por otro
    [pase("uid-nacho", { aud: "otro-proyecto" }), 401],
    [pase("uid-nacho", { exp: AHORA / 1000 - 10 }), 401], // vencido
    [pase("uid-colado"), 403], // cuenta creada por cualquiera, sin accesos/{uid}
    [pase("uid-operario"), 403],
    [pase("uid-baja"), 403],
  ];
  for (const [p, estado] of casos) {
    const m = mundo({ accesos: { "uid-nacho": { activo: true, rol: "director" }, "uid-operario": { activo: true, rol: "operario" }, "uid-baja": { activo: false, rol: "director" } } });
    const res = await pedir(m, p);
    assert.equal(res.status, estado, String(p).slice(0, 30));
    assert.equal("leads" in (await res.json()), false);
    assert.equal(m.llamadas.some((l) => /sheets\.googleapis|oauth2\.googleapis/.test(l.url)), false, "no se toca la planilla");
  }
  assert.equal((await pedir(mundo(), pase("uid-nacho"), "POST")).status, 405);
});

test("función: avisa con claridad si falta configurar, si la planilla no está compartida o si le cambiaron las columnas", async () => {
  let res = await pedir(mundo({ env: {} }), pase("uid-nacho"));
  assert.deepEqual([res.status, await res.json()], [503, { error: "configurar" }]);
  res = await pedir(mundo({ env: { LEADS_PLANILLA_ID: "x", GOOGLE_CUENTA_DE_SERVICIO: "esto no es json" } }), pase("uid-nacho"));
  assert.deepEqual([res.status, await res.json()], [503, { error: "configurar" }]);
  res = await pedir(mundo({ planilla: () => json(403, { error: {} }) }), pase("uid-nacho"));
  assert.deepEqual([res.status, await res.json()], [503, { error: "compartir", cuenta: "robot@prueba.iam.gserviceaccount.com" }]);
  res = await pedir(mundo({ planilla: () => json(200, { values: [["Nombre", "Negocio"], ["Laura", "El Fogón"]] }) }), pase("uid-nacho"));
  assert.deepEqual([res.status, await res.json()], [500, { error: "columnas", faltan: ["whatsapp", "estado"] }]);
  res = await pedir(mundo({ planilla: () => json(500, {}) }), pase("uid-nacho"));
  assert.deepEqual([res.status, await res.json()], [502, { error: "planilla" }]);
});

test("función: las columnas se buscan por nombre, así que moverlas o agregar una no rompe nada", () => {
  const r = leerFilas([["Estado", "Columna nueva", "WHATSAPP", "nombre ", "Próximo Paso"], ["Respondió", "x", "1155550001", "Laura", "Llamar"]]);
  assert.deepEqual([r.leads[0].nombre, r.leads[0].whatsapp, r.leads[0].estado, r.leads[0].paso, r.leads[0].negocio], ["Laura", "1155550001", "Respondió", "Llamar", ""]);
});

// ───────────── La pantalla ─────────────
const LEADS = leerFilas(FILAS).leads;
async function abrir(responder, opts = {}) {
  const h = await launch({ rol: "director", etiqueta: "leads", ...opts });
  const pedidos = [];
  await h.page.route("**/api/leads", async (route) => {
    pedidos.push(route.request());
    return responder(route, pedidos.length);
  });
  await h.ir("leads.html");
  return { h, p: h.page, pedidos };
}
const ok = (route, leads = LEADS) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ leads, leidoEn: "2026-11-10T13:20:00.000Z" }) });
const chips = (p) => p.locator("#lea-chips button").evaluateAll((bs) => bs.map((b) => [b.innerText, b.getAttribute("aria-pressed")]));

test("pantalla: arriba los que hay que atender, con su estado, última respuesta, próximo paso y el botón de WhatsApp", async () => {
  const { h, p, pedidos } = await abrir((route) => ok(route));
  try {
    await p.locator("[data-lead]").first().waitFor();
    assert.match(pedidos[0].headers().authorization || "", /^Bearer [\w-]+\.[\w-]+\.[\w-]*$/, "manda el pase de la cuenta");
    assert.deepEqual(await chips(p), [["Para atender (2)", "true"], ["Sin respuesta (1)", "false"], ["Descartados (1)", "false"], ["Todos (4)", "false"]]);
    assert.match(await p.locator("#lea-sub").innerText(), /^4 leads · leído /i);
    assert.equal(await p.locator("[data-lead]").count(), 2);
    const laura = p.locator("[data-lead]", { hasText: "Laura Benítez" });
    for (const t of ["Parrilla El Fogón · Restaurante", "Lanús · 300 kg · urgencia alta", "Le interesa: Vacío, entraña", "Primer contacto: 28/11/2026", "Pasame precios de vacío", "Mandar catálogo"]) await laura.getByText(t).waitFor();
    assert.equal((await laura.locator(".est").innerText()).toLowerCase(), "respondió");
    assert.equal(await laura.getByRole("link", { name: "Abrir el WhatsApp de Laura Benítez" }).getAttribute("href"), "https://wa.me/5491155550001");
    // Un número local de 10 dígitos sale con el 54 9 adelante.
    assert.equal(await p.locator("[data-lead]", { hasText: "Diego Farías" }).locator("a.wa").getAttribute("href"), "https://wa.me/5493415550002");

    await p.getByRole("button", { name: "Todos (4)" }).click();
    assert.deepEqual(await p.locator("[data-lead] .lead-n").allInnerTexts(), ["Laura Benítez", "Diego Farías", "Los Primos", "Ana Ruiz"]);
    assert.equal(await p.locator("[data-lead]", { hasText: "Los Primos" }).locator("a.wa").getAttribute("href"), "https://wa.me/5491155550003");
    await p.getByRole("button", { name: "Descartados (1)" }).click();
    assert.deepEqual(await p.locator("[data-lead] .lead-n").allInnerTexts(), ["Ana Ruiz"]);
    // Solo lectura: no hay nada para editar ni se escribió nada en la base.
    assert.equal(await p.locator(".con input, .con textarea, .con select").count(), 0);
    assert.deepEqual(erroresReales(h.errores), []);
    assert.deepEqual(h.inesperados, []);
  } finally {
    await h.close();
  }
});

test("pantalla: «Actualizar» vuelve a leer, lo que viene de la planilla no se ejecuta, y sin señal queda lo último leído con su aviso", async () => {
  const malo = [{ ...LEADS[0], nombre: '<img src=x onerror="window.__colado=1">', respuesta: "<b>hola</b>" }];
  const red = { modo: "ok" };
  const { h, p, pedidos } = await abrir((route, n) => (red.modo === "caida" ? route.abort("connectionfailed") : ok(route, n === 1 ? LEADS : malo)));
  try {
    await p.locator("[data-lead]", { hasText: "Laura Benítez" }).waitFor();
    await p.getByRole("button", { name: "Actualizar" }).click();
    await p.locator("[data-lead]", { hasText: "<b>hola</b>" }).waitFor();
    assert.equal(pedidos.length, 2);
    assert.equal(await p.evaluate(() => window.__colado || document.querySelector("#lea-lista img, #lea-lista b")), null);

    red.modo = "caida";
    await p.reload();
    await p.locator("#lea-aviso", { hasText: "No se pudo leer la planilla. Revisá la señal y tocá «Actualizar». Abajo está lo último que se leyó" }).waitFor();
    await p.locator("[data-lead]", { hasText: "<b>hola</b>" }).waitFor();
    red.modo = "ok";
    await p.getByRole("button", { name: "Actualizar" }).click();
    await p.waitForFunction(() => !document.querySelector("#lea-aviso .aviso"));
  } finally {
    await h.close();
  }
});

test("pantalla: explica qué falta cuando la planilla no está conectada o compartida, o cuando la sesión no sirve", async () => {
  const casos = [
    [503, { error: "configurar" }, "Falta conectar la planilla de leads."],
    [503, { error: "compartir", cuenta: "robot@prueba.iam.gserviceaccount.com" }, "robot@prueba.iam.gserviceaccount.com"],
    [401, { error: "sesion" }, "salí del sistema e ingresá de nuevo"],
    [500, { error: "columnas", faltan: ["estado"] }, "La planilla cambió"],
    [404, null, "No se pudo leer la planilla."],
  ];
  let caso = casos[0];
  const { h, p } = await abrir((route) => route.fulfill({ status: caso[0], contentType: "application/json", body: caso[1] ? JSON.stringify(caso[1]) : "no encontrado" }));
  try {
    for (caso of casos) {
      await p.getByRole("button", { name: "Actualizar" }).click();
      await p.locator("#lea-aviso .aviso.mal", { hasText: caso[2] }).waitFor();
      assert.equal(await p.locator("[data-lead]").count(), 0);
    }
  } finally {
    await h.close();
  }
});

test("Leads se abre desde Inicio, solo para el Director", async () => {
  const h = await launch({ rol: "director", etiqueta: "leads-inicio" });
  try {
    await h.page.route("**/api/leads", (route) => ok(route));
    await h.ir("index.html");
    await h.page.locator("a.mod", { hasText: "Leads" }).click();
    await h.page.waitForURL(/leads\.html$/);
    await h.page.locator("[data-lead]").first().waitFor();
  } finally {
    await h.close();
  }
  const o = await launch({ rol: "operario", etiqueta: "leads-op" });
  try {
    await o.page.goto(o.origin + "/leads.html");
    await o.page.waitForURL(/pedidos\.html$/);
  } finally {
    await o.close();
  }
});
