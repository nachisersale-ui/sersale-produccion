    // ── LEER PEDIDO (foto o texto → formulario completo) ────
    // Se carga la foto o el texto de un pedido, se elige el cliente y la función
    // /api/leer-pedido (inteligencia artificial) devuelve los renglones. Con eso se abre
    // el formulario de SIEMPRE ya completo: la venta rápida o el pedido nuevo. Acá no se
    // guarda nada: guarda la persona, con el mismo código de toda la vida.
    // Nombres propios de este archivo: prefijo `lec`.
    const LEC_ERRORES = {
      sesion: "Tu sesión venció. Salí del CRM, volvé a ingresar y probá de nuevo.",
      permiso: "Solo un Director puede leer pedidos.",
      configurar: "Falta conectar la inteligencia artificial: hay que cargar la clave en Netlify.",
      clave: "La clave de la inteligencia artificial no sirve o venció. Hay que cargar una nueva en Netlify.",
      saldo: "Se terminó el saldo de la cuenta de inteligencia artificial. Hay que recargarlo.",
      ocupada: "La inteligencia artificial está ocupada. Probá de nuevo en un minuto.",
      demora: "Tardó demasiado. Probá de nuevo, o con una sola foto más nítida.",
    };
    const LEC_ERROR = "No se pudo leer el pedido. Revisá la señal y probá de nuevo.";
    const LEC_MAX_FOTOS = 3;

    /** Nombre del producto sin la cantidad de piezas de adelante: "20 azules" y "30 Azules" son lo mismo. */
    const lecClave = p => SersaleBase.norm(p).replace(/^\d+([.,]\d+)?\s*(x\s+)?/, "");
    const lecEsVR = p => p.origen === "venta_rapida";
    const lecDia = p => SersaleBase.diaDe(p.fechaPedidoISO) || String(p.fechaEntrega || "");

    /** Los pedidos de un cliente (sin los cancelados), del más nuevo al más viejo. */
    function lecDelCliente(pedidos, cliente) {
      const cuando = p => String(p.fechaPedidoISO || p.fechaEntrega || "");
      return (pedidos || []).filter(p => p.estado !== "cancelado" && SersaleBase.mismoNombre(p.cliente, cliente))
        .sort((a, b) => cuando(b).localeCompare(cuando(a)));
    }
    /** Cómo se le carga a este cliente, según sus últimas 10: { modo, veces, total }. Sin historia, pedido. */
    function lecModoHabitual(delCliente) {
      const ultimos = delCliente.slice(0, 10), vr = ultimos.filter(lecEsVR).length;
      const modo = vr > ultimos.length / 2 ? "venta_rapida" : "pedido";
      return { modo, veces: modo === "venta_rapida" ? vr : ultimos.length - vr, total: ultimos.length };
    }
    /** El último precio que se le cobró de cada producto en una venta rápida: clave → { precio, dia }. */
    function lecPrecios(delCliente) {
      const m = new Map();
      delCliente.filter(lecEsVR).forEach(p => (p.items || []).forEach(it => {
        const k = lecClave(it.producto);
        if (k && Number(it.precio) > 0 && !m.has(k)) m.set(k, { precio: Number(it.precio), dia: lecDia(p) });
      }));
      return m;
    }
    /** ¿Ya se cargó hoy o ayer lo mismo a este cliente? Devuelve ese pedido o null. */
    function lecRepetido(delCliente, items) {
      const firma = l => (l || []).map(it => lecClave(it.producto) + "|" + (Number(it.cantidad) || 0)).sort().join(" / ");
      const hoy = SersaleBase.hoy(), buscada = firma(items);
      return delCliente.find(p => {
        const dia = lecDia(p);
        const hace = dia ? SersaleBase.diasEntre(dia, hoy) : -1;
        return hace >= 0 && hace <= 1 && firma(p.items) === buscada;
      }) || null;
    }

    /** Los renglones leídos → las filas del formulario. `lector` es solo para mostrar: no se guarda. */
    function lecFilas(renglones, modo, delCliente) {
      const vr = modo === "venta_rapida";
      const precios = lecPrecios(delCliente);
      const catalogo = new Map(); // nombre normalizado → { categoria, producto }
      Object.entries(getProductos()).forEach(([categoria, prods]) => (prods || []).forEach(producto => {
        const k = SersaleBase.norm(producto);
        if (k && !catalogo.has(k)) catalogo.set(k, { categoria, producto });
      }));
      const anteriores = delCliente.filter(p => lecEsVR(p) === vr).reduce((l, p) => l.concat(p.items || []), []);
      return (renglones || []).map(r => {
        const dudas = r.duda ? [r.duda] : [];
        let nota = "";
        if (!(r.cantidad > 0)) dudas.push("falta la cantidad");
        // Una coma mal leída (1224 por 122,4) se nota contra lo que lleva siempre.
        const previas = anteriores.filter(it => lecClave(it.producto) === lecClave(r.producto) && it.unidad === r.unidad).map(it => Number(it.cantidad) || 0);
        if (previas.length && r.cantidad > 3 * Math.max(...previas)) dudas.push("es mucho más de lo que lleva siempre");
        const fila = { cantidad: r.cantidad > 0 ? String(r.cantidad) : "", unidad: r.unidad };
        if (vr) {
          const ultimo = precios.get(lecClave(r.producto));
          const precio = r.precio > 0 ? r.precio : ultimo ? ultimo.precio : 0;
          if (!precio) dudas.push("falta el precio");
          else if (!(r.precio > 0)) nota = "Precio: el último que le cobraste" + (ultimo.dia ? " (" + SersaleBase.fmtFechaCorta(ultimo.dia) + ")" : "");
          else if (ultimo && ultimo.precio !== r.precio) nota = "Precio escrito en el pedido. El último que le cobraste fue " + SersaleBase.fmtMonto(ultimo.precio);
          return { ...fila, producto: r.producto + (r.obs ? " (" + r.obs + ")" : ""), precio: precio ? String(precio) : "", lector: { dice: r.dice, duda: dudas.join(" · "), nota } };
        }
        const enCatalogo = catalogo.get(SersaleBase.norm(r.producto));
        if (!enCatalogo) dudas.push("no está en el catálogo");
        return { ...fila, categoria: enCatalogo ? enCatalogo.categoria : "Artículos Varios", producto: enCatalogo ? enCatalogo.producto : r.producto, obs: r.obs || "", lector: { dice: r.dice, duda: dudas.join(" · "), nota } };
      });
    }

    /** Antes de guardar: si quedan renglones en amarillo, se pregunta. true = seguir. */
    async function lecConfirmarDudas(items) {
      const d = (items || []).filter(it => it.lector && it.lector.duda);
      if (!d.length) return true;
      return SersaleUI.confirmar({
        titulo: d.length === 1 ? "Queda un renglón sin revisar" : "Quedan " + d.length + " renglones sin revisar",
        cuerpo: d.map(it => (it.producto || "Sin producto") + ": " + it.lector.duda).join(". ") + ".",
        aceptar: "Está bien, guardar", cancelar: "Revisar",
      });
    }

    /** Debajo de cada renglón del formulario: qué decía el pedido y qué hay que revisar. */
    function LecNota({ item, onRevisado }) {
      const l = item.lector;
      if (!l) return null;
      return (
        <div data-lec-nota style={{marginTop:8,fontSize:12,color:"#5C666F",overflowWrap:"anywhere"}}>
          {l.dice && <div>Dice: «{l.dice}»</div>}
          {l.nota && <div>{l.nota}</div>}
          {l.duda && (
            <div data-lec-duda style={{marginTop:6,background:"#FBF0C9",border:"1.5px solid #D9A514",borderRadius:10,padding:"6px 6px 6px 10px",display:"flex",alignItems:"center",gap:8,color:"#6B4E00",fontWeight:600}}>
              <span style={{flex:1}}>Revisar: {l.duda}</span>
              <button type="button" onClick={onRevisado} style={{minHeight:40,padding:"0 12px",borderRadius:8,border:"none",background:"#8A6500",color:"#fff",fontWeight:700,fontSize:12,cursor:"pointer",whiteSpace:"nowrap"}}>✓ Revisado</button>
            </div>
          )}
        </div>
      );
    }

    /** Arriba del formulario: los avisos de la lectura y el pedido original, para comparar sin salir. */
    function LecOriginal({ lector }) {
      const [abierto, setAbierto] = useState(false);
      if (!lector) return null;
      return (
        <div data-lec-original style={{background:"#EEF3F6",border:"1.5px solid #B9CBD6",borderRadius:12,padding:"10px 12px",marginBottom:14,fontSize:13,color:"#26536E"}}>
          <div style={{fontWeight:700}}>Completado por el lector. Revisalo antes de guardar.</div>
          {(lector.avisos || []).map((a, i) => <div key={i} data-lec-aviso style={{marginTop:6,color:"#6B4E00",fontWeight:600}}>⚠️ {a}</div>)}
          <button type="button" onClick={() => setAbierto(!abierto)} aria-expanded={abierto} style={{marginTop:8,minHeight:40,padding:"0 12px",borderRadius:8,border:"1.5px solid #26536E",background:"#fff",color:"#26536E",fontWeight:700,fontSize:13,cursor:"pointer"}}>{abierto ? "Ocultar el pedido original" : "Ver el pedido original"}</button>
          {abierto && (
            <div style={{marginTop:10}}>
              {lector.fotos.map((f, i) => <img key={i} src={f.url} alt={"Foto " + (i + 1) + " del pedido"} style={{display:"block",width:"100%",borderRadius:8,marginBottom:8}} />)}
              {lector.texto && <div style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere",background:"#fff",borderRadius:8,padding:10,color:"#191E23"}}>{lector.texto}</div>}
            </div>
          )}
        </div>
      );
    }

    /** Achica la foto (una del iPhone pesa varios MB) y la deja lista para mandar: { url, tipo, datos }. */
    async function lecFoto(archivo) {
      const url = URL.createObjectURL(archivo);
      try {
        const img = await new Promise((ok, mal) => {
          const i = new Image();
          i.onload = () => ok(i);
          i.onerror = () => mal(new Error("no se pudo abrir la foto"));
          i.src = url;
        });
        const escala = Math.min(1, 1800 / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(img.naturalWidth * escala));
        c.height = Math.max(1, Math.round(img.naturalHeight * escala));
        const x = c.getContext("2d");
        x.fillStyle = "#fff";
        x.fillRect(0, 0, c.width, c.height);
        x.drawImage(img, 0, 0, c.width, c.height);
        const salida = c.toDataURL("image/jpeg", 0.85);
        return { url: salida, tipo: "image/jpeg", datos: salida.split(",")[1] };
      } finally { URL.revokeObjectURL(url); }
    }

    /** Le pide la lectura a la función. Si no se puede, tira un Error con el texto para mostrar. */
    async function lecPedir(cuerpo) {
      let pase = null;
      try { pase = await SersaleCuenta.pase(); } catch (e) { console.warn("Leer pedido, sin pase:", e); }
      let res;
      try {
        res = await fetch("/api/leer-pedido", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...(pase ? { Authorization: "Bearer " + pase } : {}) },
          body: JSON.stringify(cuerpo),
        });
      } catch (e) { console.warn("Leer pedido:", e); throw new Error(LEC_ERROR); }
      const d = await res.json().catch(() => null);
      if (!res.ok || !d) throw new Error((d && LEC_ERRORES[d.error]) || (res.status === 504 ? LEC_ERRORES.demora : LEC_ERROR));
      return d;
    }

    function LectorPedido({ onBack }) {
      const [fotos, setFotos] = useState([]);
      const [texto, setTexto] = useState("");
      const [cliente, setCliente] = useState("");
      const [modoElegido, setModoElegido] = useState(null); // null = el habitual del cliente
      const [clientes, setClientes] = useState(null);
      const [pedidos, setPedidos] = useState(null);
      const [error, setError] = useState("");
      const [listo, setListo] = useState(null); // { modo, inicial }: el formulario abierto
      const refArchivo = React.useRef(null);

      // Al cerrar un formulario se relee: el que se acaba de guardar ya cuenta como antecedente.
      useEffect(() => {
        let vivo = true;
        async function cargar() {
          try {
            const { db, collection, getDocs } = fb();
            const [c, p] = await Promise.all([getDocs(collection(db, "clientes")), getDocs(collection(db, "pedidos"))]);
            if (!vivo) return;
            setClientes(Array.from(new Set(c.docs.map(d => d.data().nombre).filter(Boolean))));
            setPedidos(p.docs.map(d => ({ id: d.id, ...d.data() })));
          } catch (e) {
            console.error(e);
            if (vivo) setError("No se pudieron cargar los clientes. Revisá la conexión y volvé a entrar.");
          }
        }
        if (window.__fbReady) cargar(); else document.addEventListener("fbReady", cargar, { once: true });
        return () => { vivo = false; document.removeEventListener("fbReady", cargar); };
      }, [listo]);

      const delCliente = React.useMemo(() => (cliente ? lecDelCliente(pedidos, cliente) : []), [pedidos, cliente]);
      const habitual = lecModoHabitual(delCliente);
      const modo = modoElegido || habitual.modo;

      async function agregarFotos(e) {
        const archivos = Array.from(e.target.files || []);
        e.target.value = ""; // para poder volver a elegir la misma
        const lugar = LEC_MAX_FOTOS - fotos.length;
        if (archivos.length > lugar) SersaleUI.toast("Hasta " + LEC_MAX_FOTOS + " fotos por pedido.", { tipo: "info" });
        for (const a of archivos.slice(0, lugar)) {
          try {
            const f = await lecFoto(a);
            setFotos(l => l.concat(f));
          } catch (err) {
            console.warn(err);
            SersaleUI.toast("No se pudo abrir esa foto. Probá con otra.", { tipo: "error" });
          }
        }
      }

      const [leer, leyendo] = SersaleBase.useAccion(async () => {
        const falta = t => { SersaleUI.toast(t, { tipo: "error" }); };
        if (!fotos.length && !texto.trim()) return falta("Cargá la foto o pegá el texto del pedido");
        if (!cliente) return falta("Elegí para qué cliente es");
        if (navigator.onLine === false) return falta("Sin conexión: para leer el pedido hace falta señal.");
        setError("");
        const vr = modo === "venta_rapida", hoy = SersaleBase.hoy();
        let r;
        try {
          r = await lecPedir({
            cliente, modo, texto: texto.trim(),
            fotos: fotos.map(f => ({ tipo: f.tipo, datos: f.datos })),
            hoy: ["domingo","lunes","martes","miércoles","jueves","viernes","sábado"][SersaleBase.diaSemana(hoy)] + " " + hoy,
            ...(vr ? {} : { catalogo: getProductos() }),
            historial: delCliente.filter(p => lecEsVR(p) === vr).slice(0, 12).map(p => (p.items || []).map(it => it.producto + ": " + it.cantidad + " " + it.unidad).join("; ")),
          });
        } catch (e) { setError(e.message); return; }
        const avisos = (r.avisos || []).slice();
        if (!(r.renglones || []).length) { setError("No encontré productos en lo que cargaste. " + avisos.join(" ")); return; }
        // Se vuelven a mirar los pedidos (de la copia del teléfono): otro pudo haberlo cargado
        // mientras esta pantalla estaba abierta.
        let antes = delCliente;
        try {
          const { db, collection, getDocs } = fb();
          antes = lecDelCliente((await getDocs(collection(db, "pedidos"))).docs.map(d => ({ id: d.id, ...d.data() })), cliente);
        } catch (e) { console.warn("Leer pedido, sin releer los pedidos:", e); }
        const items = lecFilas(r.renglones, modo, antes);
        if (vr && r.fecha && r.fecha !== hoy) avisos.push("El pedido dice " + SersaleBase.fmtFecha(r.fecha) + ". La venta rápida se guarda con fecha de hoy.");
        const repetido = lecRepetido(antes, items);
        if (repetido) {
          const seguir = await SersaleUI.confirmar({
            titulo: "Parece que ya está cargado",
            cuerpo: cliente + " ya tiene " + (lecEsVR(repetido) ? "una venta rápida" : "un pedido") + " del " + SersaleBase.fmtFecha(lecDia(repetido)) + " con los mismos productos y cantidades.",
            aceptar: "Cargar igual", cancelar: "No cargar",
          });
          if (!seguir) return;
        }
        const ultimoPedido = antes.find(p => !lecEsVR(p));
        setListo({ modo, inicial: {
          cliente, items, obs: r.observaciones || "",
          tipo: (ultimoPedido && ultimoPedido.tipo) || "",
          entrega: r.fecha && r.fecha >= hoy ? r.fecha : "",
          lector: { avisos, fotos, texto: texto.trim() },
        } });
        window.scrollTo(0, 0);
      });

      // Guardado: queda limpio para cargar el que sigue.
      function guardado() {
        setListo(null); setFotos([]); setTexto(""); setCliente(""); setModoElegido(null); setError("");
        window.scrollTo(0, 0);
      }
      async function volver() {
        if (leyendo) return;
        if ((fotos.length || texto.trim()) && !(await SersaleUI.confirmar({ titulo: "¿Salir sin cargar el pedido?", aceptar: "Salir", cancelar: "Seguir", peligro: true }))) return;
        onBack();
      }

      if (listo && listo.modo === "pedido") return <NuevoPedido inicial={listo.inicial} onBack={() => setListo(null)} onSaved={guardado} />;

      const titulo = { fontWeight:700, fontSize:15, color:"#191E23", margin:"0 0 10px" };
      const caja = { background:"#fff", border:"1px solid #D8DCE0", borderRadius:14, padding:14, marginBottom:14 };
      const comoSeCarga = !habitual.total ? "Todavía no tiene cargas: elegí cómo va."
        : "Lo habitual: " + (habitual.modo === "venta_rapida" ? "venta rápida" : "pedido con remito") + " (" + habitual.veces + " de " + (habitual.total === 1 ? "1 carga" : "las últimas " + habitual.total) + ").";
      return (
        <div className="crm-page">
          <div className="chapa" style={{background:"#12161A",borderBottom:"2px solid #A4232A",color:"#fff",padding:"18px 20px",display:"flex",alignItems:"center",gap:12,position:"sticky",top:0,zIndex:10}}>
            <button onClick={volver} aria-label="Volver" style={{background:"none",color:"#fff",border:"none",cursor:"pointer",fontSize:20,padding:0}}>←</button>
            <div style={{flex:1,fontWeight:800,fontSize:16}}>Leer pedido</div>
          </div>
          <div style={{padding:16}}>
            <div style={caja}>
              <p style={titulo}>1. El pedido</p>
              <input ref={refArchivo} type="file" accept="image/*" multiple onChange={agregarFotos} aria-label="Fotos del pedido" style={{display:"none"}} />
              {fotos.length > 0 && (
                <div style={{display:"flex",gap:12,flexWrap:"wrap",margin:"8px 0 12px"}}>
                  {fotos.map((f, i) => (
                    <div key={i} style={{position:"relative"}}>
                      <img src={f.url} alt={"Foto " + (i + 1)} style={{width:92,height:116,objectFit:"cover",borderRadius:10,border:"1px solid #D8DCE0",display:"block"}} />
                      <button type="button" disabled={leyendo} onClick={() => setFotos(l => l.filter((_, k) => k !== i))} aria-label={"Quitar foto " + (i + 1)} style={{position:"absolute",top:-8,right:-8,width:36,height:36,borderRadius:18,border:"2px solid #fff",background:"#A4232A",color:"#fff",fontSize:16,cursor:"pointer",padding:0}}>×</button>
                    </div>
                  ))}
                </div>
              )}
              {fotos.length < LEC_MAX_FOTOS && (
                <button type="button" disabled={leyendo} onClick={() => refArchivo.current.click()} style={{width:"100%",minHeight:52,borderRadius:12,border:"2px dashed #A4232A",background:"#F7EAEA",color:"#A4232A",fontWeight:700,fontSize:15,cursor:"pointer"}}>{fotos.length ? "+ Otra foto del mismo pedido" : "📷 Sacar o elegir foto"}</button>
              )}
              <textarea value={texto} disabled={leyendo} onChange={e => setTexto(e.target.value)} aria-label="Texto del pedido" placeholder="O pegá acá el mensaje de WhatsApp"
                style={{width:"100%",minHeight:90,marginTop:10,padding:"12px 14px",borderRadius:12,border:"1.5px solid #D8DCE0",fontSize:16,background:"#fff",outline:"none",resize:"vertical",boxSizing:"border-box"}} />
            </div>

            <div style={caja}>
              <p style={titulo}>2. ¿Para qué cliente es?</p>
              {clientes === null
                ? <p style={{color:"#79828B",fontSize:14,margin:0}}>{error ? "Sin clientes" : "Cargando clientes..."}</p>
                : <SelectorClienteBuscable valor={cliente} clientes={clientes} onChange={v => { setCliente(v); setModoElegido(null); }} />}
              {cliente && (
                <>
                  <div role="group" aria-label="Cómo se carga" style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginTop:6}}>
                    {[["venta_rapida", "⚡ Venta rápida"], ["pedido", "📋 Pedido con remito"]].map(([k, l]) => (
                      <button key={k} type="button" disabled={leyendo} aria-pressed={modo === k} onClick={() => setModoElegido(k)}
                        style={{minHeight:50,padding:"8px 6px",borderRadius:12,border:"2px solid " + (modo === k ? "#A4232A" : "#D8DCE0"),background:modo === k ? "#F7EAEA" : "#fff",color:modo === k ? "#A4232A" : "#5C666F",fontWeight:700,fontSize:13,cursor:"pointer"}}>{l}</button>
                    ))}
                  </div>
                  <p data-lec-habitual style={{fontSize:12,color:"#5C666F",margin:"8px 0 0"}}>{comoSeCarga}</p>
                </>
              )}
            </div>

            {error && <div role="alert" style={{background:"#F7EAEA",border:"1px solid #E3B9BC",borderRadius:12,padding:"12px 14px",marginBottom:12,fontSize:14,color:"#7E1A20",fontWeight:600}}>{error}</div>}
            <button type="button" onClick={leer} disabled={leyendo} style={{width:"100%",minHeight:54,borderRadius:14,border:"none",background:leyendo ? "#79828B" : "#A4232A",color:"#fff",fontWeight:800,fontSize:16,cursor:"pointer"}}>{leyendo ? "Leyendo el pedido..." : "Leer pedido"}</button>
            <p style={{fontSize:12,color:"#79828B",textAlign:"center",margin:"10px 0 0"}}>No se guarda nada hasta que lo revises y confirmes.</p>
          </div>
          {listo && listo.modo === "venta_rapida" && <ModalVentaRapida clienteInicial={listo.inicial.cliente} inicial={listo.inicial} clientes={null} onClose={() => setListo(null)} onGuardado={guardado} />}
        </div>
      );
    }
