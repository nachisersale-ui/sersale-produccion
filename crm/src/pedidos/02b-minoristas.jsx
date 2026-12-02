    // ── PEDIDOS MINORISTAS ──────────────────────────────────
    // Un pedido es de venta minorista o mayorista. Sale de dos lugares:
    //   · la ficha del cliente: campo opcional `minorista` (true). Todos sus pedidos,
    //     los ya cargados y los nuevos, van al apartado Minoristas.
    //   · el pedido: campo opcional `venta` ("minorista" | "mayorista"), que le gana a
    //     la ficha. Sin el campo (o en null) el pedido sigue a la ficha de su cliente.
    // Los pedidos y clientes que no tienen ninguno de los dos campos son mayoristas,
    // como siempre. Nombres propios de este archivo: prefijo `pmn`.
    const PMN_CLAVE_FILTRO = "sersale_pedidos_venta";
    const pmnBase = { nombres: new Set(), oyentes: new Set(), escuchando: false };

    // Los clientes marcados como minoristas se escuchan una sola vez para toda la página.
    function pmnEscuchar() {
      if (pmnBase.escuchando) return;
      pmnBase.escuchando = true;
      const arrancar = () => {
        try {
          const { db, collection, onSnapshot } = fb();
          onSnapshot(collection(db, "clientes"), snap => {
            pmnBase.nombres = new Set(snap.docs.map(d => d.data()).filter(c => c && c.minorista === true).map(c => SersaleBase.norm(c.nombre)).filter(Boolean));
            pmnBase.oyentes.forEach(f => f());
          }, e => console.error("[Minoristas] No se pudieron leer los clientes:", e));
        } catch(e) {
          console.error("[Minoristas] No se pudieron leer los clientes:", e);
          pmnBase.escuchando = false;
        }
      };
      if (window.__fbReady) arrancar(); else document.addEventListener("fbReady", arrancar, { once: true });
    }

    // Para que una pantalla se vuelva a dibujar cuando cambia la lista de clientes minoristas.
    function pmnUsar() {
      const [, avisar] = useState(0);
      useEffect(() => {
        const f = () => avisar(n => n + 1);
        pmnBase.oyentes.add(f);
        pmnEscuchar();
        return () => { pmnBase.oyentes.delete(f); };
      }, []);
    }

    function pmnEsMinorista(pedido) {
      if (!pedido) return false;
      if (pedido.venta === "minorista") return true;
      if (pedido.venta === "mayorista") return false;
      return pmnBase.nombres.has(SersaleBase.norm(pedido.cliente));
    }
    const pmnVentaDe = pedido => pmnEsMinorista(pedido) ? "minorista" : "mayorista";

    // Lo que se guarda en `venta` de un pedido: solo cuando lo elegido es distinto de lo que
    // dice la ficha del cliente. Así, si después se clasifica al cliente, sus pedidos lo siguen.
    function pmnVentaAGuardar(elegida, ficha) {
      const porFicha = ficha && ficha.minorista === true ? "minorista" : "mayorista";
      return elegida === porFicha ? null : elegida;
    }

    function pmnFiltroGuardado() {
      try {
        const v = localStorage.getItem(PMN_CLAVE_FILTRO);
        return v === "minorista" || v === "todos" ? v : "mayorista";
      } catch(e) { return "mayorista"; }
    }
    function pmnGuardarFiltro(v) {
      try { localStorage.setItem(PMN_CLAVE_FILTRO, v); } catch(e) {}
    }

    // Botones de arriba de Comercial: qué pedidos se miran.
    function PmnFiltro({ valor, onChange, cuenta }) {
      return (
        <div data-pmn-filtro style={{display:"flex",gap:8,padding:"10px 16px",background:"#fff",borderBottom:"1px solid #E4E7EA"}}>
          {[["mayorista",`Mayoristas (${cuenta.mayorista})`],["minorista",`Minoristas (${cuenta.minorista})`],["todos","Ambos"]].map(([k,l])=>(
            <button key={k} type="button" aria-pressed={valor===k} onClick={()=>onChange(k)}
              style={{flex:k==="todos"?"0 0 auto":1,minHeight:44,padding:"8px 12px",borderRadius:10,border:`2px solid ${valor===k?"#A4232A":"#D8DCE0"}`,
                background:valor===k?"#F7EAEA":"#fff",color:valor===k?"#A4232A":"#5C666F",fontWeight:700,fontSize:13,cursor:"pointer",whiteSpace:"nowrap"}}>
              {l}
            </button>
          ))}
        </div>
      );
    }

    // En el formulario de un pedido: de qué venta es.
    function PmnVenta({ valor, onChange }) {
      return (
        <div data-pmn-venta>
          <label style={{display:"block",fontWeight:600,fontSize:13,color:"#3A424A",marginBottom:8}}>Venta</label>
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10,marginBottom:16}}>
            {[["mayorista","🏭 Mayorista"],["minorista","🛍️ Minorista"]].map(([k,lbl])=>(
              <button key={k} type="button" aria-pressed={valor===k} onClick={()=>onChange(k)}
                style={{padding:"14px 10px",borderRadius:12,border:`2px solid ${valor===k?"#A4232A":"#D8DCE0"}`,
                  background:valor===k?"#F7EAEA":"#fff",color:valor===k?"#A4232A":"#5C666F",
                  fontWeight:700,fontSize:13,cursor:"pointer",textAlign:"center"}}>
                {lbl}
              </button>
            ))}
          </div>
        </div>
      );
    }
