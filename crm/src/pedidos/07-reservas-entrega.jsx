    // ── ENTREGA DE UNA RESERVA CON REMITO ───────────────────
    // Cuando el cliente retira: se carga el peso real de lo que lleva, el sistema
    // calcula el importe final, descuenta la seña y arma un remito en PDF para
    // mandarle por WhatsApp. La reserva queda entregada con esos datos.
    //
    // Campos que agrega a la reserva (opcionales):
    //   kgReal     número   kilos reales entregados (de todas las unidades de esa reserva)
    //   remitoNro  texto    número del remito de entrega ("R-261224-1042": día y hora de emisión;
    //                       no usa un contador para poder emitirse también con mala señal)
    // Si en la entrega se corrige el precio por kilo, se actualiza `precioKg`.
    // (Usa los cálculos de 07-reservas.jsx, rscDelCliente/rscCompartir de
    // 07-reservas-comprobante.jsx y los datos de la empresa de 07-muestras.jsx.)

    /** Importe de una reserva entregada: kilos reales × precio (null si falta alguno). */
    function rseImporte(r) {
      const kg = Number(r.kgReal) || 0, precio = Number(r.precioKg) || 0;
      return kg > 0 && precio > 0 ? SersaleBase.redondear(kg * precio, 0) : null;
    }
    function rseTotales(lista) {
      const sinPrecio = lista.some(r => rseImporte(r) == null);
      const total = lista.reduce((s, r) => s + (rseImporte(r) || 0), 0);
      const sena = lista.reduce((s, r) => s + (Number(r.sena) || 0), 0);
      return { sinPrecio, total, sena, saldo: total - sena };
    }
    /** "R-261224-1042": día (AAMMDD) y hora (HHMM) en que se emite. */
    function rseNumero() {
      const d = SersaleBase.hoy().replace(/-/g, "").slice(2);
      return "R-" + d + "-" + SersaleBase.fmtHora(new Date()).replace(/\D/g, "").padStart(4, "0").slice(0, 4);
    }
    const rseArchivo = (lista, nro) => "Remito " + nro + " - " + String(lista[0].cliente || "cliente").replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim() + ".pdf";

    function rsePDF(lista, nro) {
      const { jsPDF } = window.jspdf;
      const doc = new jsPDF({ unit: "mm", format: "a5" });
      const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
      const mx = 10, pw = W - mx * 2;
      const logo = window.__sersaleLogoMuestras;
      const r0 = lista[0];
      const txt = v => String(v == null ? "" : v).replace(/\s+/g, " ").trim();
      const corto = (t, ancho) => {
        t = txt(t);
        if (doc.getTextWidth(t) <= ancho) return t;
        while (t.length > 1 && doc.getTextWidth(t + "...") > ancho) t = t.slice(0, -1);
        return t + "...";
      };
      const rotulo = (t, x, yy) => { doc.setFont("helvetica", "normal"); doc.setFontSize(6.2); doc.setTextColor(130); doc.text(t, x, yy); };
      let y = 13;
      try { if (logo) doc.addImage(logo.datos, "JPEG", mx, y - 4, 20, 20 * logo.alto / logo.ancho, "logo"); } catch (e) { console.error("Logo del remito:", e); }
      doc.setFont("helvetica", "bold"); doc.setFontSize(11.5); doc.setTextColor(164, 35, 42);
      doc.text(MUE_EMPRESA.nombre, mx + 23, y + 1);
      doc.setFont("helvetica", "normal"); doc.setFontSize(6.6); doc.setTextColor(90);
      MUE_EMPRESA.lineas.forEach((l, i) => doc.text(l, mx + 23, y + 5.4 + i * 3.2));
      y += 19;
      doc.setDrawColor(164, 35, 42); doc.setLineWidth(0.6); doc.line(mx, y, W - mx, y);
      y += 7.5;
      doc.setFont("helvetica", "bold"); doc.setFontSize(15); doc.setTextColor(25);
      doc.text("REMITO DE ENTREGA", mx, y);
      doc.setFontSize(11); doc.setTextColor(164, 35, 42);
      doc.text("N° " + nro, W - mx, y, { align: "right" });
      y += 4.6;
      doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(110);
      doc.text("Reserva de fin de año  ·  Documento no válido como factura", mx, y);
      y += 7;

      const sucursal = RSV_SUCURSALES.find(s => s.id === rsvSucursal(r0));
      const entregada = r0.entregadaEn ? SersaleBase.fmtFecha(SersaleBase.diaDe(r0.entregadaEn)) : SersaleBase.fmtFecha(SersaleBase.hoy());
      rotulo("CLIENTE", mx, y);
      rotulo("FECHA DE ENTREGA", mx + pw * 0.68, y);
      doc.setFont("helvetica", "bold"); doc.setFontSize(11); doc.setTextColor(25);
      doc.text(corto(r0.cliente || "-", pw * 0.64), mx, y + 4.6);
      doc.text(entregada, mx + pw * 0.68, y + 4.6);
      y += 9.5;
      const contacto = String(r0.contacto || "").split(/\n+/).map(txt).filter(Boolean).slice(0, 2);
      rotulo("CONTACTO", mx, y);
      rotulo("RETIRADO EN", mx + pw * 0.68, y);
      doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.setTextColor(50);
      (contacto.length ? contacto : ["-"]).forEach((l, i) => doc.text(corto(l, pw * 0.64), mx, y + 4.2 + i * 4));
      doc.text(sucursal.nombre, mx + pw * 0.68, y + 4.2);
      y += 4.2 + Math.max(1, contacto.length) * 4 + 4;

      const cx = [mx, mx + pw * 0.4, mx + pw * 0.6, mx + pw];
      doc.setFillColor(42, 51, 59); doc.rect(mx, y, pw, 6, "F");
      doc.setFont("helvetica", "bold"); doc.setFontSize(6.8); doc.setTextColor(255);
      doc.text("PRODUCTO", cx[0] + 2, y + 4);
      doc.text("KILOS", cx[1], y + 4);
      doc.text("PRECIO/KG", cx[2], y + 4);
      doc.text("IMPORTE", cx[3] - 2, y + 4, { align: "right" });
      y += 6;
      lista.forEach(r => {
        if (y + 9 > H - 70) { doc.addPage(); y = 13; }
        const importe = rseImporte(r);
        doc.setFont("helvetica", "bold"); doc.setFontSize(9.5); doc.setTextColor(25);
        doc.text(corto((rsvCant(r) > 1 ? rsvCant(r) + " × " : "") + txt(r.item), cx[1] - cx[0] - 4), cx[0] + 2, y + 5.6);
        doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.setTextColor(40);
        doc.text(rsvKg(r.kgReal), cx[1], y + 5.6);
        doc.text(Number(r.precioKg) > 0 ? SersaleBase.fmtMonto(r.precioKg) : "-", cx[2], y + 5.6);
        doc.setFont("helvetica", "bold");
        doc.text(importe != null ? SersaleBase.fmtMonto(importe) : "-", cx[3] - 2, y + 5.6, { align: "right" });
        doc.setDrawColor(215); doc.setLineWidth(0.2); doc.line(mx, y + 8.5, W - mx, y + 8.5);
        y += 8.5;
      });
      y += 5;

      const t = rseTotales(lista);
      const xr = W - mx, xl = mx + pw * 0.42;
      const renglon = (nombre, valor, fuerte) => {
        doc.setFont("helvetica", fuerte ? "bold" : "normal"); doc.setFontSize(fuerte ? 10.5 : 9); doc.setTextColor(fuerte ? 25 : 70);
        doc.text(nombre, xl, y);
        doc.setFont("helvetica", "bold"); doc.setTextColor(fuerte ? 164 : 40, fuerte ? 35 : 40, fuerte ? 42 : 40);
        doc.text(valor, xr - 2, y, { align: "right" });
        y += fuerte ? 6.5 : 5.2;
      };
      if (!t.sinPrecio) {
        renglon("Total", SersaleBase.fmtMonto(t.total), false);
        renglon("Seña ya abonada", SersaleBase.fmtMonto(t.sena), false);
        doc.setDrawColor(164, 35, 42); doc.setLineWidth(0.4); doc.line(xl, y - 2.2, xr, y - 2.2);
        y += 2.6;
        if (t.saldo >= 0) renglon("Abona al retirar", SersaleBase.fmtMonto(t.saldo), true);
        else renglon("Saldo a favor del cliente", SersaleBase.fmtMonto(-t.saldo), true);
      } else {
        renglon("Seña ya abonada", SersaleBase.fmtMonto(t.sena), false);
      }

      // Recibí conforme
      const yf = H - 30;
      doc.setDrawColor(120); doc.setLineWidth(0.25);
      doc.line(mx, yf, mx + pw * 0.44, yf); doc.line(mx + pw * 0.56, yf, W - mx, yf);
      doc.setFont("helvetica", "normal"); doc.setFontSize(6.8); doc.setTextColor(110);
      doc.text("Recibí conforme (firma)", mx, yf + 3.4);
      doc.text("Aclaración", mx + pw * 0.56, yf + 3.4);
      doc.setFont("helvetica", "bold"); doc.setFontSize(9); doc.setTextColor(164, 35, 42);
      doc.text("¡Gracias por elegirnos! Felices fiestas.", W / 2, H - 9, { align: "center" });
      return doc;
    }

    /** Las reservas que salieron en el mismo remito que `r` (o solo `r`). */
    function rseDelRemito(todas, r) {
      const lista = r.remitoNro ? (todas || []).filter(x => x.remitoNro === r.remitoNro) : [];
      return rsvOrdenar(lista.length ? lista : [r], "reserva");
    }
    function rseReemitir(todas, r) {
      try {
        const lista = rseDelRemito(todas, r);
        rscCompartir(rsePDF(lista, r.remitoNro), rseArchivo(lista, r.remitoNro), "El remito está listo");
      } catch (e) {
        console.error(e);
        SersaleUI.toast("No se pudo armar el remito. Probá de nuevo.", { tipo: "error" });
      }
    }

    // Pantalla de entrega: peso real de cada cosa, importe final, seña y saldo.
    function ReservaEntrega({ reserva, todas, onCerrar }) {
      // Lo pendiente del mismo cliente; si la reserva ya estaba entregada (sin remito), solo esa.
      const candidatas = React.useRef(reserva.estado === "entregada" ? [reserva] : rscDelCliente(todas, reserva)).current;
      const [lineas, setLineas] = useState(() => candidatas.map(r => ({
        id: r.id, incluir: true,
        kgReal: r.kgReal != null ? String(r.kgReal) : rsvKgHasta(r) == null && r.kg != null ? String(SersaleBase.redondear(rsvKgTot(r), 3)) : "",
        precio: Number(r.precioKg) > 0 ? String(r.precioKg) : "",
      })));
      useEffect(() => { const t = setTimeout(() => window.scrollTo(0, 0), 0); return () => clearTimeout(t); }, []);
      useEffect(() => SersaleBase.abrirAtras(() => onCerrar()), []);
      const poner = (id, campo, valor) => setLineas(ls => ls.map(l => (l.id === id ? { ...l, [campo]: valor } : l)));
      const finales = candidatas.map(r => {
        const l = lineas.find(x => x.id === r.id);
        const precio = SersaleBase.numero(l.precio);
        return { ...r, incluir: l.incluir, kgReal: SersaleBase.redondear(rsvKilos(l.kgReal), 3), precioKg: precio > 0 ? SersaleBase.redondear(precio, 2) : null };
      });
      const elegidas = finales.filter(r => r.incluir);
      const tot = rseTotales(elegidas);

      const [entregar, entregando] = SersaleBase.useAccion(async () => {
        if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
        const falta = (m, id) => { SersaleUI.toast(m, { tipo: "error" }); const el = id && document.getElementById(id); if (el) { el.scrollIntoView({ block: "center" }); try { el.focus({ preventScroll: true }); } catch (e) {} } };
        if (elegidas.length === 0) return falta("Tildá qué se está llevando.");
        const sinPeso = elegidas.find(r => !(r.kgReal > 0));
        if (sinPeso) return falta("Poné los kilos reales de " + sinPeso.item + ".", "rse-kg-" + sinPeso.id);
        const nro = (elegidas.find(r => r.remitoNro) || {}).remitoNro || rseNumero();
        const ahora = new Date().toISOString();
        try {
          const { db, doc, updateDoc } = fb();
          await Promise.all(elegidas.map(r => {
            const original = candidatas.find(x => x.id === r.id);
            const cambios = { estado: "entregada", kgReal: r.kgReal, remitoNro: nro, actualizadoEn: ahora };
            if (original.estado !== "entregada" || !original.entregadaEn) cambios.entregadaEn = ahora;
            if ((r.precioKg || null) !== (Number(original.precioKg) > 0 ? Number(original.precioKg) : null)) cambios.precioKg = r.precioKg;
            return updateDoc(doc(db, "reservas", r.id), cambios);
          }));
        } catch (e) {
          console.error(e);
          return SersaleUI.toast(e && e.code === "not-found" ? "Esta reserva ya no existe: la eliminaron desde otro teléfono." : "No se pudo guardar la entrega. Probá de nuevo.", { tipo: "error" });
        }
        const lista = elegidas.map(r => ({ ...r, estado: "entregada", remitoNro: nro, entregadaEn: r.entregadaEn || ahora }));
        SersaleUI.toast("Entregada: " + reserva.cliente + " · remito " + nro, { tipo: "ok" });
        try {
          rscCompartir(rsePDF(lista, nro), rseArchivo(lista, nro), "El remito está listo");
        } catch (e) {
          console.error(e);
          SersaleUI.toast("La entrega quedó guardada, pero no se pudo armar el remito. Tocá «Remito» en la reserva.", { tipo: "error" });
        }
        onCerrar();
      });

      return (
        <div className="crm-page">
          <div className="chapa" style={{background:"#12161A",borderBottom:"2px solid #A4232A",color:"#fff",padding:"18px 20px",display:"flex",alignItems:"center",gap:12,position:"sticky",top:0,zIndex:10}}>
            <button onClick={()=>onCerrar()} aria-label="Volver" style={{background:"none",color:"#fff",border:"none",cursor:"pointer",fontSize:20,padding:"4px 8px 4px 0",minHeight:44}}>←</button>
            <div style={{flex:1,fontWeight:800,fontSize:16}}>Entrega con remito</div>
          </div>
          <div style={{padding:"14px 20px 28px"}}>
            <div style={{fontWeight:800,fontSize:18,color:"#191E23"}}>{reserva.cliente}</div>
            <div style={{fontSize:13,color:"#5C666F",marginTop:2}}>Retira por {rsvSucursalNombre(reserva)}. Poné los kilos reales de lo que se lleva.</div>

            {finales.map(r => {
              const l = lineas.find(x => x.id === r.id), importe = rseImporte(r);
              return (
                <div key={r.id} data-entrega={r.id} style={{marginTop:14,padding:"12px 14px",background:"#fff",border:"1.5px solid " + (l.incluir ? "#D8DCE0" : "#EDEEF0"),borderRadius:14,opacity:l.incluir ? 1 : 0.6}}>
                  <label style={{display:"flex",alignItems:"center",gap:10,cursor:"pointer"}}>
                    {candidatas.length > 1 && <input type="checkbox" checked={l.incluir} onChange={e=>poner(r.id, "incluir", e.target.checked)} aria-label={"Se lleva " + r.item} style={{width:22,height:22,accentColor:"#A4232A",flex:"none"}} />}
                    <span style={{flex:1,minWidth:0}}>
                      <strong style={{display:"block",fontSize:15,color:"#191E23",overflowWrap:"anywhere"}}>{rsvCant(r) > 1 ? rsvCant(r) + " × " : ""}{r.item}</strong>
                      <span style={{display:"block",fontSize:12.5,color:"#5C666F"}}>Reservó {rsvKgTexto(r)}{Number(r.sena) > 0 ? " · seña " + SersaleBase.fmtMonto(r.sena) : ""}</span>
                    </span>
                  </label>
                  {l.incluir && (
                    <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12}}>
                      <div>
                        <label style={RSV_ETIQUETA} htmlFor={"rse-kg-" + r.id}>{rsvCant(r) > 1 ? "Kilos reales (en total)" : "Kilos reales"}</label>
                        <SersaleBase.InputDecimal id={"rse-kg-" + r.id} style={RSV_CAMPO} placeholder="Ej: 10,8" aria-label={"Kilos reales de " + r.item} value={l.kgReal} onChange={e=>poner(r.id, "kgReal", e.target.value)} />
                      </div>
                      <div>
                        <label style={RSV_ETIQUETA} htmlFor={"rse-precio-" + r.id}>Precio por kg</label>
                        <div style={{position:"relative"}}>
                          <span style={{position:"absolute",left:12,top:"50%",transform:"translateY(-50%)",color:"#79828B"}}>$</span>
                          <InputMonto id={"rse-precio-" + r.id} style={{...RSV_CAMPO, paddingLeft:26}} placeholder="A convenir" aria-label={"Precio por kg de " + r.item} value={l.precio} onChange={v=>poner(r.id, "precio", v)} />
                        </div>
                      </div>
                    </div>
                  )}
                  {l.incluir && importe != null && <div style={{marginTop:8,fontSize:13,color:"#5C666F"}}>Importe: <strong style={{color:"#191E23"}}>{SersaleBase.fmtMonto(importe)}</strong></div>}
                </div>
              );
            })}

            {elegidas.length > 0 && (
              <div id="rse-totales" style={{marginTop:16,padding:"12px 14px",background:"#F7F8F9",border:"1px solid #E4E7EA",borderRadius:14,fontSize:14,color:"#3A424A"}}>
                {tot.sinPrecio
                  ? <div>Falta algún peso o precio para calcular el total.</div>
                  : <>
                      <div style={{display:"flex",justifyContent:"space-between"}}><span>Total</span><strong>{SersaleBase.fmtMonto(tot.total)}</strong></div>
                      <div style={{display:"flex",justifyContent:"space-between",marginTop:4}}><span>Seña ya abonada</span><strong>{SersaleBase.fmtMonto(tot.sena)}</strong></div>
                      <div style={{display:"flex",justifyContent:"space-between",marginTop:8,paddingTop:8,borderTop:"1.5px solid #A4232A",fontSize:16,fontWeight:800,color:"#A4232A"}}>
                        <span>{tot.saldo >= 0 ? "Cobrar ahora" : "A favor del cliente"}</span><span>{SersaleBase.fmtMonto(Math.abs(tot.saldo))}</span>
                      </div>
                    </>}
              </div>
            )}

            <button disabled={entregando} onClick={()=>entregar()}
              style={{width:"100%",minHeight:52,marginTop:20,borderRadius:14,border:"none",background:entregando?"#A3ABB3":"#2F6B4F",color:"#fff",fontWeight:700,fontSize:16,cursor:"pointer"}}>
              {entregando ? "Guardando…" : "✓ Entregar y emitir remito"}
            </button>
          </div>
        </div>
      );
    }
