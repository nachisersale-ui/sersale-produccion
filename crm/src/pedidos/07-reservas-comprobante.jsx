    // ── COMPROBANTE DE RESERVA ──────────────────────────────
    // PDF para mandarle al cliente por WhatsApp cuando reserva: qué reservó, cuándo y
    // por dónde lo retira, cuánto dejó de seña y cuánto resta. Reemplaza al papel con
    // duplicado. Un comprobante junta todo lo que ese cliente tiene pendiente (cada
    // ítem es una reserva aparte en la base). No guarda nada: se arma con lo que hay.
    // (Usa los cálculos de 07-reservas.jsx y los datos de la empresa de 07-muestras.jsx.)

    const RSC_NOTAS = [
      "El peso final de cada pieza puede variar: el importe se ajusta al peso real al momento del retiro.",
      "La seña se descuenta del total. El saldo se abona al retirar.",
      "Por cambios o consultas escribinos por WhatsApp al 11-6763-7860.",
    ];

    /** Las reservas que van en el comprobante de `r`: lo pendiente del mismo cliente (mismo nombre y mismo contacto). */
    function rscDelCliente(todas, r) {
      const contacto = x => String((x && x.contacto) || "").trim();
      const suyas = (todas || []).filter(x => x.estado !== "entregada" && SersaleBase.mismoNombre(x.cliente, r.cliente) && contacto(x) === contacto(r));
      const lista = suyas.length > 0 ? suyas : [r];
      return rsvOrdenar(lista, "reserva");
    }

    /** Importes del comprobante: total (mínimo y tope), seña y saldo. `aConfirmar` si algún ítem no tiene precio. */
    function rscImportes(lista) {
      const aConfirmar = lista.some(r => rsvTotal(r) == null);
      const total = lista.reduce((s, r) => s + (rsvTotal(r) || 0), 0);
      const totalMax = lista.reduce((s, r) => s + (rsvTotalMax(r) != null ? rsvTotalMax(r) : rsvTotal(r) || 0), 0);
      const sena = lista.reduce((s, r) => s + (Number(r.sena) || 0), 0);
      return { aConfirmar, total, totalMax, sena, saldo: Math.max(0, total - sena), saldoMax: Math.max(0, totalMax - sena) };
    }

    const rscArchivo = lista => "Comprobante de reserva - " + String(lista[0].cliente || "cliente").replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim() + ".pdf";

    function rscPDF(lista) {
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
      const sucursalDe = r => RSV_SUCURSALES.find(s => s.id === rsvSucursal(r));
      const retiroDe = r => rsvDiaTexto(r.fechaRetiro);
      const mismoRetiro = lista.every(r => String(r.fechaRetiro || "") === String(r0.fechaRetiro || "") && rsvSucursal(r) === rsvSucursal(r0));
      let y = 13;

      function encabezado() {
        try { if (logo) doc.addImage(logo.datos, "JPEG", mx, y - 4, 20, 20 * logo.alto / logo.ancho, "logo"); } catch (e) { console.error("Logo del comprobante:", e); }
        doc.setFont("helvetica", "bold"); doc.setFontSize(11.5); doc.setTextColor(164, 35, 42);
        doc.text(MUE_EMPRESA.nombre, mx + 23, y + 1);
        doc.setFont("helvetica", "normal"); doc.setFontSize(6.6); doc.setTextColor(90);
        MUE_EMPRESA.lineas.forEach((l, i) => doc.text(l, mx + 23, y + 5.4 + i * 3.2));
        y += 19;
        doc.setDrawColor(164, 35, 42); doc.setLineWidth(0.6); doc.line(mx, y, W - mx, y);
        y += 7.5;
        doc.setFont("helvetica", "bold"); doc.setFontSize(15); doc.setTextColor(25);
        doc.text("COMPROBANTE DE RESERVA", mx, y);
        y += 4.6;
        doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(110);
        doc.text("Emitido el " + SersaleBase.fmtFecha(SersaleBase.hoy()) + " a las " + SersaleBase.fmtHora(new Date()), mx, y);
        y += 7;
      }
      const rotulo = (t, x, yy) => { doc.setFont("helvetica", "normal"); doc.setFontSize(6.2); doc.setTextColor(130); doc.text(t, x, yy); };

      encabezado();

      // Cliente
      rotulo("CLIENTE", mx, y);
      rotulo("FECHA DE LA RESERVA", mx + pw * 0.68, y);
      doc.setFont("helvetica", "bold"); doc.setFontSize(11); doc.setTextColor(25);
      doc.text(corto(r0.cliente || "-", pw * 0.64), mx, y + 4.6);
      doc.text(SersaleBase.fmtFecha(r0.fechaReserva) || "-", mx + pw * 0.68, y + 4.6);
      y += 9.5;
      const contacto = String(r0.contacto || "").split(/\n+/).map(txt).filter(Boolean).slice(0, 3);
      if (contacto.length) {
        rotulo("CONTACTO", mx, y);
        doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.setTextColor(50);
        contacto.forEach((l, i) => doc.text(corto(l, pw), mx, y + 4.2 + i * 4));
        y += 4.2 + contacto.length * 4 + 1.5;
      }
      y += 2;

      // Retiro (cuando todo se retira el mismo día por la misma sucursal)
      if (mismoRetiro) {
        const s = sucursalDe(r0);
        doc.setFillColor(247, 234, 234); doc.setDrawColor(164, 35, 42); doc.setLineWidth(0.35);
        doc.roundedRect(mx, y, pw, 17, 2, 2, "FD");
        rotulo("RETIRA EL", mx + 4, y + 5);
        rotulo("POR", mx + pw * 0.5, y + 5);
        doc.setFont("helvetica", "bold"); doc.setFontSize(11.5); doc.setTextColor(164, 35, 42);
        doc.text(r0.fechaRetiro ? retiroDe(r0) : "Fecha a confirmar", mx + 4, y + 10.6);
        doc.text(s.nombre, mx + pw * 0.5, y + 10.6);
        doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(70);
        doc.text(s.calle + ", CABA", mx + pw * 0.5, y + 14.4);
        y += 22;
      }

      // Detalle
      const cx = [mx, mx + pw * 0.36, mx + pw * 0.56, mx + pw];
      doc.setFillColor(42, 51, 59); doc.rect(mx, y, pw, 6, "F");
      doc.setFont("helvetica", "bold"); doc.setFontSize(6.8); doc.setTextColor(255);
      doc.text("QUÉ RESERVA", cx[0] + 2, y + 4);
      doc.text("KILOS", cx[1], y + 4);
      doc.text("PRECIO/KG", cx[2], y + 4);
      doc.text("TOTAL ESTIMADO", cx[3] - 2, y + 4, { align: "right" });
      y += 6;
      lista.forEach(r => {
        const total = rsvTotal(r), alto = mismoRetiro ? 8.5 : 12.5;
        if (y + alto > H - 62) { doc.addPage(); y = 13; }
        doc.setFont("helvetica", "bold"); doc.setFontSize(9.5); doc.setTextColor(25);
        doc.text(corto((rsvCant(r) > 1 ? rsvCant(r) + " × " : "") + txt(r.item), cx[1] - cx[0] - 4), cx[0] + 2, y + 5.6);
        doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.setTextColor(40);
        doc.text(corto(rsvKgRango(r.kg, rsvKgHasta(r)) + (rsvCant(r) > 1 ? " c/u" : ""), cx[2] - cx[1] - 2), cx[1], y + 5.6);
        doc.text(Number(r.precioKg) > 0 ? SersaleBase.fmtMonto(r.precioKg) : "A convenir", cx[2], y + 5.6);
        doc.setFont("helvetica", "bold");
        doc.text(total != null ? rsvMontoRango(total, rsvTotalMax(r)) : "A confirmar", cx[3] - 2, y + 5.6, { align: "right" });
        if (!mismoRetiro) {
          doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(164, 35, 42);
          doc.text(corto("Retira: " + (r.fechaRetiro ? retiroDe(r) : "fecha a confirmar") + " · " + sucursalDe(r).nombre + " (" + sucursalDe(r).calle + ")", pw - 4), cx[0] + 2, y + 10);
        }
        doc.setDrawColor(215); doc.setLineWidth(0.2); doc.line(mx, y + alto, W - mx, y + alto);
        y += alto;
      });
      y += 5;

      // Importes
      const m = rscImportes(lista);
      const xr = W - mx, xl = mx + pw * 0.42;
      const renglon = (t, valor, fuerte) => {
        doc.setFont("helvetica", fuerte ? "bold" : "normal"); doc.setFontSize(fuerte ? 10.5 : 9); doc.setTextColor(fuerte ? 25 : 70);
        doc.text(t, xl, y);
        doc.setFont("helvetica", "bold"); doc.setTextColor(fuerte ? 164 : 40, fuerte ? 35 : 40, fuerte ? 42 : 40);
        doc.text(valor, xr - 2, y, { align: "right" });
        y += fuerte ? 6.5 : 5.2;
      };
      const totalTexto = m.aConfirmar ? (m.total > 0 ? rsvMontoRango(m.total, m.totalMax) + " + a confirmar" : "A confirmar") : rsvMontoRango(m.total, m.totalMax);
      renglon("Total estimado", totalTexto, false);
      renglon("Seña recibida", SersaleBase.fmtMonto(m.sena), false);
      doc.setDrawColor(164, 35, 42); doc.setLineWidth(0.4); doc.line(xl, y - 2.2, xr, y - 2.2);
      y += 2.6;
      const saldoTexto = m.aConfirmar ? "A confirmar" : m.saldoMax <= 0 ? "Pagado" : m.saldo > 0 ? rsvMontoRango(m.saldo, m.saldoMax) : "hasta " + SersaleBase.fmtMonto(m.saldoMax);
      renglon("Saldo al retirar", saldoTexto, true);

      // Notas, al pie
      let yn = H - 34;
      if (y + 6 > yn) { doc.addPage(); }
      doc.setDrawColor(215); doc.setLineWidth(0.2); doc.line(mx, yn - 4, W - mx, yn - 4);
      doc.setFont("helvetica", "normal"); doc.setFontSize(7.2); doc.setTextColor(95);
      RSC_NOTAS.forEach(n => { doc.splitTextToSize(n, pw).forEach(l => { doc.text(l, mx, yn); yn += 3.5; }); yn += 0.8; });
      doc.setFont("helvetica", "bold"); doc.setFontSize(9); doc.setTextColor(164, 35, 42);
      doc.text("¡Gracias por elegirnos! Felices fiestas.", W / 2, H - 9, { align: "center" });
      return doc;
    }

    /**
     * Entrega un PDF: en el teléfono abre el menú de compartir SOLO con el archivo (sin
     * título ni texto: al cliente le llega nada más que el PDF); en la computadora lo descarga.
     */
    function rscCompartir(doc, nombre, tituloListo) {
      const ua = navigator.userAgent || "";
      const esMovil = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua) || (/Mac/i.test(ua) && navigator.maxTouchPoints > 1);
      const archivo = () => new File([doc.output("blob")], nombre, { type: "application/pdf" });
      if (esMovil && navigator.share && navigator.canShare && navigator.canShare({ files: [archivo()] })) {
        navigator.share({ files: [archivo()] }).catch(async e => {
          if (e && e.name === "AbortError") return; // cerró el menú: no se baja nada
          // El iPhone solo abre el menú de compartir como respuesta a un toque: si ese toque
          // "venció" (se guardó algo en el medio), se pide uno más.
          if (e && e.name === "NotAllowedError") {
            const seguir = await SersaleUI.confirmar({ titulo: tituloListo || "El PDF está listo", cuerpo: "Tocá «Compartir» para mandarlo por WhatsApp.", aceptar: "Compartir", cancelar: "Cerrar" });
            if (seguir) navigator.share({ files: [archivo()] }).catch(e2 => { if (!(e2 && e2.name === "AbortError")) doc.save(nombre); });
            return;
          }
          doc.save(nombre);
        });
        return;
      }
      doc.save(nombre);
    }

    /** Arma el comprobante y lo comparte (WhatsApp) o lo descarga. */
    function rscEnviar(todas, r) {
      try {
        const lista = rscDelCliente(todas, r);
        rscCompartir(rscPDF(lista), rscArchivo(lista), "El comprobante está listo");
      } catch (e) {
        console.error(e);
        SersaleUI.toast("No se pudo armar el comprobante. Probá de nuevo.", { tipo: "error" });
      }
    }
