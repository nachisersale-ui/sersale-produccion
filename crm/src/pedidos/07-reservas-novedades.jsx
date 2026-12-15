    // ── NOVEDADES DE LA PLANILLA DEL DEPÓSITO ────
    // Cada planilla que se emite queda guardada en la colección `reservas_planillas`, con
    // una foto de cada reserva tal como salió impresa. La siguiente se compara con eso y
    // dice qué es nuevo, qué cambió y qué ya no va, para que el depósito aparte solo lo que
    // falta. Cada documento trae TODO lo impreso hasta ese momento (no solo lo de esa hoja):
    // así alcanza con leer el último.
    //   creadoEn (ISO), creadoPor, sucursal ("" = las dos), dia (null = todos, "" = a confirmar)
    //   reservas, novedades   cuántas entraron y cuántas novedades tenía
    //   alcances  { "sucursal|dia": ISO }  cuándo se imprimió por última vez cada alcance
    //   impresas  { idReserva: { datos como salieron, nov } }
    // Nombres propios de este archivo: prefijo `rsn`.
    const RSN_COLECCION = "reservas_planillas";
    const rsnAlcance = (suc, dia) => (suc || "todas") + "|" + (dia == null ? "todos" : dia || "sin");
    const rsnCuando = iso => SersaleBase.fmtFecha(SersaleBase.diaDe(iso)) + " " + SersaleBase.fmtHora(new Date(iso));
    const rsnDia = dia => (dia ? SersaleBase.fmtFechaCorta(dia) : "a confirmar");

    /** Lo que importa de una reserva para el depósito, sin precios ni señas. */
    function rsnFoto(r, deLista) {
      return {
        cliente: String(r.cliente || ""), item: rsvItemDeLista(r.item, deLista), kg: Number(r.kg) || 0, kgHasta: rsvKgHasta(r) || null, cantidad: rsvCant(r),
        fechaRetiro: String(r.fechaRetiro || ""), sucursal: rsvSucursal(r), obs: String(r.obs || "").replace(/\s+/g, " ").trim(),
      };
    }
    /** Qué cambió entre lo impreso y lo de ahora: { antes: [textos], stock: cambió lo que hay que apartar }. */
    function rsnCambios(a, b) {
      const antes = [];
      const stock = a.item !== b.item || a.kg !== b.kg || (a.kgHasta || null) !== b.kgHasta || a.cantidad !== b.cantidad;
      if (a.item !== b.item) antes.push("era " + a.item);
      if (rsvKgTexto(a) !== rsvKgTexto(b)) antes.push("eran " + rsvKgTexto(a));
      if (a.fechaRetiro !== b.fechaRetiro) antes.push("retiraba " + rsnDia(a.fechaRetiro));
      if (a.sucursal !== b.sucursal) antes.push("retiraba por " + rsvSucursalNombre(a));
      if (a.cliente !== b.cliente) antes.push("figuraba como " + a.cliente);
      if (a.obs !== b.obs) antes.push(b.obs ? "observación nueva" : "se sacó la observación: " + a.obs);
      return { antes, stock };
    }

    /**
     * Compara lo que se va a imprimir con lo ya impreso.
     *   lista   reservas pendientes que entran en esta planilla      todas  todas las reservas
     *   ultima  el último documento de `reservas_planillas` (null = es la primera planilla)
     * Devuelve { nov, pendientes, guardar, doc }:
     *   nov        null (nada con qué comparar) | { base: ISO o "", lista: [{ tipo: "nueva" | "cambio" | "baja", r, nota, stock }] }
     *   pendientes cuántas novedades hay desde lo último impreso
     *   guardar    false si no cambió nada: es la misma planilla y repite sus novedades. Así, si
     *              se toca el botón dos veces, la segunda hoja no dice "sin novedades".
     */
    function rsnComparar(lista, todas, ultima, suc, dia) {
      const deLista = rsvItemsDeLista(), ahora = new Date().toISOString();
      const alcances = (ultima && ultima.alcances) || {}, impresas = (ultima && ultima.impresas) || {};
      const entra = f => (!suc || f.sucursal === suc) && (dia === undefined || f.fechaRetiro === dia);
      const cubierta = (s, d) => [rsnAlcance(s, d), rsnAlcance(s), rsnAlcance("", d), rsnAlcance("")].map(k => alcances[k] || "").sort().pop();
      const base = cubierta(suc, dia);
      const fotos = new Map(lista.map(r => [r.id, rsnFoto(r, deLista)]));
      const novedades = [], sinImprimir = [];
      fotos.forEach((f, id) => {
        const a = impresas[id];
        if (!a || (a.nov && a.nov.tipo === "baja")) {
          // Solo es "nueva" si antes se imprimió una planilla donde tendría que haber estado.
          if (cubierta(f.sucursal, f.fechaRetiro)) novedades.push({ id, f, tipo: "nueva", nota: "", stock: true }); else sinImprimir.push(id);
          return;
        }
        const c = rsnCambios(a, f);
        if (c.antes.length) novedades.push({ id, f, tipo: "cambio", nota: c.antes.join(", "), stock: c.stock });
      });
      const porId = new Map(todas.map(r => [r.id, r]));
      Object.entries(impresas).forEach(([id, a]) => {
        if (fotos.has(id) || !entra(a) || (a.nov && a.nov.tipo === "baja")) return;
        const r = porId.get(id);
        if (r && r.estado === "entregada") return; // ya se la llevaron: no es novedad
        const f = r && rsnFoto(r, deLista);
        novedades.push({ id, f: a, tipo: "baja", stock: false, nota: !f ? "se eliminó la reserva" : f.sucursal !== a.sucursal ? "ahora retira por " + rsvSucursalNombre(f) : "ahora retira " + rsnDia(f.fechaRetiro) });
      });

      const orden = { nueva: 0, cambio: 1, baja: 2 };
      const armar = (l, desde) => ({
        base: desde,
        lista: l.map(n => ({ tipo: n.tipo, nota: n.nota, stock: n.stock, r: { id: n.id, ...n.f } }))
          .sort((a, b) => orden[a.tipo] - orden[b.tipo] || (a.r.fechaRetiro || "9999").localeCompare(b.r.fechaRetiro || "9999") || a.r.cliente.localeCompare(b.r.cliente, "es")),
      });
      let nov = null;
      if (novedades.length) nov = armar(novedades, base);
      else if (base) {
        const ultimas = Object.entries(impresas).filter(([id, a]) => a.nov && entra(a) && (a.nov.tipo === "baja" || fotos.has(id)));
        nov = armar(ultimas.map(([id, a]) => ({ id, f: a, tipo: a.nov.tipo, nota: a.nov.nota, stock: a.nov.stock })), ultimas.map(([, a]) => a.nov.base).sort()[0] || base);
      }

      const guardar = novedades.length > 0 || sinImprimir.length > 0 || !base;
      const quedan = {};
      Object.entries(impresas).forEach(([id, a]) => {
        // Con novedades nuevas, las anteriores de este alcance ya están vistas.
        if (!novedades.length || !entra(a)) quedan[id] = a;
        else if (!(a.nov && a.nov.tipo === "baja")) quedan[id] = { ...a, nov: null };
      });
      fotos.forEach((f, id) => { quedan[id] = { ...f, nov: (quedan[id] && quedan[id].nov && quedan[id].nov.tipo !== "baja" && quedan[id].nov) || null }; });
      novedades.forEach(n => { quedan[n.id] = { ...n.f, nov: { tipo: n.tipo, nota: n.nota, stock: n.stock, base } }; });
      return {
        nov, pendientes: novedades.length, guardar,
        doc: {
          creadoEn: ahora, creadoPor: sessionStorage.getItem("sersale_usuario") || "", sucursal: suc || "", dia: dia === undefined ? null : dia,
          reservas: lista.length, novedades: novedades.length, alcances: { ...alcances, [rsnAlcance(suc, dia)]: ahora }, impresas: quedan,
        },
      };
    }

    const RSN_TIPOS = { nueva: ["nueva", "nuevas"], cambio: ["con cambios", "con cambios"], baja: ["ya no va", "ya no van"] };
    /** "3 nuevas, 1 con cambios" */
    const rsnResumen = lista => Object.keys(RSN_TIPOS).map(t => { const n = lista.filter(x => x.tipo === t).length; return n ? n + " " + RSN_TIPOS[t][n === 1 ? 0 : 1] : ""; }).filter(Boolean).join(", ");

    /** La última planilla emitida, al día sola. undefined = todavía no se sabe; null = nunca se emitió ninguna. */
    function useRsnUltima() {
      const [ultima, setUltima] = useState(undefined);
      useEffect(() => {
        let cortar = null, vivo = true;
        function escuchar() {
          const { db, collection, query, orderBy, limit, onSnapshot } = fb();
          cortar = onSnapshot(query(collection(db, RSN_COLECCION), orderBy("creadoEn", "desc"), limit(1)), { includeMetadataChanges: true }, snap => {
            if (!vivo) return;
            if (snap.docs.length) setUltima({ id: snap.docs[0].id, ...snap.docs[0].data() });
            else setUltima(snap.metadata && snap.metadata.fromCache ? undefined : null); // sin señal, vacío no quiere decir que no haya
          }, e => { console.warn("Planillas emitidas:", e); if (vivo) setUltima(undefined); });
        }
        if (window.__fbReady) escuchar(); else document.addEventListener("fbReady", escuchar, { once: true });
        return () => { vivo = false; document.removeEventListener("fbReady", escuchar); if (cortar) cortar(); };
      }, []);
      return ultima;
    }

    /** Debajo del botón de la planilla: cuál fue la última y cuántas novedades hay desde entonces. */
    function RsnUltima({ ultima, pendientes }) {
      const [anular, anulando] = SersaleBase.useAccion(async () => {
        const ok = await SersaleUI.confirmar({
          titulo: "¿Esa planilla no llegó al depósito?",
          cuerpo: "Se olvida la del " + rsnCuando(ultima.creadoEn) + ". La próxima va a marcar las novedades desde la anterior a esa.",
          aceptar: "Sí, olvidarla", cancelar: "Volver",
        });
        if (!ok) return;
        try {
          const { db, doc, deleteDoc } = fb();
          await deleteDoc(doc(db, RSN_COLECCION, ultima.id));
          SersaleUI.toast("Listo: esa planilla no cuenta.", { tipo: "ok" });
        } catch (e) {
          console.error(e);
          SersaleUI.toast("No se pudo. Probá de nuevo.", { tipo: "error" });
        }
      });
      if (!ultima) return null;
      const alcance = [ultima.sucursal ? rsvSucursalNombre(ultima) : "", ultima.dia == null ? "" : "retiro " + rsnDia(ultima.dia)].filter(Boolean).join(", ");
      return (
        <div data-rsn-ultima style={{flexBasis:"100%",display:"flex",alignItems:"center",justifyContent:"space-between",gap:10,borderTop:"1px solid #E6E9EC",paddingTop:8,fontSize:13,color:"#5C666F"}}>
          <span>Última planilla: {rsnCuando(ultima.creadoEn)}{alcance ? " (" + alcance + ")" : ""}<br/>
            <strong style={{color:pendientes ? "#A4232A" : "#2F6B4F"}}>{pendientes ? pendientes + (pendientes === 1 ? " novedad sin imprimir" : " novedades sin imprimir") : "Sin novedades desde entonces"}</strong></span>
          <button type="button" onClick={anular} disabled={anulando} style={{minHeight:44,padding:"0 10px",borderRadius:10,border:"1px solid #D8DCE0",background:"#fff",color:"#3A424A",fontWeight:600,fontSize:12,cursor:"pointer",flexShrink:0}}>No la imprimí</button>
        </div>
      );
    }
