// Función de Netlify: /api/leads
//
// Le pasa al CRM los leads de la planilla de Google Sheets "Seguimiento Leads".
// La planilla tiene nombres y teléfonos: no es pública. Esta función la lee con
// una cuenta de servicio de Google (un usuario "robot" que solo puede VER esa
// planilla) y responde únicamente a un Director del CRM con la sesión iniciada.
//
// Variables de entorno (se cargan en Netlify, NUNCA en el repositorio):
//   LEADS_PLANILLA_ID          id de la planilla (lo que va entre /d/ y /edit)
//   GOOGLE_CUENTA_DE_SERVICIO  el archivo JSON de la clave de la cuenta de servicio, entero
//                              (tal cual o en base64)
//
// Sin dependencias: usa fetch y crypto de Node.
import crypto from "node:crypto";

const PROYECTO = "sersale-produccion";
const URL_LLAVES = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
const URL_ACCESO = "https://firestore.googleapis.com/v1/projects/" + PROYECTO + "/databases/(default)/documents/accesos/";
const URL_TOKEN = "https://oauth2.googleapis.com/token";
const URL_PLANILLA = "https://sheets.googleapis.com/v4/spreadsheets/";

// Encabezado de la planilla (sin acentos ni mayúsculas) → campo que recibe el CRM.
// Se busca por nombre y no por posición: si se agrega o se mueve una columna, sigue andando.
export const COLUMNAS = [
  ["nro", /^n[°ºo.]*$|^numero$/],
  ["nombre", /^nombre/],
  ["whatsapp", /^whatsapp|^telefono|^celular/],
  ["negocio", /^negocio/],
  ["tipo", /^tipo/],
  ["localidad", /^localidad/],
  ["volumen", /^volumen/],
  ["productos", /^productos/],
  ["urgencia", /^urgencia/],
  ["fecha", /^fecha/],
  ["enviado", /^enviado/],
  ["etiqueta", /^etiqueta/],
  ["estado", /^estado/],
  ["respuesta", /^ultima respuesta/],
  ["paso", /^proximo paso/],
];
const OBLIGATORIAS = ["nombre", "whatsapp", "estado"];

const plano = (s) => String(s == null ? "" : s).normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();

/** Filas de la planilla (la primera son los encabezados) → { leads } o { error, faltan }. */
export function leerFilas(filas) {
  const cab = (filas && filas[0]) || [];
  const donde = {};
  cab.forEach((titulo, i) => {
    const t = plano(titulo);
    const par = COLUMNAS.find(([campo, re]) => !(campo in donde) && re.test(t));
    if (par) donde[par[0]] = i;
  });
  const faltan = OBLIGATORIAS.filter((c) => !(c in donde));
  if (faltan.length) return { error: "columnas", faltan };
  const leads = [];
  for (let f = 1; f < filas.length; f++) {
    const fila = filas[f] || [];
    const lead = { fila: f + 1 };
    for (const [campo] of COLUMNAS) lead[campo] = campo in donde ? String(fila[donde[campo]] == null ? "" : fila[donde[campo]]).trim() : "";
    if (lead.nombre || lead.whatsapp || lead.negocio) leads.push(lead);
  }
  return { leads };
}

const b64u = (x) => Buffer.from(x).toString("base64url");
function parte(t) {
  try {
    return JSON.parse(Buffer.from(t, "base64url").toString("utf8"));
  } catch (e) {
    return null;
  }
}

let llaves = { vence: 0, lista: [] };
async function llavesDeFirebase(m) {
  if (llaves.vence > m.ahora() && llaves.lista.length) return llaves.lista;
  const res = await m.fetch(URL_LLAVES);
  if (!res.ok) throw new Error("llaves HTTP " + res.status);
  const d = await res.json();
  llaves = { vence: m.ahora() + 60 * 60 * 1000, lista: d.keys || [] };
  return llaves.lista;
}

/** Valida el pase de Firebase (firma, proyecto y vencimiento). Devuelve el uid o null. */
export async function uidDelPase(pase, m) {
  const p = String(pase || "").split(".");
  if (p.length !== 3) return null;
  const cab = parte(p[0]);
  const datos = parte(p[1]);
  if (!cab || !datos || cab.alg !== "RS256" || !cab.kid) return null;
  const seg = m.ahora() / 1000;
  if (datos.aud !== PROYECTO || datos.iss !== "https://securetoken.google.com/" + PROYECTO) return null;
  if (!(Number(datos.exp) > seg) || !(Number(datos.iat) <= seg + 300)) return null;
  if (typeof datos.sub !== "string" || !datos.sub || datos.sub.length > 128 || !/^[A-Za-z0-9_-]+$/.test(datos.sub)) return null;
  const jwk = (await llavesDeFirebase(m)).find((k) => k.kid === cab.kid);
  if (!jwk) return null;
  const ok = crypto.verify("RSA-SHA256", Buffer.from(p[0] + "." + p[1]), crypto.createPublicKey({ key: jwk, format: "jwk" }), Buffer.from(p[2], "base64url"));
  return ok ? datos.sub : null;
}

/** La cuenta sola no alcanza (cualquiera puede crearse una): tiene que ser un Director activo. */
export async function esDirector(uid, pase, m) {
  const res = await m.fetch(URL_ACCESO + encodeURIComponent(uid), { headers: { Authorization: "Bearer " + pase } });
  if (res.status === 404 || res.status === 403 || res.status === 401) return false;
  if (!res.ok) throw new Error("accesos HTTP " + res.status);
  const f = (await res.json()).fields || {};
  return !!(f.activo && f.activo.booleanValue === true && f.rol && f.rol.stringValue === "director");
}

let google = { vence: 0, token: "" };
async function paseDeGoogle(cuenta, m) {
  if (google.vence > m.ahora() + 60000 && google.token) return google.token;
  const seg = Math.floor(m.ahora() / 1000);
  const base = b64u(JSON.stringify({ alg: "RS256", typ: "JWT" })) + "." +
    b64u(JSON.stringify({ iss: cuenta.client_email, scope: "https://www.googleapis.com/auth/spreadsheets.readonly", aud: URL_TOKEN, iat: seg, exp: seg + 3600 }));
  const firma = crypto.sign("RSA-SHA256", Buffer.from(base), cuenta.private_key).toString("base64url");
  const res = await m.fetch(URL_TOKEN, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: base + "." + firma }).toString(),
  });
  if (!res.ok) throw new Error("google HTTP " + res.status);
  const d = await res.json();
  google = { vence: m.ahora() + (Number(d.expires_in) || 3600) * 1000, token: d.access_token };
  return google.token;
}

function responder(estado, cuerpo) {
  return new Response(JSON.stringify(cuerpo), { status: estado, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
}

/** `m` = { fetch, env, ahora }: se inyecta para poder probarla sin salir a internet. */
export async function manejar(req, m) {
  if (req.method !== "GET") return responder(405, { error: "metodo" });
  const pase = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  let uid = null;
  try {
    uid = pase ? await uidDelPase(pase, m) : null;
    if (!uid) return responder(401, { error: "sesion" });
    if (!(await esDirector(uid, pase, m))) return responder(403, { error: "permiso" });
  } catch (e) {
    console.error("leads: no se pudo validar la sesión:", e && e.message);
    return responder(502, { error: "validar" });
  }

  const id = m.env.LEADS_PLANILLA_ID;
  let cuenta = null;
  // El JSON de la clave, tal cual o en base64 (así se carga por consola sin líos de comillas).
  const cruda = String(m.env.GOOGLE_CUENTA_DE_SERVICIO || "").trim();
  try {
    cuenta = JSON.parse(cruda.startsWith("{") ? cruda : Buffer.from(cruda, "base64").toString("utf8"));
  } catch (e) {}
  if (!id || !cuenta || !cuenta.client_email || !cuenta.private_key) return responder(503, { error: "configurar" });

  try {
    const res = await m.fetch(URL_PLANILLA + encodeURIComponent(id) + "/values/" + encodeURIComponent("A1:Z1000") + "?majorDimension=ROWS", {
      headers: { Authorization: "Bearer " + (await paseDeGoogle(cuenta, m)) },
    });
    // 403/404: la planilla no está compartida con la cuenta de servicio (o el id está mal).
    if (res.status === 403 || res.status === 404) return responder(503, { error: "compartir", cuenta: cuenta.client_email });
    if (!res.ok) throw new Error("planilla HTTP " + res.status);
    const leido = leerFilas((await res.json()).values || []);
    if (leido.error) return responder(500, leido);
    return responder(200, { leads: leido.leads, leidoEn: new Date(m.ahora()).toISOString() });
  } catch (e) {
    console.error("leads: no se pudo leer la planilla:", e && e.message);
    return responder(502, { error: "planilla" });
  }
}

export default (req) => manejar(req, { fetch, env: process.env, ahora: Date.now });
export const config = { path: "/api/leads" };
