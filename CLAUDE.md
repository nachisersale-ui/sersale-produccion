# CRM Frigorífico Sersale — contexto para trabajar en este repositorio

Sistema interno de pedidos, clientes, cuentas corrientes, reservas, producción y
ventas. Se usa todo el día desde iPhones (Safari o instalado en la pantalla de
inicio). Es un sitio estático en Netlify que habla directo con Firestore.

El código vive en `crm/`. Antes de tocar nada: `crm/README.md` y
`crm/docs/GUIA-DE-CAMBIOS.md` (sus reglas son obligatorias). Los archivos sueltos
de la raíz (`App.js`, `firebase.js`, `index.html`) son anteriores y no se usan.

## Reglas que no se negocian

- **El sitio real (`crm-frigorifico-sersale.netlify.app`) se publica solo con la
  suite de pruebas pasando.** Desde el 25/11/2026 el dueño autorizó publicar
  directo en el real (y en `sersale-crm-prueba.netlify.app`) cuando un cambio que
  él pidió pasa las pruebas, sin pedirle OK cada vez; después se le avisa la
  versión. Si algo falla, no se publica y se le avisa. Esto no cubre aplicar las
  reglas de Firestore ni cambios masivos de datos: eso sigue pidiendo su OK.
- **El sitio de prueba usa la base de datos REAL.** Lo que se cargue ahí queda
  en producción. Las pruebas automáticas no: corren contra un emulador.
- **Babel queda fijo en 7.26.4** (`@babel/standalone`). La versión 8 rompió el
  sitio.
- **No se cambian nombres ni formatos de campos ya guardados** en Firestore. Los
  campos nuevos son opcionales y los documentos viejos tienen que seguir andando.
- **Cada arreglo lleva su prueba**: que falle con el código anterior y pase con
  el nuevo.
- Se trabaja en la rama `claude/bold-hypatia-asn7p9`. No se abre un pull request
  salvo que lo pidan.
- Este repositorio es público: acá no van claves, tokens ni datos de clientes.

## Cómo le sirve al dueño

- Español rioplatense, directo y corto. Trabaja casi siempre desde el iPhone.
- Montos como `$8.990`; kilos con coma (`30,4 kg`).
- Primero diseño y plan, después código. La IA sugiere; decide una persona.
- Avisar con claridad qué quedó publicado y dónde, y qué no se pudo verificar.

## Armar, probar, publicar

```
cd crm
npm install
node build.mjs                         # src → dist (lo que se publica)
node tests/run.mjs                     # toda la suite (unos 15 minutos)
node tests/run.mjs tests/reservas.test.mjs
```

- Las pruebas necesitan Node 22, Java 21 (emulador de Firestore, se baja solo a
  `crm/.cache`) y Playwright con Chromium. Playwright no está en
  `package.json`: en la nube viene instalado; en una PC hay que instalarlo.
- `src/pedidos/*.jsx` y `src/produccion/*.jsx` se concatenan y se compilan como
  UN solo script: los nombres de nivel superior son globales compartidos y no
  se pueden repetir (usar un prefijo propio por archivo).
- Publicar en el sitio de prueba: `node build.mjs` y subir `crm/dist` al sitio
  `sersale-crm-prueba` de Netlify. Después verificar que
  `https://sersale-crm-prueba.netlify.app/version.json` muestre la versión que
  imprimió el build. El teléfono avisa "Hay una versión nueva del sistema".

## Estado al 18/11/2026

Hecho y publicado en el sitio de prueba (versión `86c5debb0f34`); el sitio real
sigue con la versión anterior a todo este trabajo:

- Cerca de 285 errores corregidos y 275 pruebas automáticas (detalle en
  `crm/docs/CAMBIOS.md` y `crm/docs/auditoria/`).
- App instalable, funciona sin señal, abre al instante (JSX precompilado).
- Kilos con decimales en todos los campos de kg.
- **Reservas de fin de año** (`crm/src/pedidos/07-reservas.jsx`, colección
  `reservas`): fecha del pedido, nombre (texto libre: son particulares, no los
  clientes del CRM), ítem, kilos o rango de kilos (`kg` y `kgHasta`), precio por
  kg, seña, fecha de retiro, contacto. Hoja "Reservas" en el backup.

**Publicado en el sitio real y en el de prueba el 24/11/2026, versión `d4d99a8f268f`** (tercera del día; suma Presupuestos con cotización, fotos, guardados y catálogo unificado: `crm/src/js/catalogo.js` se regenera con `crm/tools/sincronizar-catalogo.mjs` y `miniaturas-catalogo.ps1` desde `OneDrive\Documentos\Sersale - Catalogo mayorista\1 - Catalogo mayorista\catalogo` cada vez que cambian los precios. Antes, `7d169bef5df7`, que reemplazó a `1c00eda3253a` y sumó suma Reservas por día, por producto y por cliente, la planilla para el depósito y el formateo rápido de números). Primera publicación del día, versión
`1c00eda3253a`** (con OK del dueño, después de probarlo en el de prueba). Se
publica con `netlify deploy --no-build --dir crm/dist --site <id> --prod`
(Netlify CLI autorizado en la PC del dueño); el armado en Netlify falla por su
control de claves, que detecta la clave web pública de Firebase. Volver atrás:
en Netlify → Deploys, republicar el deploy anterior. Incluye:

- **Seguridad del acceso, etapa 1** (`crm/docs/SEGURIDAD.md`): cada teléfono
  ingresa con una cuenta de Firebase (`crm/src/js/cuenta.js`), PIN del depósito
  para el Operario y reglas listas en `crm/firestore.rules`. Las reglas NO
  están aplicadas: la base real sigue abierta hasta que el dueño lo decida.
- **Muestras** (`crm/src/pedidos/07-muestras.jsx`, colección `muestras`):
  certificado de entrega numerado (M-0001), firma con el dedo, PDF con original
  y duplicado, seguimiento de cada muestra por cliente, hoja en el backup.
- En esta PC (Windows) la suite completa se cuelga si corren varios archivos a
  la vez: correr los archivos de a uno (`node tests/run.mjs tests/x.test.mjs`).

**Catálogo en el CRM** (publicado en el sitio real y en el de prueba el
24/11/2026, versión `8196102ca389`, con OK del dueño tras probarlo en su iPhone):
`crm/src/catalogo.html` (solo Director, se entra desde Inicio) emite el catálogo
mayorista en PDF desde el teléfono, con el mismo diseño que el de la computadora.

- Aumento por porcentaje a todos o a algunos productos, redondeo, precio puntual
  por producto, versión sin precios, solo algunos productos, con o sin páginas de
  presentación. Cada emisión queda en la colección `catalogos` (hoja "Catalogos"
  en el backup).
- "Dejar estos precios como los nuevos precios base" escribe
  `config/catalogo_precios` {precios, vigencia}. Desde ahí esos precios le ganan a
  los del código, tanto en Catálogo como en Presupuestos: **los precios se
  cambian desde el CRM**, ya no hace falta resincronizar por un cambio de precios.
- El PDF lo dibuja `crm/src/js/catalogo-pdf.js` (jsPDF con Poppins y Montserrat
  incrustadas). Las páginas de presentación son imágenes ya armadas y las de
  productos se dibujan en el momento. Todo eso (`crm/src/catalogo-pdf/`, 4,4 MB) y
  `crm/src/js/catalogo-completo.js` se regeneran con
  `node tools/catalogo-recursos.mjs "<carpeta catalogo>" "<carpeta con subset-font y @expo-google-fonts>"`
  cuando cambian productos, fotos, textos o diseño del catálogo original.
- `catalogo-pdf/` se publica pero NO entra en la lista del service worker: para
  emitir un catálogo hace falta señal.

**Reservas: sucursal de retiro** (25/11/2026): campo opcional `sucursal`
("patricios" | "caballito") en la colección `reservas`. Se elige en el formulario,
se ve en cada reserva, hay botones para mirar una sucursal sola y la planilla del
depósito sale por sucursal. Las reservas sin el campo se leen de su observación
(`rsvSucursal`: "Senillosa"/"Caballito" → Caballito; si no, Parque Patricios). Las
10 reservas que había en la base real ya tienen el campo escrito (copia previa en
`C:\Users\nacho\sersale-respaldos\`, fuera del repositorio).

**Reservas: cantidad** (25/11/2026): campo opcional `cantidad` (null, 1 o falta
= una unidad). Con más de una ("2 lechones"), `kg` y `kgHasta` son los kilos DE
CADA UNA: totales de kilos, importes, "qué hay que tener" y la planilla
multiplican por la cantidad (`rsvCant`, `rsvKgTot`). Columna "Cantidad" en el
backup.

**Reservas: comprobante, canal y cambios trabados** (01/12/2026):

- Comprobante de reserva en PDF A5 (`crm/src/pedidos/07-reservas-comprobante.jsx`,
  prefijo `rsc`): junta lo pendiente del mismo cliente (mismo nombre y mismo
  contacto), con retiro, sucursal, seña y saldo. Botón "Comprobante" en cada
  reserva y botón "Enviar comprobante" en el aviso al guardar una nueva. No
  guarda nada y NO incluye las observaciones (son notas internas).
- Campo opcional `canal` ("presencial" | "whatsapp" | null): cómo vino a reservar.
- Entrega con remito (`crm/src/pedidos/07-reservas-entrega.jsx`, prefijo `rse`):
  botón "Remito" en cada reserva. Pendiente: abre la pantalla de entrega (peso
  real y precio de lo que se lleva, de todo lo pendiente del cliente), marca
  entregada y emite el remito en PDF A5. Agrega a la reserva `kgReal` (kilos
  reales de toda la reserva) y `remitoNro` ("R-AAMMDD-HHMM", sin contador para
  poder emitirse con mala señal). Entregada con remito: lo vuelve a mandar. No
  usa la colección `remitos` ni su numeración (no toca cuentas corrientes ni el
  panel). El botón "✓ Entregada" de siempre sigue igual, sin remito.
- El dueño reportó en su iPhone el cartel "Enviando N cambios…" colgado, con
  cambios que no llegaban a la base (causa no confirmada; sospecha: conexión
  muerta al volver a la app). Ahora `js/fb.js` reinicia la conexión si hay
  conexión y los cambios no salen (y al volver a la app), y a los 45 s el cartel
  pasa a rojo: "N cambios no se pudieron enviar · tocá acá para reintentar"
  (recarga la página; los cambios siguen en el teléfono y se envían al abrir).
  `cuenta.js`: si renovar el pase falla por algo que no es la red, se sigue sin
  pase en vez de trabar los envíos.

**Leads** (01/12/2026, versión `c36b10dbb14b` en el real y en el de prueba):
`crm/src/leads.html` (solo Director, desde Inicio), de SOLO LECTURA. Muestra la
planilla de Google Sheets "Seguimiento Leads Sersale" (la actualiza otra sesión
de Claude; el CRM no guarda leads en Firestore). La lee la primera función de
Netlify del sitio, `crm/netlify/functions/leads.mjs` (`/api/leads`, sin
dependencias): valida el pase de Firebase, exige `accesos/{uid}` de Director
activo y lee la planilla con una cuenta de servicio de Google de solo lectura.

- Variables en Netlify (los dos sitios): `LEADS_PLANILLA_ID` (ya cargada) y
  `GOOGLE_CUENTA_DE_SERVICIO` (el JSON de la clave; la pega el dueño, nunca va
  al repositorio ni al chat). Cambiar una variable exige volver a publicar.
- Desde ahora se publica agregando
  `--functions crm/netlify/functions` al `netlify deploy --no-build`; sin eso
  la función desaparece del sitio.
- Las columnas se buscan por el nombre del encabezado, no por posición.

**Pedidos minoristas y bonificación en Catálogo** (02/12/2026, versión
`4fd0de2c9c18` en el real y en el de prueba):

- `crm/src/pedidos/02b-minoristas.jsx` (prefijo `pmn`). Campo opcional
  `minorista` (true) en `clientes` y campo opcional `venta` ("minorista" |
  "mayorista" | null) en `pedidos`, que le gana a la ficha. Sin ninguno de los
  dos, el pedido es mayorista. `venta` se guarda solo cuando lo elegido es
  distinto de lo que dice la ficha (`pmnVentaAGuardar`), así al clasificar un
  cliente sus pedidos viejos y nuevos lo siguen sin tocar los pedidos.
- Comercial: botones Mayoristas / Minoristas / Ambos arriba (queda recordado
  en el teléfono, arranca en Mayoristas) y en cada tarjeta "Pasar a
  Minoristas / Mayoristas". Nuevo pedido y Editar pedido preguntan la venta.
  Depósito y Director ven todo junto, con la etiqueta "🛍️ Minorista".
  Backup: columna "Venta" en Pedidos y "Minorista" en Clientes.
- Catálogo: botón Aumento / Bonificación. La bonificación se guarda en
  `aumento.pct` en negativo.

**Reservas: cantidades por kilaje** (15/12/2026, versión `f9af2faea484` en el real
y en el de prueba): en "Por producto" y en el resumen de "Lista", cuántas unidades
hay de cada kilaje pedido (`rsvPorKilaje`, `RsvKilajes`). Se agrupa por el kilaje
tal como se cargó ("10 kg" y "10 a 12 kg" van separados) y no cuenta las entregadas.

**Reservas: planilla del depósito** (15/12/2026, versión `03c80ad35144` en el real y
en el de prueba; `rsvPlanillaPDF` / `rsvPlanillaDibujar`): arriba, por producto, la
cantidad de cada kilaje con una casilla por unidad para ir tachando del stock; abajo,
el detalle por día, un día atrás del otro (ya no abre una hoja por día). Prueba los
renglones en tres altos y se queda con el que gasta menos hojas. Sin precios ni señas.

**Reservas: novedades en la planilla del depósito** (15/12/2026, versión
`f2b508a3ac91` en el real y en el de prueba):
`crm/src/pedidos/07-reservas-novedades.jsx` (prefijo `rsn`). Cada planilla emitida
queda en la colección nueva `reservas_planillas` con una copia de lo que salió impreso
(sin precios, señas ni contacto) y la siguiente arranca con "NOVEDADES": nuevas, con
cambios y las que ya no van; las casillas nuevas salen sombreadas.

- Cada documento acumula todo lo impreso (`impresas`) y cuándo se imprimió cada alcance
  (`alcances`: sucursal y día): alcanza con leer el último. Una reserva es "nueva" solo
  si ya se había impreso una planilla donde tendría que haber estado.
- Si no cambió nada, se repite la misma planilla con las mismas novedades y no se guarda
  otra. "No la imprimí" borra la última para volver a comparar con la anterior.
- No está en el backup (es un registro de impresiones, no datos del negocio).

**Leer pedido** (15/12/2026, versión `ed982dd337d0` en el real y en el de prueba):
`crm/src/pedidos/07-lector-pedidos.jsx` (prefijo `lec`). Desde Pedidos o desde
Comercial (📷): foto (hasta 3) o texto + cliente → abre la venta rápida o el pedido
nuevo de siempre ya completos. La IA nunca guarda: guarda la persona.

- Propone venta rápida o pedido según las últimas 10 cargas de ese cliente. En venta
  rápida completa el último precio cobrado; lo dudoso va en amarillo y pregunta antes
  de guardar; avisa si lo mismo ya se cargó hoy o ayer.
- `NuevoPedido` y `ModalVentaRapida` aceptan `inicial`. El campo `lector` de cada ítem
  es solo de pantalla: no se guarda en Firestore.
- Función `crm/netlify/functions/leer-pedido.mjs` (`/api/leer-pedido`, sin dependencias,
  solo Director con sesión), modelo `claude-opus-5-5`. Variable `ANTHROPIC_API_KEY` en
  los dos sitios: **vence el 15/12/2027**. La carga el dueño con
  `crm/tools/guardar-clave-ia.ps1` (espera a que copie la clave y comprueba que quedó)
  y después hay que volver a publicar.
- La sesión de Netlify CLI existe solo dentro de la app de Claude (AppData propio): un
  comando corrido desde afuera no la ve, salvo que la busque como hace ese script.

**Cupo de Firebase** (14/12/2026): la base rechazó todo con 429 "Quota exceeded"
(el CRM parecía sin conexión y Ventas no guardaba). Causa probable, medida en el
código: abrir Pedidos bajaba unos 4.400 registros y el cupo gratis es de 50.000
lecturas por día. Desde el 15/12/2026 (versión `4bc7a45889d6`, en el real y en el de
prueba) baja unos 1.100: `cc_movimientos` y `precios_cliente` no se precalientan (se
bajan cuando una pantalla los pide) y `pedidos` se escucha siempre sin `orderBy`,
porque con otro orden Firestore lo cobra como otra consulta. Lo cuida
`cupo-lecturas.test.mjs`. El consumo real por día no se pudo ver: hace falta la
consola de Firebase con la sesión del dueño.

Pendiente de que el dueño confirme desde su iPhone:

- Que guardar una reserva funcione contra la base real (las reglas de Firestore
  para la colección nueva `reservas` no se pudieron verificar desde la nube).
- Que los campos de fecha de Reservas se vean alineados y que el teclado de los
  campos de kilos muestre la coma.

Pendiente de decisión (ver `crm/docs/PARA-DECIDIR.md`, 47 puntos):

- Publicar todo esto en el sitio real.
- **Seguridad del acceso** (punto 44): es lo más importante que queda. Necesita
  la consola de Firebase (Auth y reglas).
- Si hay señal en el depósito y la cámara; si piezas, ganchos y bolsas se cobran
  por kilo o por unidad; si "Despachado" y "Cancelar" piden confirmación; si
  alguno de los 9 clientes de demostración era real.
- Ideas ofrecidas y sin respuesta: una pantalla de "Diagnóstico" de solo
  lectura; pedir el peso real al marcar una reserva como entregada.

Conocido: la prueba "remito: un ítem pesado en 0 kg…" a veces falla cuando la
máquina está muy cargada y pasa sola al repetirla.
