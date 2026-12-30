/* ==========================================================================
   Micro Studio — 2호기 Barcode & Product Label Generator (v2.7)
   App State, Compatibility-Aware Format Picker, Currency Bar,
   12호기-Style Numbered CSV Editor, Smart Page Navigator & 4-Format Exports
   ========================================================================== */
(function () {
  'use strict';

  const {
    CONSTANTS, CURRENCIES, DEFAULT_STATE, PRESETS, BARCODE_FORMATS,
    SINGLE_SIZES, SINGLE_SIZES_BY_UNIT, SHEET_TEMPLATES, LABEL_FONTS, FONT_META, I18N
  } = window.BC;
  const {
    buildDocument, serializePageSvg, encodeBarcode,
    incrementBarcodeValue, fmt
  } = window.BC.engine;
  const exporter = window.BC.exporter;

  const MM_PER_IN = CONSTANTS.MM_PER_IN;

  let state = loadState();
  let currentDoc = null;
  let presetPicker = null;
  let formatPicker = null;
  let sheetPicker = null;

  function loadState() {
    try {
      const raw = localStorage.getItem(CONSTANTS.STORAGE_KEY);
      if (raw) return Object.assign({}, DEFAULT_STATE, JSON.parse(raw));
    } catch (_) {}
    return Object.assign({}, DEFAULT_STATE);
  }

  function saveState() {
    try {
      localStorage.setItem(CONSTANTS.STORAGE_KEY, JSON.stringify(state));
    } catch (_) {}
  }

  function t(key, fallback = '') {
    return window.MicroShell ? window.MicroShell.t(key, fallback) : (fallback || key);
  }

  function translateErr(errKey, params, fallback) {
    let msg = t(errKey, fallback || errKey);
    if (params) {
      Object.keys(params).forEach(k => {
        msg = msg.replace(new RegExp(`\\{${k}\\}`, 'g'), String(params[k]));
      });
    }
    return msg;
  }

  function toDisplayDim(mmVal, decimals) {
    if (state.unit === 'in') {
      return Number((mmVal / MM_PER_IN).toFixed(decimals !== undefined ? decimals : 2)).toString();
    }
    return Number(mmVal.toFixed(decimals !== undefined ? decimals : 1)).toString();
  }

  function fromDisplayDim(val) {
    const n = parseFloat(val);
    if (!Number.isFinite(n)) return 0;
    return state.unit === 'in' ? n * MM_PER_IN : n;
  }

  function getBasePxPerMm(doc) {
    if (!doc || !doc.pages || !doc.pages.length) return 2.6;
    if (doc.meta.mode === 'sheet') return 2.6;
    const p = doc.pages[0];
    return Math.max(4.8, Math.min(11.0, 560 / Math.max(p.w, 25)));
  }

  /* ---------- Currency Quick Bar ($ ₩ ¥ € £) ---------- */
  function buildCurrencyBar() {
    const bar = document.getElementById('currencyBar');
    if (!bar) return;
    bar.innerHTML = '';
    CURRENCIES.forEach(c => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'curr-btn';
      btn.dataset.sym = c.symbol;
      btn.title = c.label;
      btn.textContent = c.symbol;
      btn.addEventListener('click', () => applyCurrencySymbol(c.symbol));
      bar.appendChild(btn);
    });
  }

  function applyCurrencySymbol(sym) {
    const input = document.getElementById('inpPrice');
    const cur = String(state.price || '').trim();
    const symRegex = /^[$₩¥€£]\s*/;
    const existing = cur.match(symRegex);

    if (!cur) {
      state.price = sym;
    } else if (existing && existing[0].trim() === sym) {
      // Toggle off if clicking already active currency symbol
      state.price = cur.replace(symRegex, '');
    } else if (existing) {
      // Smartly swap leading symbol without duplicating
      state.price = sym + cur.replace(symRegex, '');
    } else {
      state.price = sym + cur;
    }

    if (input) {
      input.value = state.price;
      if (!cur) input.focus();
    }
    syncCurrencyHighlights();
    updateAll();
  }

  function syncCurrencyHighlights() {
    const cur = String(state.price || '').trim();
    document.querySelectorAll('#currencyBar .curr-btn').forEach(btn => {
      btn.classList.toggle('active', cur.startsWith(btn.dataset.sym));
    });
  }

  /* ---------- Smart Format Compatibility & Auto-Adaptation ---------- */
  function isFormatCompatibleWithCurrentInput(fmtId) {
    if (state.batchMode === 'list') {
      const lines = String(state.batchList || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
      if (!lines.length) return true;
      return lines.every(line => {
        const code = (line.split(',')[0] || '').trim();
        return encodeBarcode(fmtId, code).ok;
      });
    }
    if (state.batchMode === 'sequence') {
      const sample = incrementBarcodeValue(fmtId, state.seqPrefix, state.seqStart, state.seqPad);
      return encodeBarcode(fmtId, sample).ok;
    }
    return encodeBarcode(fmtId, state.code).ok;
  }

  function adaptCodesToFormat(fmtObj) {
    let adapted = false;

    // 1. Single code
    if (!encodeBarcode(fmtObj.id, state.code).ok) {
      state.code = fmtObj.sample;
      adapted = true;
    }

    // 2. Sequence settings (adapt prefix/start/pad if incompatible or switching numeric/alpha)
    const seqSample = incrementBarcodeValue(fmtObj.id, state.seqPrefix, state.seqStart, state.seqPad);
    if (!encodeBarcode(fmtObj.id, seqSample).ok || state.batchMode === 'sequence') {
      if (!encodeBarcode(fmtObj.id, seqSample).ok || (fmtObj.id !== 'CODE128' && fmtObj.id !== 'CODE39')) {
        state.seqPrefix = fmtObj.seq.prefix;
        state.seqStart = fmtObj.seq.start;
        state.seqPad = fmtObj.seq.pad;
        adapted = true;
      }
    }

    // 3. CSV List: preserve Product Name, Price, Note — ONLY update incompatible barcode column!
    if (state.batchMode === 'list') {
      const rawLines = String(state.batchList || '').split(/\r?\n/);
      let seqIdx = 0;
      let listChanged = false;
      const newLines = rawLines.map(raw => {
        const trimmed = raw.trim();
        if (!trimmed) return raw;
        const parts = trimmed.split(',').map(p => p.trim());
        const curCode = parts[0] || '';
        if (!encodeBarcode(fmtObj.id, curCode).ok) {
          parts[0] = incrementBarcodeValue(fmtObj.id, fmtObj.seq.prefix, fmtObj.seq.start + seqIdx, fmtObj.seq.pad);
          seqIdx++;
          listChanged = true;
          return parts.join(', ');
        }
        seqIdx++;
        return raw;
      });
      if (listChanged) {
        state.batchList = newLines.join('\n');
        adapted = true;
      }
    }

    return adapted;
  }

  /* ---------- Hybrid Pickers (PC Dropdown / Mobile Bottom Sheet) ---------- */
  function refreshPickers() {
    if (!window.MicroShell || !window.MicroShell.createPicker) return;

    // 1. Industry Presets Picker
    const presetTitle = t('lblPreset', 'Industry Preset');
    const presetItems = PRESETS.map(p => ({
      value: p.id,
      label: p.label,
      meta: p.meta,
      dim: p.dim
    }));
    presetItems.push({
      value: 'custom',
      label: t('presetCustom', 'Custom Label'),
      meta: `${state.format} · ${state.layout}`,
      dim: `${Math.round(state.labelW)}×${Math.round(state.labelH)}mm`
    });
    const presetVal = PRESETS.some(p => p.id === state.presetId) ? state.presetId : 'custom';

    if (!presetPicker) {
      presetPicker = window.MicroShell.createPicker({
        triggerId: 'btnPresetPicker',
        title: presetTitle,
        items: presetItems,
        selectedValue: presetVal,
        onSelect: (picked) => {
          const p = PRESETS.find(item => item.id === picked);
          if (!p) return;
          state.presetId = p.id;
          state.format = p.format;
          state.code = p.code;
          state.title = p.title;
          state.subtitle = p.subtitle;
          state.price = p.price;
          state.layout = p.layout;
          state.fontFamily = p.fontFamily;
          state.labelW = p.labelW;
          state.labelH = p.labelH;
          state.cornerR = p.cornerR;
          if (p.id === 'amazon_fba' && state.outputMode === 'sheet') {
            state.sheetId = 'avery5160';
          }
          syncAllControlsFromState();
          updateAll();
        }
      });
    } else {
      presetPicker.setOptions(presetItems, presetTitle);
      presetPicker.setValue(presetVal);
    }

    // 2. Barcode Format Picker (with localized description + compatibility hint!)
    const fmtTitle = t('lblFormat', 'Barcode Format');
    const fmtItems = BARCODE_FORMATS.map(f => {
      const compat = isFormatCompatibleWithCurrentInput(f.id);
      return {
        value: f.id,
        label: f.label,
        meta: t(f.metaKey, f.id),
        dim: compat ? `✓ ${t('fmtCompatOk', 'Compatible')}` : t(f.reqKey, '')
      };
    });

    const applyCompatStyling = () => {
      const sheetEl = document.getElementById('btnFormatPicker__sheet');
      if (!sheetEl) return;
      const opts = sheetEl.querySelectorAll('.micro-picker-opt');
      BARCODE_FORMATS.forEach((f, idx) => {
        if (!opts[idx]) return;
        const compat = isFormatCompatibleWithCurrentInput(f.id);
        opts[idx].classList.toggle('is-incompat', !compat && f.id !== state.format);
      });
    };

    if (!formatPicker) {
      formatPicker = window.MicroShell.createPicker({
        triggerId: 'btnFormatPicker',
        title: fmtTitle,
        items: fmtItems,
        selectedValue: state.format,
        onSelect: (picked) => {
          const f = BARCODE_FORMATS.find(item => item.id === picked);
          if (!f) return;
          state.format = f.id;
          state.presetId = 'custom';
          const adapted = adaptCodesToFormat(f);
          syncAllControlsFromState();
          updateAll();
          if (adapted && window.MicroShell) {
            window.MicroShell.toast(t('toastFormatAdapted', 'Auto-adapted codes to {fmt}').replace('{fmt}', f.label));
          }
        }
      });
    } else {
      formatPicker.setOptions(fmtItems, fmtTitle);
      formatPicker.setValue(state.format);
    }
    applyCompatStyling();

    // 3. Sticker Sheet Format Picker
    const sheetTitle = t('lblSheetTpl', 'Sticker Sheet Format');
    const sheetItems = SHEET_TEMPLATES.map(s => ({
      value: s.id,
      label: s.label,
      meta: `${s.cols} × ${s.rows} grid`,
      dim: s.dim
    }));
    if (!sheetPicker) {
      sheetPicker = window.MicroShell.createPicker({
        triggerId: 'btnSheetPicker',
        title: sheetTitle,
        items: sheetItems,
        selectedValue: state.sheetId,
        onSelect: (picked) => {
          state.sheetId = picked;
          refreshPickers();
          updateAll();
        }
      });
    } else {
      sheetPicker.setOptions(sheetItems, sheetTitle);
      sheetPicker.setValue(state.sheetId);
    }
  }

  function buildSingleSizeChips() {
    const wrap = document.getElementById('sizeChips');
    if (!wrap) return;
    const list = (SINGLE_SIZES_BY_UNIT && SINGLE_SIZES_BY_UNIT[state.unit]) || SINGLE_SIZES;
    wrap.innerHTML = '';
    list.forEach(sz => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip';
      btn.dataset.w = String(sz.w);
      btn.dataset.h = String(sz.h);
      btn.title = state.unit === 'in'
        ? `${sz.desc} (${sz.label})`
        : `${sz.desc} (${sz.w}×${sz.h}mm)`;
      btn.textContent = sz.label;
      btn.addEventListener('click', () => {
        state.labelW = sz.w;
        state.labelH = sz.h;
        state.presetId = 'custom';
        syncNumericInputs();
        syncChipHighlights();
        updateAll();
      });
      wrap.appendChild(btn);
    });
    syncChipHighlights();
  }

  function buildFontChips() {
    const wrap = document.getElementById('fontChips');
    if (!wrap) return;
    wrap.innerHTML = '';
    LABEL_FONTS.forEach(f => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip';
      btn.dataset.font = f.id;
      btn.textContent = f.label;
      btn.addEventListener('click', () => {
        state.fontFamily = f.id;
        syncChipHighlights();
        updateAll();
      });
      wrap.appendChild(btn);
    });
  }

  /* ---------- 12호기-Style CSV Line Gutter Renderer ---------- */
  function updateCsvGutter() {
    const gutter = document.getElementById('csvLineGutter');
    const ta = document.getElementById('inpBatchList');
    const countPill = document.getElementById('batchCountPill');
    if (!gutter || !ta) return;

    const lines = String(state.batchList || '').split(/\r?\n/);
    const nonEmptyCount = lines.filter(l => l.trim()).length;
    const totalRows = Math.max(6, lines.length);

    let html = '';
    for (let i = 0; i < totalRows; i++) {
      const raw = (lines[i] || '').trim();
      let isErr = false;
      if (raw) {
        const code = (raw.split(',')[0] || '').trim();
        isErr = !encodeBarcode(state.format, code).ok;
      }
      html += `<div class="csv-gutter-num${isErr ? ' is-err' : ''}">${i + 1}</div>`;
    }
    gutter.innerHTML = html;
    gutter.scrollTop = ta.scrollTop;

    if (countPill) {
      countPill.textContent = `${Math.min(nonEmptyCount, CONSTANTS.MAX_BATCH_ITEMS)} / ${CONSTANTS.MAX_BATCH_ITEMS}`;
    }
  }

  /* ---------- Sync Controls <-> State ---------- */
  function syncSegActive(segId, val) {
    const seg = document.getElementById(segId);
    if (!seg) return;
    seg.querySelectorAll('button[data-val]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.val === String(val));
    });
  }

  function syncVisibility() {
    const isSheet = state.outputMode === 'sheet';
    const singleBox = document.getElementById('singleSizeControls');
    const sheetBox = document.getElementById('sheetControls');
    const calibRow = document.getElementById('rowCalib');
    if (singleBox) singleBox.hidden = isSheet;
    if (sheetBox) sheetBox.hidden = !isSheet;
    if (calibRow) calibRow.hidden = !isSheet;

    const bm = state.batchMode || 'repeat';
    const boxRep = document.getElementById('batchRepeatBox');
    const repSheet = document.getElementById('batchRepeatSheetWrap');
    const repSingleNote = document.getElementById('batchRepeatSingleNote');
    const boxSeq = document.getElementById('batchSeqBox');
    const boxLst = document.getElementById('batchListBox');
    const tagEl = document.getElementById('batchPanelTag');
    const countPill = document.getElementById('batchCountPill');

    if (boxRep) boxRep.hidden = bm !== 'repeat';
    if (repSheet) repSheet.hidden = !isSheet;
    if (repSingleNote) repSingleNote.hidden = isSheet;
    if (boxSeq) boxSeq.hidden = bm !== 'sequence';
    if (boxLst) boxLst.hidden = bm !== 'list';

    if (tagEl) {
      const key = bm === 'sequence' ? 'batchTagSeq' : (bm === 'list' ? 'batchTagList' : 'batchTagRepeat');
      tagEl.textContent = t(key);
    }
    if (countPill) {
      countPill.hidden = bm !== 'list';
    }
  }

  function syncNumericInputs() {
    const isIn = state.unit === 'in';
    const unitTxt = isIn ? 'in' : 'mm';
    document.querySelectorAll('.unit-dyn').forEach(el => { el.textContent = unitTxt; });

    const setDim = (id, mmVal, stepMm, stepIn, minMm, maxMm) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.step = isIn ? String(stepIn) : String(stepMm);
      el.min = isIn ? (minMm / MM_PER_IN).toFixed(2) : String(minMm);
      el.max = isIn ? (maxMm / MM_PER_IN).toFixed(2) : String(maxMm);
      el.value = toDisplayDim(mmVal, isIn ? 2 : 1);
    };

    setDim('numLabelW', state.labelW, 1, 0.05, 20, 180);
    setDim('numLabelH', state.labelH, 1, 0.05, 12, 120);

    const setRaw = (id, v) => {
      const el = document.getElementById(id);
      if (el) el.value = String(v);
    };
    setRaw('numBarHeight', state.barHeightPct);
    setRaw('numQuietZone', Number(state.quietZoneMm).toFixed(1));
    setRaw('numCornerR', Number(state.cornerR).toFixed(1));
    setRaw('numCopies', state.sheetCopies);
    setRaw('numSeqStart', state.seqStart);
    setRaw('numSeqPad', state.seqPad);
    setRaw('numSeqCount', state.seqCount);
  }

  function syncChipHighlights() {
    document.querySelectorAll('#sizeChips .chip').forEach(btn => {
      const dw = Math.abs(parseFloat(btn.dataset.w) - state.labelW);
      const dh = Math.abs(parseFloat(btn.dataset.h) - state.labelH);
      btn.classList.toggle('active', dw < 0.25 && dh < 0.25);
    });
    document.querySelectorAll('#fontChips .chip').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.font === state.fontFamily);
    });
    document.querySelectorAll('#layoutGrid .layout-card').forEach(btn => {
      const act = btn.dataset.val === state.layout;
      btn.classList.toggle('active', act);
      btn.setAttribute('aria-pressed', act ? 'true' : 'false');
    });
    syncCurrencyHighlights();
  }

  function syncAllControlsFromState() {
    syncSegActive('segOutputMode', state.outputMode);
    syncSegActive('segUnit', state.unit);
    syncSegActive('segBarDensity', state.barDensity);
    syncSegActive('segBatchMode', state.batchMode);

    const setVal = (id, v) => {
      const el = document.getElementById(id);
      if (el) el.value = v !== undefined ? String(v) : '';
    };
    setVal('inpCode', state.code);
    setVal('inpTitle', state.title);
    setVal('inpSubtitle', state.subtitle);
    setVal('inpPrice', state.price);
    setVal('inpSeqPrefix', state.seqPrefix);
    setVal('inpBatchList', state.batchList);

    const setChk = (id, v) => {
      const el = document.getElementById(id);
      if (el) el.checked = Boolean(v);
    };
    setChk('chkHumanText', state.showHumanText);
    setChk('chkBorder', state.showBorder);
    setChk('chkCutLine', state.showCutLine);
    setChk('chkCalib', state.showCalib);

    syncNumericInputs();
    buildSingleSizeChips();
    syncChipHighlights();
    syncVisibility();
    updateCsvGutter();
    refreshPickers();
    if (window.MicroShell) window.MicroShell.syncSegments();
  }

  /* ---------- Render Preview Pages, Telemetry & Smart Page Navigator ---------- */
  function applyZoomToSheets() {
    if (!currentDoc || !currentDoc.pages.length) return;
    const z = window.MicroShell ? window.MicroShell.state.zoom : 1;
    const basePx = getBasePxPerMm(currentDoc);
    document.querySelectorAll('#canvasScroll .sheet-page').forEach((el, idx) => {
      const p = currentDoc.pages[idx];
      if (!p) return;
      el.style.width = `${Math.max(120, Math.round(p.w * basePx * z))}px`;
      el.style.height = `${Math.max(70, Math.round(p.h * basePx * z))}px`;
    });
  }

  function updateTelemetry(doc) {
    const sc = doc.scanInfo;
    const strip = document.getElementById('scanStrip');
    const msgEl = document.getElementById('scanMsg');
    const metEl = document.getElementById('scanMetrics');
    const chkEl = document.getElementById('checkDigitNote');
    const tbBadge = document.getElementById('toolbarScanBadge');

    if (strip && msgEl && metEl) {
      strip.classList.remove('is-warn', 'is-err');
      if (sc.status === 'err') {
        strip.classList.add('is-err');
        msgEl.textContent = sc.error || t('scanErr', 'Invalid Code');
        metEl.textContent = state.format;
      } else if (sc.status === 'warn') {
        strip.classList.add('is-warn');
        msgEl.textContent = t('scanWarn', 'Bars Too Narrow');
        metEl.textContent = `X=${sc.moduleMm.toFixed(2)}mm · QZ ${sc.quietZoneMm.toFixed(1)}mm`;
      } else {
        msgEl.textContent = t('scanOk', 'Scannable');
        metEl.textContent = `X=${sc.moduleMm.toFixed(2)}mm · QZ ${sc.quietZoneMm.toFixed(1)}mm`;
      }
    }

    if (chkEl) {
      if (sc.checkDigitAdded !== null && sc.checkDigitAdded !== undefined) {
        chkEl.textContent = t('autoCheckFmt', 'Auto check digit: {d}').replace('{d}', sc.checkDigitAdded);
        chkEl.hidden = false;
      } else {
        chkEl.hidden = true;
      }
    }

    if (tbBadge) {
      tbBadge.classList.remove('is-warn', 'is-err');
      if (sc.status === 'err') {
        tbBadge.classList.add('is-err');
        tbBadge.textContent = `✕ ${t('scanErr', 'Invalid Code')}`;
      } else if (sc.status === 'warn') {
        tbBadge.classList.add('is-warn');
        tbBadge.textContent = `⚠ ${t('scanWarn', 'Bars Too Narrow')} (${sc.moduleMm.toFixed(2)}mm)`;
      } else {
        tbBadge.textContent = `✓ ${t('scanOk', 'Scannable')} · ${sc.moduleMm.toFixed(2)}mm`;
      }
    }

    const info = document.getElementById('pageInfo');
    if (info) {
      const m = doc.meta;
      if (m.mode === 'sheet') {
        info.textContent = `${m.sheetLabel} · ${m.totalLabels} labels · ${doc.pages.length}p`;
      } else {
        const dim = state.unit === 'in'
          ? `${(m.labelW / MM_PER_IN).toFixed(2)}×${(m.labelH / MM_PER_IN).toFixed(2)}"`
          : `${fmt(m.labelW)}×${fmt(m.labelH)}mm`;
        info.textContent = `${dim} · ${state.format}` + (doc.pages.length > 1 ? ` · ${doc.pages.length}p` : '');
      }
    }
  }

  function syncCompactPageNav(activeIdx, total) {
    const sel = document.getElementById('selPageJump');
    const prev = document.getElementById('btnPagePrev');
    const next = document.getElementById('btnPageNext');
    if (sel) sel.value = String(activeIdx);
    if (prev) prev.disabled = activeIdx <= 0;
    if (next) next.disabled = activeIdx >= total - 1;
  }

  function useCompactPageNav(totalPages) {
    return totalPages >= 6 || (window.innerWidth <= 1140 && totalPages >= 4);
  }

  function renderPageNavigation(doc) {
    const pillsWrap = document.getElementById('pagePills');
    const compactWrap = document.getElementById('pageNavCompact');
    const sel = document.getElementById('selPageJump');
    const n = doc.pages.length;

    if (n <= 1) {
      if (pillsWrap) { pillsWrap.innerHTML = ''; pillsWrap.hidden = true; }
      if (compactWrap) compactWrap.hidden = true;
      return;
    }

    const activeIdx = Math.min(window.MicroShell ? window.MicroShell.state.activePage : 0, n - 1);

    if (!useCompactPageNav(n)) {
      if (compactWrap) compactWrap.hidden = true;
      if (pillsWrap) {
        pillsWrap.innerHTML = '';
        pillsWrap.hidden = false;
        for (let i = 0; i < n; i++) {
          const pill = document.createElement('button');
          pill.type = 'button';
          pill.className = 'page-pill' + (i === activeIdx ? ' active' : '');
          pill.dataset.page = String(i);
          pill.textContent = `P${i + 1}`;
          pillsWrap.appendChild(pill);
        }
      }
    } else {
      // 6+ pages (or 4+ pages on <=1140px tablet): Compact smart navigator [ ‹ ] [ P1 / N ▾ ] [ › ]
      if (pillsWrap) { pillsWrap.innerHTML = ''; pillsWrap.hidden = true; }
      if (compactWrap && sel) {
        compactWrap.hidden = false;
        let opts = '';
        for (let i = 0; i < n; i++) {
          opts += `<option value="${i}">P${i + 1} / ${n}</option>`;
        }
        sel.innerHTML = opts;
        syncCompactPageNav(activeIdx, n);
      }
    }
  }

  function updateAll() {
    saveState();
    currentDoc = buildDocument(state, translateErr);

    const scroller = document.getElementById('canvasScroll');
    if (scroller) {
      const isSingle = currentDoc.meta.mode === 'single';
      scroller.innerHTML = currentDoc.pages.map((p, idx) => (
        `<div class="sheet-page label-sheet${isSingle ? ' is-single-sticker' : ''}" data-page-index="${idx}">${serializePageSvg(p, { forEditable: false, xmlDecl: false })}</div>`
      )).join('');
    }

    updateTelemetry(currentDoc);
    renderPageNavigation(currentDoc);
    updateCsvGutter();

    if (window.MicroShell) {
      window.MicroShell.refreshPages();
    }
    applyZoomToSheets();
  }

  /* ---------- Download Modal & Used Free Fonts Modal ---------- */
  function openDownloadModal() {
    if (!currentDoc) return;
    const n = currentDoc.pages.length;
    const m = currentDoc.meta;
    const unitTag = state.unit === 'in' ? 'inch' : 'mm';

    const banner = document.getElementById('dlScopeBanner');
    if (banner) {
      const dim = state.unit === 'in'
        ? `${(m.labelW / MM_PER_IN).toFixed(2)}×${(m.labelH / MM_PER_IN).toFixed(2)} in`
        : `${fmt(m.labelW)}×${fmt(m.labelH)} mm`;
      if (m.mode === 'sheet') {
        banner.textContent = t('dlScopeSheet')
          .replace('{n}', n)
          .replace('{sheet}', m.sheetLabel)
          .replace('{count}', m.totalLabels);
      } else if (n === 1) {
        banner.textContent = t('dlScopeSingle').replace('{dim}', dim);
      } else {
        banner.textContent = t('dlScopeMultiSingle').replace('{n}', n).replace('{dim}', dim);
      }
    }

    const badgeJpg = document.getElementById('badgeJpg');
    const badgeSvgE = document.getElementById('badgeSvgEdit');
    const badgeSvgO = document.getElementById('badgeSvgOut');
    const svgEditDesc = document.getElementById('svgEditDesc');
    const badgeText = n > 1 ? t('badgeZipFiles').replace('{n}', n) : t('badgeOneFile');
    if (badgeJpg) badgeJpg.textContent = n > 1 ? badgeText : '300 DPI';
    if (badgeSvgE) badgeSvgE.textContent = n > 1 ? badgeText : `${unitTag} Vector`;
    if (badgeSvgO) badgeSvgO.textContent = n > 1 ? badgeText : '100% Vector';
    if (svgEditDesc) svgEditDesc.textContent = t('svgEditDesc').replace('{unit}', unitTag);

    const setLbl = (id, keySingle, keyZip) => {
      const el = document.querySelector(`#${id} span`);
      if (el) el.textContent = t(n > 1 ? keyZip : keySingle);
    };
    setLbl('btnDlJpg', 'dlJpgBtn', 'dlJpgZipBtn');
    setLbl('btnSvgEditable', 'svgEditBtn', 'svgEditZipBtn');
    setLbl('btnSvgOutline', 'svgOutlineBtn', 'svgOutlineZipBtn');

    ['pdfStatus', 'jpgStatus', 'svgEditStatus', 'svgOutlineStatus'].forEach(id => {
      const el = document.getElementById(id);
      if (el) { el.style.display = 'none'; el.textContent = ''; }
    });

    window.MicroShell.openModal('downloadModal');
  }

  function openFontsModal() {
    const used = exporter.getUsedFontFamilies(currentDoc);
    const usedWrap = document.getElementById('fontsUsedList');
    const allWrap = document.getElementById('fontsAllList');
    const sampleText = (state.title || 'Handmade Soy Candle 8oz').slice(0, 26);

    const makeRow = (fam) => {
      const meta = FONT_META[fam];
      if (!meta) return '';
      return `
        <div class="font-item">
          <div class="font-item-info">
            <span class="font-item-name">${meta.label}</span>
            <span class="font-item-sample" style="font-family:${meta.css};">${sampleText} · 123456</span>
          </div>
          <a href="${meta.page}" target="_blank" rel="noopener noreferrer" class="btn">Google Fonts ↗</a>
        </div>`;
    };

    if (usedWrap) usedWrap.innerHTML = used.map(makeRow).join('');
    if (allWrap) {
      const rest = Object.keys(FONT_META).filter(k => !used.includes(k));
      allWrap.innerHTML = rest.map(makeRow).join('');
    }
    window.MicroShell.openModal('fontsModal');
  }

  function showStatus(id, msg) {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = msg;
    el.style.display = msg ? 'block' : 'none';
  }

  /* ---------- Event Wiring ---------- */
  function wireSeg(segId, onChange) {
    const seg = document.getElementById(segId);
    if (!seg) return;
    seg.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-val]');
      if (!btn) return;
      seg.querySelectorAll('button[data-val]').forEach(b => b.classList.toggle('active', b === btn));
      onChange(btn.dataset.val);
    });
  }

  function wireEvents() {
    wireSeg('segOutputMode', (val) => {
      state.outputMode = val;
      syncVisibility();
      updateAll();
      if (window.MicroShell) window.MicroShell.setZoomMode('fit');
    });

    wireSeg('segUnit', (val) => {
      state.unit = val;
      syncNumericInputs();
      buildSingleSizeChips();
      refreshPickers();
      updateTelemetry(currentDoc);
      saveState();
      if (window.MicroShell) window.MicroShell.syncSegments();
    });

    wireSeg('segBarDensity', (val) => {
      state.barDensity = val;
      updateAll();
    });

    wireSeg('segBatchMode', (val) => {
      state.batchMode = val;
      syncVisibility();
      refreshPickers();
      updateAll();
    });

    // Layout cards
    const layGrid = document.getElementById('layoutGrid');
    if (layGrid) {
      layGrid.addEventListener('click', (e) => {
        const card = e.target.closest('.layout-card[data-val]');
        if (!card) return;
        state.layout = card.dataset.val;
        state.presetId = 'custom';
        syncChipHighlights();
        refreshPickers();
        updateAll();
      });
    }

    // Text fields
    const bindText = (id, key, markCustom, onExtra) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('input', () => {
        state[key] = el.value;
        if (markCustom) state.presetId = 'custom';
        if (onExtra) onExtra();
        updateAll();
      });
    };
    bindText('inpCode', 'code', true, () => refreshPickers());
    bindText('inpTitle', 'title', true);
    bindText('inpSubtitle', 'subtitle', true);
    bindText('inpPrice', 'price', true, () => syncCurrencyHighlights());
    bindText('inpSeqPrefix', 'seqPrefix', false, () => refreshPickers());
    bindText('inpBatchList', 'batchList', false, () => {
      updateCsvGutter();
      refreshPickers();
    });

    // Sync CSV line gutter scroll with textarea
    const taBatch = document.getElementById('inpBatchList');
    const gutter = document.getElementById('csvLineGutter');
    if (taBatch && gutter) {
      taBatch.addEventListener('scroll', () => {
        gutter.scrollTop = taBatch.scrollTop;
      }, { passive: true });
    }

    // Compact Page Navigator controls (6+ pages)
    const btnPrev = document.getElementById('btnPagePrev');
    const btnNext = document.getElementById('btnPageNext');
    const selJump = document.getElementById('selPageJump');
    if (btnPrev) {
      btnPrev.addEventListener('click', () => {
        const cur = window.MicroShell ? window.MicroShell.state.activePage : 0;
        if (cur > 0) window.MicroShell.scrollToPage(cur - 1);
      });
    }
    if (btnNext) {
      btnNext.addEventListener('click', () => {
        const cur = window.MicroShell ? window.MicroShell.state.activePage : 0;
        const max = currentDoc ? currentDoc.pages.length - 1 : 0;
        if (cur < max) window.MicroShell.scrollToPage(cur + 1);
      });
    }
    if (selJump) {
      selJump.addEventListener('change', () => {
        const idx = parseInt(selJump.value, 10);
        if (Number.isFinite(idx) && window.MicroShell) {
          window.MicroShell.scrollToPage(idx);
        }
      });
    }

    // Numeric steppers
    const bindDim = (id, key, minMm, maxMm) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('input', () => {
        const mm = fromDisplayDim(el.value);
        if (mm >= minMm && mm <= maxMm) {
          state[key] = mm;
          state.presetId = 'custom';
          syncChipHighlights();
          updateAll();
        }
      });
    };
    bindDim('numLabelW', 'labelW', 20, 180);
    bindDim('numLabelH', 'labelH', 12, 120);

    const bindNum = (id, key, lo, hi) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('input', () => {
        const v = parseFloat(el.value);
        if (Number.isFinite(v)) {
          state[key] = Math.max(lo, Math.min(hi, v));
          updateAll();
        }
      });
    };
    bindNum('numBarHeight', 'barHeightPct', 28, 72);
    bindNum('numQuietZone', 'quietZoneMm', 1.5, 8.0);
    bindNum('numCornerR', 'cornerR', 0, 6.0);
    bindNum('numCopies', 'sheetCopies', 0, 120);
    bindNum('numSeqStart', 'seqStart', 0, 999999999999);
    bindNum('numSeqPad', 'seqPad', 1, 13);
    bindNum('numSeqCount', 'seqCount', 1, 120);

    // Checkboxes
    const bindChk = (id, key) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('change', () => {
        state[key] = el.checked;
        updateAll();
      });
    };
    bindChk('chkHumanText', 'showHumanText');
    bindChk('chkBorder', 'showBorder');
    bindChk('chkCutLine', 'showCutLine');
    bindChk('chkCalib', 'showCalib');

    // Sample batch list button (auto-matches current barcode format!)
    const btnSample = document.getElementById('btnSampleList');
    if (btnSample) {
      btnSample.addEventListener('click', () => {
        const f = BARCODE_FORMATS.find(item => item.id === state.format) || BARCODE_FORMATS[0];
        const sampleRows = [
          ['Soy Candle 8oz', '$18.00', 'Vanilla'],
          ['Lavender Soap Bar', '$9.50', '4.5oz'],
          ['Linen Room Spray', '$14.00', '100ml'],
          ['Cedar Wood Diffuser', '$24.00', 'Gift Box']
        ];
        state.batchList = sampleRows.map((row, idx) => {
          const code = incrementBarcodeValue(f.id, f.seq.prefix, f.seq.start + idx, f.seq.pad);
          return `${code}, ${row[0]}, ${row[1]}, ${row[2]}`;
        }).join('\n');
        const ta = document.getElementById('inpBatchList');
        if (ta) ta.value = state.batchList;
        updateCsvGutter();
        refreshPickers();
        updateAll();
        window.MicroShell.toast(t('toastSampleLoaded'));
      });
    }

    // Toolbar: Reset / Save / Load / Download
    const btnReset = document.getElementById('btnReset');
    if (btnReset) {
      btnReset.addEventListener('click', async () => {
        const ok = await window.MicroShell.confirm({
          title: t('confirmResetTitle'),
          message: t('confirmResetMsg'),
          okLabel: t('confirmOk'),
          cancelLabel: t('confirmCancel')
        });
        if (!ok) return;
        state = Object.assign({}, DEFAULT_STATE);
        syncAllControlsFromState();
        updateAll();
        window.MicroShell.setZoomMode('fit');
        window.MicroShell.toast(t('toastReset'));
      });
    }

    const btnSave = document.getElementById('btnSaveJson');
    if (btnSave) {
      btnSave.addEventListener('click', () => {
        const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
        exporter.downloadBlob(blob, `MicroStudio_Barcode_${state.format}.json`);
        window.MicroShell.toast(t('toastSaved'));
      });
    }

    const btnLoad = document.getElementById('btnLoadJson');
    const fileInput = document.getElementById('fileLoadJson');
    if (btnLoad && fileInput) {
      btnLoad.addEventListener('click', () => fileInput.click());
      fileInput.addEventListener('change', (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          try {
            const parsed = JSON.parse(String(reader.result || ''));
            state = Object.assign({}, DEFAULT_STATE, parsed);
            syncAllControlsFromState();
            updateAll();
            window.MicroShell.toast(t('toastLoaded'));
          } catch (_) {
            window.MicroShell.toast(t('toastLoadErr'), true);
          }
          fileInput.value = '';
        };
        reader.readAsText(file);
      });
    }

    const btnDl = document.getElementById('btnOpenDownload');
    if (btnDl) btnDl.addEventListener('click', openDownloadModal);

    const btnFonts = document.getElementById('btnGetFonts');
    if (btnFonts) btnFonts.addEventListener('click', openFontsModal);

    // 4-Format Download Buttons (12호기 style ✓ status + toast)
    const btnPdf = document.getElementById('btnDlPdf');
    if (btnPdf) {
      btnPdf.addEventListener('click', async () => {
        btnPdf.disabled = true;
        try {
          await exporter.exportPdf(currentDoc, state, (m) => showStatus('pdfStatus', m));
          const msg = t('dlNotePdf');
          showStatus('pdfStatus', `✓ ${msg}`);
          window.MicroShell.toast(msg);
        } catch (err) {
          showStatus('pdfStatus', err.message || 'PDF export failed');
        } finally {
          btnPdf.disabled = false;
        }
      });
    }

    const btnJpg = document.getElementById('btnDlJpg');
    if (btnJpg) {
      btnJpg.addEventListener('click', async () => {
        btnJpg.disabled = true;
        try {
          const cnt = await exporter.exportJpg(currentDoc, state, (m) => showStatus('jpgStatus', m));
          const msg = t('dlNoteJpg').replace('{n}', cnt);
          showStatus('jpgStatus', `✓ ${msg}`);
          window.MicroShell.toast(msg);
        } catch (err) {
          showStatus('jpgStatus', err.message || 'JPG export failed');
        } finally {
          btnJpg.disabled = false;
        }
      });
    }

    const btnSvgE = document.getElementById('btnSvgEditable');
    if (btnSvgE) {
      btnSvgE.addEventListener('click', async () => {
        btnSvgE.disabled = true;
        try {
          const cnt = await exporter.exportEditableSvg(currentDoc, state);
          const unitTag = state.unit === 'in' ? 'in' : 'mm';
          const msg = t('dlNoteSvgEdit').replace('{n}', cnt).replace('{unit}', unitTag);
          showStatus('svgEditStatus', `✓ ${msg}`);
          window.MicroShell.toast(msg);
        } catch (err) {
          showStatus('svgEditStatus', err.message || 'SVG export failed');
        } finally {
          btnSvgE.disabled = false;
        }
      });
    }

    const btnSvgO = document.getElementById('btnSvgOutline');
    if (btnSvgO) {
      btnSvgO.addEventListener('click', async () => {
        btnSvgO.disabled = true;
        try {
          const cnt = await exporter.exportOutlineSvg(currentDoc, state, (m) => showStatus('svgOutlineStatus', m));
          const msg = t('dlNoteSvgOut').replace('{n}', cnt);
          showStatus('svgOutlineStatus', `✓ ${msg}`);
          window.MicroShell.toast(msg);
        } catch (err) {
          showStatus('svgOutlineStatus', err.message || 'Outline SVG export failed');
        } finally {
          btnSvgO.disabled = false;
        }
      });
    }
  }

  /* ---------- Bootstrap ---------- */
  function init() {
    buildSingleSizeChips();
    buildFontChips();
    buildCurrencyBar();

    window.MicroShell.init({
      i18n: I18N,
      showPcBannerOnMobile: false,
      getContentSize: () => {
        if (!currentDoc || !currentDoc.pages.length) return { width: 540, height: 340 };
        const p = currentDoc.pages[0];
        const basePx = getBasePxPerMm(currentDoc);
        return { width: p.w * basePx, height: p.h * basePx };
      },
      onZoomChange: () => applyZoomToSheets(),
      onActivePageChange: (idx, total) => {
        if (useCompactPageNav(total)) syncCompactPageNav(idx, total);
      },
      onLangChange: () => {
        syncVisibility();
        refreshPickers();
        updateAll();
      }
    });

    wireEvents();
    window.addEventListener('resize', () => {
      if (currentDoc) renderPageNavigation(currentDoc);
    }, { passive: true });
    syncAllControlsFromState();
    updateAll();
    window.MicroShell.setZoomMode('fit');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
