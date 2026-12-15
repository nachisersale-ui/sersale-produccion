// Planilla del depósito: cada una queda guardada y la siguiente dice qué hay de nuevo,
// qué cambió y qué ya no va desde la anterior, para apartar solo lo que falta.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { launch, erroresReales } from "./lib/harness.mjs";
import { buildSeed } from "./lib/seed.mjs";

const pad = (n) => String(n).padStart(2, "0");
const reserva = (i, extra) => ({ fechaReserva: "2026-11-02", cliente: "Cliente " + pad(i), contacto: "", item: "LECHÓN", kg: 10, precioKg: 14500, sena: 0, fechaRetiro: "2026-12-24", obs: "", sucursal: "patricios", estado: "pendiente", creadoEn: `2026-11-02T10:00:${pad(i)}.000Z`, creadoPor: "nacho", ...extra });

async function abrir(reservas, reglas) {
  const seed = buildSeed();
  seed.reservas = reservas;
  const h = await launch({ rol: "director", etiqueta: "rsv-nov", seed, reglas });
  await h.ir("pedidos.html");
  await h.page.getByText("Reservas fin de año").first().click();
  await h.page.getByRole("button", { name: "🖨️ Planilla para el depósito" }).waitFor();
  return h;
}
async function imprimir(h, nombre) {
  const [d] = await Promise.all([h.page.waitForEvent("download"), h.page.getByRole("button", { name: "🖨️ Planilla para el depósito" }).click()]);
  const crudo = fs.readFileSync(await d.path());
  if (process.env.PDF_DIR) fs.writeFileSync(process.env.PDF_DIR + "/" + nombre + ".pdf", crudo);
  const t = crudo.toString("latin1");
  return {
    textos: [...t.matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)].map((m) => m[1].replace(/\\(.)/g, "$1")),
    sombreadas: [...t.matchAll(/[\d.-]+ [\d.-]+ ([\d.-]+) ([\d.-]+) re\s+B/g)].filter((m) => Math.abs(Math.abs(m[1]) - Math.abs(m[2])) < 0.01).length,
  };
}
const planillas = async (h) => Object.values((await h.dump()).reservas_planillas || {});
async function esperarPlanillas(h, n) {
  for (let i = 0; i < 100; i++) {
    if ((await planillas(h)).length === n) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.equal((await planillas(h)).length, n);
}
const enBase = (h, cambios) => h.page.evaluate(async (cambios) => {
  const m = await import("/js/fb.js");
  for (const [id, datos] of cambios) {
    const ref = m.doc(m.db, "reservas", id);
    if (datos === null) await m.deleteDoc(ref); else await m.setDoc(ref, datos, { merge: true });
  }
}, cambios);
/** Los textos del renglón de novedades de un cliente: rótulo, cliente, ítem, kilos, retiro y nota. */
const renglon = (r, cliente) => { const i = r.textos.indexOf(cliente); return r.textos.slice(i - 1, i + 5); };

test("la segunda planilla arranca con las novedades desde la primera, y repetirla no las pierde", async () => {
  const h = await abrir({ r1: reserva(1), r2: reserva(2), r3: reserva(3), r4: reserva(4), r5: reserva(5) });
  try {
    const primera = await imprimir(h, "nov-1");
    assert.ok(!primera.textos.some((x) => /NOVEDADES|NUEVA|CAMBI/.test(x)), "la primera no tiene con qué compararse");
    await esperarPlanillas(h, 1);
    const g = (await planillas(h))[0];
    assert.deepEqual([g.reservas, g.novedades, g.sucursal, g.dia, Object.keys(g.impresas).length], [5, 0, "", null, 5]);
    assert.ok(!/precio|sena|contacto/i.test(JSON.stringify(g)), "sin precios, señas ni teléfonos");
    await h.page.locator("[data-rsn-ultima]").getByText("Sin novedades desde entonces").waitFor();

    await enBase(h, [
      ["r6", reserva(6, { cantidad: 2, kg: 8, kgHasta: 9, obs: "Sin cabeza" })], // nueva
      ["r2", { kg: 12, sena: 5000 }], // cambió lo que hay que apartar
      ["r3", { fechaRetiro: "2026-12-31" }], // cambió el día, no los kilos
      ["r4", null], // se eliminó
      ["r5", { estado: "entregada" }], // se la llevó: no es novedad
      ["r1", { precioKg: 15000, sena: 9000 }], // al depósito no le cambia nada
    ]);
    await h.page.locator("[data-rsn-ultima]").getByText("4 novedades sin imprimir").waitFor();
    const segunda = await imprimir(h, "nov-2");
    const verificar = (r) => {
      assert.ok(r.textos.some((x) => /^desde la planilla del 10\/11\/2026 10:3\d {2}\xb7 {2}1 nueva, 2 con cambios, 1 ya no va$/.test(x)), r.textos.slice(0, 8).join(" | "));
      assert.ok(r.textos.includes("Hay que sumar  LECH\xd3N: 2 de 8 a 9 kg"));
      assert.deepEqual(renglon(r, "Cliente 06"), ["NUEVA", "Cliente 06", "LECH\xd3N", "2 \xd7 8 a 9 kg", "24/12", "Parque Patricios \xb7 Sin cabeza"]);
      assert.deepEqual(renglon(r, "Cliente 02"), ["CAMBI\xd3", "Cliente 02", "LECH\xd3N", "12 kg", "24/12", "Parque Patricios \xb7 eran 10 kg"]);
      assert.deepEqual(renglon(r, "Cliente 03").slice(0, 5), ["CAMBI\xd3", "Cliente 03", "LECH\xd3N", "10 kg", "31/12"]);
      assert.ok(r.textos.some((x) => /retiraba 24\/12/.test(x)));
      assert.equal(renglon(r, "Cliente 04")[0], "YA NO VA");
      assert.ok(!r.textos.includes("Cliente 05"));
      assert.equal(r.textos.filter((x) => x === "Cliente 01").length, 1, "sin cambios: solo en el detalle");
      assert.equal(r.sombreadas, 3, "las 2 nuevas y la que cambió de kilos, para tachar");
    };
    verificar(segunda);
    await esperarPlanillas(h, 2);
    await h.page.locator("[data-rsn-ultima]").getByText("Sin novedades desde entonces").waitFor();

    // Se toca el botón otra vez sin que haya cambiado nada: sale igual y no cuenta como otra.
    verificar(await imprimir(h, "nov-3"));
    await h.page.getByText("No cambió nada desde la última").waitFor();
    assert.equal((await planillas(h)).length, 2);

    // Se emitió pero no se imprimió: se olvida y la próxima vuelve a traer lo mismo.
    await h.page.getByRole("button", { name: "No la imprimí" }).click();
    await h.page.getByRole("button", { name: "Sí, olvidarla" }).click();
    await h.page.locator("[data-rsn-ultima]").getByText("4 novedades sin imprimir").waitFor();
    await esperarPlanillas(h, 1);
    if (process.env.PDF_DIR) await h.page.screenshot({ path: process.env.PDF_DIR + "/nov-pantalla.png" });
    assert.deepEqual(erroresReales(h.errores), []);
  } finally {
    await h.close();
  }
});

test("por sucursal y por día: lo que nunca se imprimió no es 'nuevo', y cada hoja trae solo lo suyo", async () => {
  const h = await abrir({ r1: reserva(1) });
  try {
    const r = await h.page.evaluate((lista) => {
      const [p1, p2, c1] = lista;
      const hacer = (todas, ultima, suc, dia) => {
        const x = rsnComparar(todas.filter((r) => r.estado !== "entregada" && (!suc || r.sucursal === suc) && (dia === undefined || r.fechaRetiro === dia)), todas, ultima, suc, dia);
        return { doc: JSON.parse(JSON.stringify(x.doc)), guardar: x.guardar, nov: x.nov && x.nov.lista.map((n) => n.tipo + " " + n.r.cliente + (n.nota ? " (" + n.nota + ")" : "")) };
      };
      const uno = hacer([p1, c1], null, "patricios");
      const dos = hacer([p1, c1], uno.doc, "caballito"); // primera de Caballito
      const tres = hacer([p1, p2, c1], dos.doc, "caballito"); // lo nuevo es de Patricios
      const cuatro = hacer([p1, p2, c1], dos.doc, "patricios");
      const otraVez = hacer([p1, p2, c1], cuatro.doc, "patricios");
      const juntas = hacer([p1, p2, c1], cuatro.doc, ""); // primera de las dos juntas, todo ya impreso
      const mudada = { ...p1, sucursal: "caballito" };
      const seFue = hacer([mudada, p2, c1], cuatro.doc, "patricios");
      const llego = hacer([mudada, p2, c1], seFue.doc, "caballito");
      const soloDia = hacer([p1, p2, c1], null, "", "2026-12-24");
      const todo = hacer([p1, p2, c1, { ...p1, id: "otro", cliente: "Otro" }, { ...p1, id: "lejos", cliente: "Lejos", fechaRetiro: "2026-12-31" }], soloDia.doc, "");
      return Object.fromEntries(Object.entries({ uno, dos, tres, cuatro, otraVez, juntas, seFue, llego, soloDia, todo }).map(([k, v]) => [k, [v.guardar, v.nov]]));
    }, [{ id: "p1", ...reserva(1) }, { id: "p2", ...reserva(2) }, { id: "c1", ...reserva(3, { sucursal: "caballito" }) }]);
    assert.deepEqual(r, {
      uno: [true, null],
      dos: [true, null],
      tres: [false, []],
      cuatro: [true, ["nueva Cliente 02"]],
      otraVez: [false, ["nueva Cliente 02"]],
      juntas: [true, null],
      seFue: [true, ["baja Cliente 01 (ahora retira por Caballito)"]],
      llego: [true, ["nueva Cliente 01"]],
      soloDia: [true, null],
      todo: [true, ["nueva Otro"]],
    });
  } finally {
    await h.close();
  }
});

test("sin poder consultar la última planilla, sale completa, avisa y no guarda nada", async () => {
  const h = await abrir({ r1: reserva(1), r2: reserva(2) }, `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /{coleccion}/{documento=**} { allow read: if coleccion != 'reservas_planillas'; allow write: if true; }
  }
}`);
  try {
    const r = await imprimir(h, "nov-sin");
    assert.ok(r.textos.includes("Cliente 01") && r.textos.includes("Cliente 02"));
    assert.ok(!r.textos.some((x) => /NOVEDADES/.test(x)));
    await h.page.getByText("sin marcar las novedades").waitFor();
    assert.equal((await planillas(h)).length, 0);
  } finally {
    await h.close();
  }
});
