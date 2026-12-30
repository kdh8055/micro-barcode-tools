/* ==========================================================================
   Micro Studio — 2호기 Barcode & Product Label Generator (v2.6)
   Unified 4-Format Exporter:
   1. Print-Ready 1:1 Vector PDF (jsPDF true-scale vector bars/cutlines + crisp text layer)
   2. 300dpi JPG Image (single or auto-ZIP for multi-page)
   3. Editable Text SVG (transparent, zero clip-masks, clean layers, single or ZIP)
   4. Outline Path SVG (opentype.js glyph outlines incl. CJK + offline fallback, single or ZIP)
   ========================================================================== */
(function (root) {
  'use strict';

  const BC = (root.BC = root.BC || {});
  const otCache = new Map();

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1800);
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function safeSlug(str) {
    const cleaned = String(str || 'Label')
      .replace(/[^a-zA-Z0-9가-힣ぁ-んァ-ヶ一-龥_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 32);
    return cleaned || 'Label';
  }

  function fileBase(doc, state) {
    const m = doc.meta;
    if (m.mode === 'sheet') {
      return `MicroStudio_Barcode_${state.format}_${m.sheetId}_${m.totalLabels}labels`;
    }
    const codeSlug = safeSlug(state.batchMode === 'repeat' ? state.code : `${state.format}_Batch`);
    const dimSlug = state.unit === 'in'
      ? `${(m.labelW / 25.4).toFixed(2)}x${(m.labelH / 25.4).toFixed(2)}in`
      : `${Math.round(m.labelW)}x${Math.round(m.labelH)}mm`;
    return `MicroStudio_Barcode_${state.format}_${codeSlug}_${dimSlug}`;
  }

  /* ---------- Font Resolution (12호기 CJK + Latin-Ext + Weight Auto-Resolver) ---------- */
  function resolveFontRequest(tx) {
    const text = String(tx.text || '');
    const w = (tx.weight === '700' || tx.weight === '600' || Number(tx.weight) >= 600) ? '700' : '400';

    if (/[\uAC00-\uD7AF\u3130-\u318F]/.test(text)) {
      return { family: 'Noto Sans KR', subset: w === '700' ? 'latin700' : 'latin400' };
    }
    if (/[\u3040-\u30FF]/.test(text)) {
      return { family: 'Noto Sans JP', subset: w === '700' ? 'latin700' : 'latin400' };
    }
    if (/[\u4E00-\u9FFF]/.test(text)) {
      return { family: 'Noto Sans SC', subset: w === '700' ? 'latin700' : 'latin400' };
    }

    const fam = (BC.FONT_META && BC.FONT_META[tx.fontFamily]) ? tx.fontFamily : 'Inter';
    if ((fam === 'Noto Sans' || fam === 'Noto Serif') && /[\u0100-\u024F\u0152\u0153]/.test(text)) {
      return { family: fam, subset: w === '700' ? 'latin-ext700' : 'latin-ext400' };
    }
    return { family: fam, subset: w === '700' ? 'latin700' : 'latin400' };
  }

  function getUsedFontFamilies(doc) {
    const used = new Set();
    if (!doc || !doc.pages) return ['Inter'];
    doc.pages.forEach(p => {
      Object.values(p.groups).forEach(g => {
        g.texts.forEach(tx => {
          const r = resolveFontRequest(tx);
          used.add(r.family);
        });
      });
    });
    return used.size ? Array.from(used) : ['Inter'];
  }

  async function loadOpentypeFont(family, subset) {
    const key = `${family}__${subset}`;
    if (otCache.has(key)) return otCache.get(key);
    if (!root.opentype) return null;
    const meta = (BC.FONT_META && BC.FONT_META[family]) || BC.FONT_META['Inter'];
    const urls = (meta && meta.urls && (meta.urls[subset] || meta.urls.latin400)) || [];
    for (const url of urls) {
      try {
        const res = await fetch(url);
        if (!res.ok) continue;
        const buf = await res.arrayBuffer();
        const font = root.opentype.parse(buf);
        otCache.set(key, font);
        return font;
      } catch (_) {
        // try fallback URL
      }
    }
    // Fallback to regular weight of same family if bold failed
    if (subset !== 'latin400' && meta && meta.urls && meta.urls.latin400) {
      for (const url of meta.urls.latin400) {
        try {
          const res = await fetch(url);
          if (!res.ok) continue;
          const buf = await res.arrayBuffer();
          const font = root.opentype.parse(buf);
          otCache.set(key, font);
          return font;
        } catch (_) {}
      }
    }
    return null;
  }

  /* ---------- Canvas Rendering (300/450 DPI for JPG & Hybrid PDF Text Layer) ---------- */
  function getSmartDpi(doc) {
    const isMobile = root.innerWidth <= 960;
    if (doc.meta.mode === 'single') {
      return isMobile ? 300 : 450;
    }
    if (isMobile || doc.pages.length > 4) return 220;
    return 300;
  }

  function drawRoundedRectCtx(ctx, x, y, w, h, r) {
    const rad = Math.min(r || 0, w / 2, h / 2);
    ctx.beginPath();
    if (rad <= 0.01) {
      ctx.rect(x, y, w, h);
    } else {
      ctx.moveTo(x + rad, y);
      ctx.lineTo(x + w - rad, y);
      ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
      ctx.lineTo(x + w, y + h - rad);
      ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
      ctx.lineTo(x + rad, y + h);
      ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
      ctx.lineTo(x, y + rad);
      ctx.quadraticCurveTo(x, y, x + rad, y);
      ctx.closePath();
    }
  }

  function renderPageToCanvas(page, dpi, textOnly) {
    const pxPerMm = dpi / 25.4;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(page.w * pxPerMm));
    canvas.height = Math.max(1, Math.round(page.h * pxPerMm));
    const ctx = canvas.getContext('2d');
    ctx.scale(pxPerMm, pxPerMm);

    if (!textOnly) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, page.w, page.h);
    }

    const groupOrder = textOnly
      ? ['BarcodeText', 'LabelText', 'CalibGuide']
      : ['LabelFrames', 'BarcodeBars', 'BarcodeText', 'LabelText', 'CutLines', 'CalibGuide'];

    ctx.textBaseline = 'alphabetic';

    groupOrder.forEach(gName => {
      const grp = page.groups[gName];
      if (!grp) return;

      if (!textOnly) {
        grp.rects.forEach(r => {
          ctx.save();
          drawRoundedRectCtx(ctx, r.x, r.y, r.w, r.h, r.rx || 0);
          if (r.fill && r.fill !== 'none') {
            ctx.fillStyle = r.fill;
            ctx.fill();
          }
          if (r.stroke && r.stroke !== 'none') {
            ctx.strokeStyle = r.stroke;
            ctx.lineWidth = Math.max(0.16, r.strokeWidth || 0.2);
            ctx.stroke();
          }
          ctx.restore();
        });
        grp.lines.forEach(l => {
          ctx.save();
          ctx.strokeStyle = l.stroke || '#cbd5e1';
          ctx.lineWidth = Math.max(0.16, l.strokeWidth || 0.2);
          ctx.beginPath();
          ctx.moveTo(l.x1, l.y1);
          ctx.lineTo(l.x2, l.y2);
          ctx.stroke();
          ctx.restore();
        });
      }

      grp.texts.forEach(tx => {
        ctx.save();
        ctx.fillStyle = tx.color || '#111827';
        ctx.font = `${tx.weight || '400'} ${tx.size}px ${tx.fontCss || tx.fontFamily}`;
        ctx.textAlign = tx.align === 'middle' ? 'center' : (tx.align === 'end' ? 'right' : 'left');
        ctx.fillText(tx.text, tx.x, tx.y);
        ctx.restore();
      });
    });

    return canvas;
  }

  function releaseCanvas(canvas) {
    canvas.width = 0;
    canvas.height = 0;
  }

  /* ---------- 1. Print-Ready 1:1 Vector PDF (jsPDF) ---------- */
  async function exportPdf(doc, state, onStatus) {
    if (!root.jspdf || !root.jspdf.jsPDF) throw new Error('jsPDF library failed to load.');
    if (document.fonts && document.fonts.ready) await document.fonts.ready;

    const { jsPDF } = root.jspdf;
    const { hexToRgb } = BC.engine;
    const first = doc.pages[0];
    const pdf = new jsPDF({
      orientation: first.w >= first.h ? 'landscape' : 'portrait',
      unit: 'mm',
      format: [first.w, first.h],
      compress: true
    });
    const dpi = getSmartDpi(doc);

    const drawVectorGroups = (page) => {
      // Crisp white page background
      pdf.setFillColor(255, 255, 255);
      pdf.rect(0, 0, page.w, page.h, 'F');

      const vectorGroups = ['LabelFrames', 'BarcodeBars', 'CutLines', 'CalibGuide'];
      vectorGroups.forEach(gName => {
        const grp = page.groups[gName];
        if (!grp) return;

        grp.rects.forEach(r => {
          const hasFill = r.fill && r.fill !== 'none';
          const hasStroke = r.stroke && r.stroke !== 'none';
          if (!hasFill && !hasStroke) return;
          if (hasFill) {
            const [fr, fg, fb] = hexToRgb(r.fill);
            pdf.setFillColor(fr, fg, fb);
          }
          if (hasStroke) {
            const [sr, sg, sb] = hexToRgb(r.stroke);
            pdf.setDrawColor(sr, sg, sb);
            pdf.setLineWidth(r.strokeWidth || 0.2);
          }
          const style = hasFill && hasStroke ? 'FD' : (hasFill ? 'F' : 'S');
          if (r.rx && r.rx > 0.05) {
            pdf.roundedRect(r.x, r.y, r.w, r.h, r.rx, r.rx, style);
          } else {
            pdf.rect(r.x, r.y, r.w, r.h, style);
          }
        });

        grp.lines.forEach(l => {
          const [sr, sg, sb] = hexToRgb(l.stroke || '#cbd5e1');
          pdf.setDrawColor(sr, sg, sb);
          pdf.setLineWidth(l.strokeWidth || 0.2);
          pdf.line(l.x1, l.y1, l.x2, l.y2);
        });
      });
    };

    for (let i = 0; i < doc.pages.length; i++) {
      const page = doc.pages[i];
      if (i > 0) {
        pdf.addPage([page.w, page.h], page.w >= page.h ? 'landscape' : 'portrait');
      }
      if (onStatus) onStatus(`Building vector PDF ${i + 1} / ${doc.pages.length}...`);

      // 1. Pure vector bars, frames, cut-lines, and 30mm/1" calibration ruler
      drawVectorGroups(page);

      // 2. Transparent high-DPI text overlay (100% Google Font & CJK fidelity)
      const textCanvas = renderPageToCanvas(page, dpi, true);
      const dataUrl = textCanvas.toDataURL('image/png');
      releaseCanvas(textCanvas);
      pdf.addImage(dataUrl, 'PNG', 0, 0, page.w, page.h, undefined, 'FAST');
    }

    pdf.save(`${fileBase(doc, state)}.pdf`);
    return doc.pages.length;
  }

  /* ---------- 2. 300dpi JPG Export ---------- */
  async function exportJpg(doc, state, onStatus) {
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    const base = fileBase(doc, state);
    const dpi = getSmartDpi(doc);

    const toBlob = (canvas) => new Promise((resolve, reject) => {
      canvas.toBlob(b => (b ? resolve(b) : reject(new Error('JPG encode failed'))), 'image/jpeg', 0.95);
    });

    if (doc.pages.length === 1) {
      if (onStatus) onStatus(`Rendering ${dpi} DPI JPG...`);
      const canvas = renderPageToCanvas(doc.pages[0], dpi, false);
      const blob = await toBlob(canvas);
      releaseCanvas(canvas);
      downloadBlob(blob, `${base}_${dpi}dpi.jpg`);
      return 1;
    }

    if (!root.JSZip) throw new Error('JSZip library failed to load.');
    const zip = new root.JSZip();
    for (let i = 0; i < doc.pages.length; i++) {
      if (onStatus) onStatus(`Rendering JPG ${i + 1} / ${doc.pages.length} (${dpi} DPI)...`);
      const canvas = renderPageToCanvas(doc.pages[i], dpi, false);
      const blob = await toBlob(canvas);
      releaseCanvas(canvas);
      const suffix = doc.meta.mode === 'sheet' ? `p${pad2(i + 1)}` : `${pad2(i + 1)}_${safeSlug(doc.pages[i].itemCode)}`;
      zip.file(`${base}_${suffix}.jpg`, blob);
    }
    const zipBlob = await zip.generateAsync({ type: 'blob' });
    downloadBlob(zipBlob, `${base}_JPG_${dpi}dpi.zip`);
    return doc.pages.length;
  }

  /* ---------- 3. Editable Text SVG Export ---------- */
  async function exportEditableSvg(doc, state) {
    const base = fileBase(doc, state);
    const svgOpts = { forEditable: true, xmlDecl: true, unit: state.unit === 'in' ? 'in' : 'mm' };
    if (doc.pages.length === 1) {
      const svgStr = BC.engine.serializePageSvg(doc.pages[0], svgOpts);
      downloadBlob(new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' }), `${base}.svg`);
      return 1;
    }

    if (!root.JSZip) throw new Error('JSZip library failed to load.');
    const zip = new root.JSZip();
    doc.pages.forEach((p, i) => {
      const suffix = doc.meta.mode === 'sheet' ? `p${pad2(i + 1)}` : `${pad2(i + 1)}_${safeSlug(p.itemCode)}`;
      zip.file(`${base}_${suffix}.svg`, BC.engine.serializePageSvg(p, svgOpts));
    });
    const zipBlob = await zip.generateAsync({ type: 'blob' });
    downloadBlob(zipBlob, `${base}_EditableSVG.zip`);
    return doc.pages.length;
  }

  /* ---------- 4. Outline Path SVG Export (opentype.js + CJK) ---------- */
  async function exportOutlineSvg(doc, state, onStatus) {
    if (!root.opentype) throw new Error('opentype.js failed to load.');
    const { fmt, escapeXml } = BC.engine;
    const base = fileBase(doc, state);

    // Collect unique (family, subset) pairs needed across all pages
    const reqMap = new Map();
    doc.pages.forEach(p => {
      Object.values(p.groups).forEach(g => {
        g.texts.forEach(tx => {
          const r = resolveFontRequest(tx);
          reqMap.set(`${r.family}__${r.subset}`, r);
        });
      });
    });

    const famsLabel = Array.from(new Set(Array.from(reqMap.values()).map(v => v.family))).join(', ');
    if (onStatus) onStatus(`Loading static font(s): ${famsLabel || 'Inter'}...`);

    const loaded = new Map();
    for (const [k, req] of reqMap.entries()) {
      const font = await loadOpentypeFont(req.family, req.subset);
      if (font) loaded.set(k, font);
    }

    const buildOneOutline = (page) => {
      const groupOrder = ['LabelFrames', 'BarcodeBars', 'BarcodeText', 'LabelText', 'CutLines', 'CalibGuide'];
      let body = '';
      groupOrder.forEach(gName => {
        const grp = page.groups[gName];
        if (!grp || (!grp.rects.length && !grp.lines.length && !grp.texts.length)) return;
        body += `  <g id="${gName}">\n`;
        grp.rects.forEach(r => {
          const rxAttr = r.rx && r.rx > 0 ? ` rx="${fmt(r.rx)}" ry="${fmt(r.rx)}"` : '';
          const fillAttr = ` fill="${r.fill || 'none'}"`;
          const strokeAttr = r.stroke && r.stroke !== 'none'
            ? ` stroke="${r.stroke}" stroke-width="${fmt(r.strokeWidth || 0.2)}"`
            : ' stroke="none"';
          body += `    <rect x="${fmt(r.x)}" y="${fmt(r.y)}" width="${fmt(r.w)}" height="${fmt(r.h)}"${rxAttr}${fillAttr}${strokeAttr}/>\n`;
        });
        grp.lines.forEach(l => {
          body += `    <line x1="${fmt(l.x1)}" y1="${fmt(l.y1)}" x2="${fmt(l.x2)}" y2="${fmt(l.y2)}" stroke="${l.stroke}" stroke-width="${fmt(l.strokeWidth || 0.2)}"/>\n`;
        });
        grp.texts.forEach(tx => {
          const req = resolveFontRequest(tx);
          const font = loaded.get(`${req.family}__${req.subset}`);
          if (font) {
            const adv = font.getAdvanceWidth(tx.text, tx.size);
            let drawX = tx.x;
            if (tx.align === 'middle') drawX = tx.x - adv / 2;
            else if (tx.align === 'end') drawX = tx.x - adv;
            const d = font.getPath(tx.text, drawX, tx.y, tx.size).toPathData(2);
            if (d) {
              body += `    <path d="${d}" fill="${tx.color || '#111827'}" stroke="none"/>\n`;
            }
          } else {
            // Graceful fallback to text node if CDN unreachable for a specific CJK subset
            const anchor = tx.align && tx.align !== 'start' ? ` text-anchor="${tx.align}"` : '';
            body += `    <text x="${fmt(tx.x)}" y="${fmt(tx.y)}" font-family="${escapeXml(tx.fontFamily)}" font-size="${fmt(tx.size)}"${anchor} fill="${tx.color || '#111827'}">${escapeXml(tx.text)}</text>\n`;
          }
        });
        body += `  </g>\n`;
      });
      const isIn = state.unit === 'in';
      const wAttr = isIn ? `${Number((page.w / 25.4).toFixed(4))}in` : `${fmt(page.w)}mm`;
      const hAttr = isIn ? `${Number((page.h / 25.4).toFixed(4))}in` : `${fmt(page.h)}mm`;
      return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" version="1.1" width="${wAttr}" height="${hAttr}" viewBox="0 0 ${fmt(page.w)} ${fmt(page.h)}">\n${body}</svg>`;
    };

    if (doc.pages.length === 1) {
      if (onStatus) onStatus('Converting all label text to pure vector paths...');
      downloadBlob(new Blob([buildOneOutline(doc.pages[0])], { type: 'image/svg+xml;charset=utf-8' }), `${base}_Outline.svg`);
      return 1;
    }

    if (!root.JSZip) throw new Error('JSZip library failed to load.');
    const zip = new root.JSZip();
    for (let i = 0; i < doc.pages.length; i++) {
      if (onStatus) onStatus(`Outlining ${i + 1} / ${doc.pages.length}...`);
      const suffix = doc.meta.mode === 'sheet' ? `p${pad2(i + 1)}` : `${pad2(i + 1)}_${safeSlug(doc.pages[i].itemCode)}`;
      zip.file(`${base}_Outline_${suffix}.svg`, buildOneOutline(doc.pages[i]));
    }
    const zipBlob = await zip.generateAsync({ type: 'blob' });
    downloadBlob(zipBlob, `${base}_OutlineSVG.zip`);
    return doc.pages.length;
  }

  BC.exporter = {
    downloadBlob,
    getUsedFontFamilies,
    exportPdf,
    exportJpg,
    exportEditableSvg,
    exportOutlineSvg
  };
})(typeof window !== 'undefined' ? window : globalThis);
