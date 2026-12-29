/* ==========================================================================
   Micro Studio UI v2.1 — Unified Shell Behavior Module
   Path in workspace:  micro-studio/_shared/micro-shell.js
   Path in each repo:  js/micro-shell.js (synced via _shared/sync-core.ps1)

   Provides:
   - Dark / Light theme persistence (localStorage)
   - 4-Language switcher (EN / KR / JP / ZH) with automatic [data-i18n] updates
   - Chrome / Folder Mode Tabs (.mode-tabs) auto-wiring
   - External Number Steppers (.num-stepper) with float-safe precision & clamp
   - Unified Zoom controller (Fit | 100% | − | +) with zero-scrollbar single-page Fit
   - Bidirectional Page Pill <-> Canvas Scroll Sync (auto-highlights current page!)
   - Mobile Envelope-Flap Layered Preview Sheet + Bottom Action Bar proxy
   - Unified Modals (open/close, backdrop, Esc) + Custom Confirm Dialog + Toast
   - Dismissible PC-Recommended Banner (auto-visible on mobile when enabled)
   ========================================================================== */
(function (global) {
  'use strict';

  const STORAGE_THEME = 'micro_studio_theme';
  const STORAGE_LANG = 'micro_studio_lang';

  const MicroShell = {
    state: {
      theme: 'light',
      lang: 'en',
      uiMode: 'basic',
      zoomMode: 'fit', // 'fit' | '100' | 'custom'
      zoom: 1,
      minZoom: 0.25,
      maxZoom: 3.0,
      zoomStep: 0.1,
      activePage: 0,
      mobilePreviewOpen: false,
      i18nDict: null,
      onLangChange: null,
      onThemeChange: null,
      onModeChange: null,
      onZoomChange: null,
      onActivePageChange: null,
      onPreviewOpen: null,
      getContentSize: null,
    },

    _toastTimer: null,
    _confirmResolver: null,
    _resizeObserver: null,
    _scrollRaf: null,
    _suppressScrollSyncUntil: 0,

    /**
     * Initialize all standard Micro Studio shell controls.
     * @param {Object} opts
     */
    init(opts = {}) {
      this.state.i18nDict = opts.i18n || null;
      this.state.onLangChange = opts.onLangChange || null;
      this.state.onThemeChange = opts.onThemeChange || null;
      this.state.onModeChange = opts.onModeChange || null;
      this.state.onZoomChange = opts.onZoomChange || null;
      this.state.onActivePageChange = opts.onActivePageChange || null;
      this.state.onPreviewOpen = opts.onPreviewOpen || null;
      this.state.getContentSize = opts.getContentSize || null;

      this._initTheme();
      this._initLang();
      this._initModeTabs();
      this._initSlidingSegments();
      this._initNumberSteppers();
      this._initZoom();
      this._initPageScrollSync();
      this._initMobilePreviewSheet();
      this._initModals();
      if (opts.showPcBannerOnMobile) {
        this._initPcBanner(opts.pcBannerStorageKey || 'micro_studio_pc_banner_dismissed');
      }
      return this;
    },

    /* ---------- Theme (Light / Dark) ---------- */
    _initTheme() {
      let saved = null;
      try {
        saved = localStorage.getItem(STORAGE_THEME);
      } catch (_) {}
      const initial = saved === 'dark' || saved === 'light'
        ? saved
        : (document.documentElement.getAttribute('data-theme') || 'light');
      this.setTheme(initial, false);

      const btn = document.getElementById('btnThemeToggle');
      if (btn) {
        btn.addEventListener('click', () => {
          this.setTheme(this.state.theme === 'dark' ? 'light' : 'dark', true);
        });
      }
    },

    setTheme(theme, persist = true) {
      this.state.theme = theme === 'dark' ? 'dark' : 'light';
      document.documentElement.setAttribute('data-theme', this.state.theme);
      if (persist) {
        try {
          localStorage.setItem(STORAGE_THEME, this.state.theme);
        } catch (_) {}
      }
      if (typeof this.state.onThemeChange === 'function') {
        this.state.onThemeChange(this.state.theme);
      }
    },

    /* ---------- Language (EN / KO / JA / ZH) ---------- */
    _initLang() {
      let saved = null;
      try {
        saved = localStorage.getItem(STORAGE_LANG);
      } catch (_) {}
      const supported = ['en', 'ko', 'ja', 'zh'];
      let initial = 'en';
      if (saved && supported.includes(saved)) {
        initial = saved;
      } else {
        const nav = (navigator.language || 'en').slice(0, 2).toLowerCase();
        if (supported.includes(nav)) initial = nav;
      }

      const bar = document.getElementById('langBar');
      if (bar) {
        bar.querySelectorAll('.lang-btn').forEach((btn) => {
          btn.addEventListener('click', () => {
            const lang = btn.getAttribute('data-lang');
            if (lang) this.setLang(lang, true);
          });
        });
      }
      this.setLang(initial, false);
    },

    setLang(lang, persist = true) {
      this.state.lang = lang;
      document.documentElement.setAttribute('lang', lang);
      if (persist) {
        try {
          localStorage.setItem(STORAGE_LANG, lang);
        } catch (_) {}
      }

      const bar = document.getElementById('langBar');
      if (bar) {
        bar.querySelectorAll('.lang-btn').forEach((btn) => {
          btn.classList.toggle('active', btn.getAttribute('data-lang') === lang);
        });
      }

      if (this.state.i18nDict) {
        const dict = this.state.i18nDict[lang] || this.state.i18nDict.en || {};
        const fallback = this.state.i18nDict.en || {};
        document.querySelectorAll('[data-i18n]').forEach((el) => {
          const key = el.getAttribute('data-i18n');
          const val = dict[key] !== undefined ? dict[key] : fallback[key];
          if (val !== undefined) el.textContent = val;
        });
        document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
          const key = el.getAttribute('data-i18n-placeholder');
          const val = dict[key] !== undefined ? dict[key] : fallback[key];
          if (val !== undefined) el.setAttribute('placeholder', val);
        });
        document.querySelectorAll('[data-i18n-title]').forEach((el) => {
          const key = el.getAttribute('data-i18n-title');
          const val = dict[key] !== undefined ? dict[key] : fallback[key];
          if (val !== undefined) el.setAttribute('title', val);
        });
      }

      if (typeof this.state.onLangChange === 'function') {
        this.state.onLangChange(lang);
      }
      this.syncSegments();
    },

    t(key, fallback = '') {
      const dict = this.state.i18nDict;
      if (!dict) return fallback || key;
      const cur = dict[this.state.lang] || {};
      const en = dict.en || {};
      return cur[key] !== undefined ? cur[key] : (en[key] !== undefined ? en[key] : (fallback || key));
    },

    /* ---------- Chrome / Folder Mode Tabs (.mode-tabs) ---------- */
    _initModeTabs() {
      const tabsWrap = document.getElementById('modeTabs') || document.querySelector('.mode-tabs');
      if (!tabsWrap) return;
      const root = document.getElementById('appRoot');
      if (root) {
        this.state.uiMode = root.getAttribute('data-ui-mode') || 'basic';
      }
      tabsWrap.addEventListener('click', (e) => {
        const btn = e.target.closest('.mode-tab[data-val]');
        if (!btn) return;
        this.setUiMode(btn.getAttribute('data-val'));
      });
    },

    setUiMode(mode) {
      this.state.uiMode = mode;
      const root = document.getElementById('appRoot');
      if (root) root.setAttribute('data-ui-mode', mode);
      document.querySelectorAll('.mode-tabs .mode-tab[data-val]').forEach((btn) => {
        const active = btn.getAttribute('data-val') === mode;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-selected', active ? 'true' : 'false');
      });
      if (typeof this.state.onModeChange === 'function') {
        this.state.onModeChange(mode);
      }
      requestAnimationFrame(() => this.syncSegments());
    },

    /* ---------- Auto-Sliding Segmented Controls (.seg) ----------
       Uses pure CSS percentage variables (--seg-n, --seg-i) so the thumb
       stays 100% locked across desktop/mobile resizes without stale pixel widths! */
    _initSlidingSegments() {
      document.querySelectorAll('.seg').forEach((seg) => this._attachSeg(seg));
    },

    _attachSeg(seg) {
      if (!seg || seg.dataset.segBound === '1') return;
      seg.dataset.segBound = '1';

      let thumb = seg.querySelector(':scope > .seg-thumb');
      if (!thumb) {
        thumb = document.createElement('span');
        thumb.className = 'seg-thumb';
        thumb.setAttribute('aria-hidden', 'true');
        seg.insertBefore(thumb, seg.firstChild);
      }
      seg.classList.add('has-thumb');

      this._positionSegThumb(seg);
      requestAnimationFrame(() => {
        requestAnimationFrame(() => seg.classList.add('seg-animated'));
      });

      // Observe ONLY button class changes or child list changes (never seg's own class)
      const mo = new MutationObserver((mutations) => {
        const relevant = mutations.some((m) => m.target !== seg || m.type === 'childList');
        if (relevant) this._positionSegThumb(seg);
      });
      mo.observe(seg, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
    },

    _positionSegThumb(seg) {
      const thumb = seg.querySelector(':scope > .seg-thumb');
      const buttons = Array.from(seg.querySelectorAll(':scope > button'));
      if (!thumb || buttons.length === 0) return;

      const activeIdx = buttons.findIndex((b) => b.classList.contains('active'));
      if (activeIdx < 0) {
        thumb.style.opacity = '0';
        return;
      }

      thumb.style.opacity = '1';
      seg.style.setProperty('--seg-n', String(buttons.length));
      seg.style.setProperty('--seg-i', String(activeIdx));
    },

    syncSegments() {
      document.querySelectorAll('.seg').forEach((seg) => {
        if (seg.dataset.segBound !== '1') this._attachSeg(seg);
        else this._positionSegThumb(seg);
      });
    },

    /* ---------- External Tactile Number Steppers (.num-stepper) ----------
       Supports single tap/click, keyboard Enter/Space, AND Press-and-Hold
       continuous stepping (mouse + mobile touch) with smooth acceleration! */
    _initNumberSteppers() {
      const applyStep = (btn) => {
        const wrap = btn.closest('.num-stepper');
        const input = wrap ? wrap.querySelector('input[type="number"]') : null;
        if (!input || input.disabled) return false;

        const dir = Number(btn.getAttribute('data-step')) || 0;
        const stepAttr = input.getAttribute('step');
        const step = (stepAttr && stepAttr !== 'any' && Number(stepAttr) > 0) ? Number(stepAttr) : 1;
        const cur = Number.isFinite(parseFloat(input.value)) ? parseFloat(input.value) : 0;
        let next = cur + dir * step;

        const minAttr = input.getAttribute('min');
        const maxAttr = input.getAttribute('max');
        if (minAttr !== null && minAttr !== '' && Number.isFinite(Number(minAttr))) {
          next = Math.max(Number(minAttr), next);
        }
        if (maxAttr !== null && maxAttr !== '' && Number.isFinite(Number(maxAttr))) {
          next = Math.min(Number(maxAttr), next);
        }

        // Floating-point safe rounding matching step decimal places
        const decimals = (String(step).split('.')[1] || '').length;
        const nextStr = decimals > 0 ? next.toFixed(decimals) : String(Math.round(next));
        if (input.value === nextStr) return false;

        input.value = nextStr;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      };

      let holdTimer = null;
      let repeatTimer = null;
      let activeBtn = null;
      let repeatCount = 0;

      const stopHold = () => {
        if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
        if (repeatTimer) { clearTimeout(repeatTimer); repeatTimer = null; }
        if (activeBtn) {
          activeBtn.classList.remove('is-holding');
          activeBtn = null;
        }
        repeatCount = 0;
      };

      const scheduleNextRepeat = () => {
        if (!activeBtn) return;
        const delay = repeatCount < 8 ? 85 : (repeatCount < 22 ? 48 : 28);
        repeatTimer = setTimeout(() => {
          if (!activeBtn) return;
          repeatCount++;
          const moved = applyStep(activeBtn);
          if (!moved) {
            stopHold();
            return;
          }
          scheduleNextRepeat();
        }, delay);
      };

      // Pointer Events handle both Mouse and Touch seamlessly
      document.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        const btn = e.target.closest('.num-stepper .step-btn[data-step]');
        if (!btn || btn.disabled) return;
        e.preventDefault(); // Prevents text selection & duplicate click synthesis
        stopHold();
        activeBtn = btn;
        btn.classList.add('is-holding');
        try { btn.setPointerCapture(e.pointerId); } catch (_) {}

        applyStep(btn);
        holdTimer = setTimeout(() => {
          if (!activeBtn) return;
          scheduleNextRepeat();
        }, 340);
      });

      document.addEventListener('pointerup', stopHold);
      document.addEventListener('pointercancel', stopHold);
      document.addEventListener('lostpointercapture', stopHold);
      global.addEventListener('blur', stopHold);

      // Prevent long-press context menu on touch steppers
      document.addEventListener('contextmenu', (e) => {
        if (e.target.closest('.num-stepper .step-btn[data-step]')) {
          e.preventDefault();
        }
      });

      // Keyboard accessibility (Enter / Space)
      document.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        const btn = e.target.closest('.num-stepper .step-btn[data-step]');
        if (!btn) return;
        e.preventDefault();
        applyStep(btn);
      });
    },

    /* ---------- Zoom Controller (Fit | 100% | − | +) ---------- */
    _initZoom() {
      const btnFit = document.getElementById('btnZoomFit');
      const btn100 = document.getElementById('btnZoom100');
      const btnOut = document.getElementById('btnZoomOut');
      const btnIn = document.getElementById('btnZoomIn');

      if (btnFit) btnFit.addEventListener('click', () => this.setZoomMode('fit'));
      if (btn100) btn100.addEventListener('click', () => this.setZoomMode('100'));
      if (btnOut) btnOut.addEventListener('click', () => this.stepZoom(-1));
      if (btnIn) btnIn.addEventListener('click', () => this.stepZoom(1));

      const scroller = document.getElementById('canvasScroll');
      if (scroller && typeof ResizeObserver !== 'undefined') {
        this._resizeObserver = new ResizeObserver(() => {
          if (this.state.zoomMode === 'fit') {
            this.recalcZoom(true);
          }
        });
        this._resizeObserver.observe(scroller);
      }

      this.setZoomMode('fit');
    },

    setZoomMode(mode) {
      this.state.zoomMode = mode;
      this._syncFitOverflowClass();
      if (mode === '100') {
        this.state.zoom = 1;
      } else if (mode === 'fit') {
        this.state.zoom = this._computeFitZoom();
      }
      this._syncZoomUI();
      if (typeof this.state.onZoomChange === 'function') {
        this.state.onZoomChange(this.state.zoom, this.state.zoomMode);
      }
    },

    stepZoom(dir) {
      const next = Math.round((this.state.zoom + dir * this.state.zoomStep) * 100) / 100;
      this.state.zoomMode = 'custom';
      this.state.zoom = Math.max(this.state.minZoom, Math.min(this.state.maxZoom, next));
      this._syncFitOverflowClass();
      this._syncZoomUI();
      if (typeof this.state.onZoomChange === 'function') {
        this.state.onZoomChange(this.state.zoom, this.state.zoomMode);
      }
    },

    recalcZoom(force = false) {
      this._syncFitOverflowClass();
      if (this.state.zoomMode === 'fit') {
        const next = this._computeFitZoom();
        if (force || Math.abs(next - this.state.zoom) > 0.002) {
          this.state.zoom = next;
          this._syncZoomUI();
          if (typeof this.state.onZoomChange === 'function') {
            this.state.onZoomChange(this.state.zoom, this.state.zoomMode);
          }
        }
      }
    },

    _syncFitOverflowClass() {
      const scroller = document.getElementById('canvasScroll');
      if (!scroller) return;
      const pages = scroller.querySelectorAll('.sheet-page');
      const isSingleFit = this.state.zoomMode === 'fit' && pages.length <= 1;
      scroller.classList.toggle('is-fit-single', isSingleFit);
    },

    _computeFitZoom() {
      const scroller = document.getElementById('canvasScroll');
      if (!scroller || typeof this.state.getContentSize !== 'function') return 1;
      const size = this.state.getContentSize();
      if (!size || !size.width || !size.height) return 1;
      // Generous inner margin guarantees zero 1px rounding overflow in Fit mode
      const availW = Math.max(160, scroller.clientWidth - 42);
      const availH = Math.max(160, scroller.clientHeight - 42);
      const rawRatio = Math.min(availW / size.width, availH / size.height, 1.35);
      // Slight floor bias so rounded px dimensions never trigger a scrollbar
      const safeRatio = Math.floor(rawRatio * 1000) / 1000;
      return Math.max(this.state.minZoom, Math.min(this.state.maxZoom, safeRatio));
    },

    _syncZoomUI() {
      const btnFit = document.getElementById('btnZoomFit');
      const btn100 = document.getElementById('btnZoom100');
      const label = document.getElementById('zoomLabel');
      if (btnFit) btnFit.classList.toggle('active', this.state.zoomMode === 'fit');
      if (btn100) btn100.classList.toggle('active', this.state.zoomMode === '100');
      if (label) label.textContent = Math.round(this.state.zoom * 100) + '%';
    },

    /* ---------- Bidirectional Page Pill <-> Canvas Scroll Sync ---------- */
    _initPageScrollSync() {
      const scroller = document.getElementById('canvasScroll');
      const pillsWrap = document.getElementById('pagePills') || document.querySelector('.page-pills');

      if (pillsWrap) {
        pillsWrap.addEventListener('click', (e) => {
          const pill = e.target.closest('.page-pill');
          if (!pill) return;
          const allPills = Array.from(pillsWrap.querySelectorAll('.page-pill'));
          const idx = pill.hasAttribute('data-page')
            ? Number(pill.getAttribute('data-page'))
            : allPills.indexOf(pill);
          if (idx >= 0) this.scrollToPage(idx);
        });
      }

      if (scroller) {
        scroller.addEventListener('scroll', () => {
          if (Date.now() < this._suppressScrollSyncUntil) return;
          if (this._scrollRaf) return;
          this._scrollRaf = requestAnimationFrame(() => {
            this._scrollRaf = null;
            this.syncActivePageFromScroll();
          });
        }, { passive: true });
      }
    },

    /**
     * Call whenever a tool re-renders pages (adds/removes .sheet-page elements).
     */
    refreshPages() {
      this._syncFitOverflowClass();
      if (this.state.zoomMode === 'fit') {
        this.recalcZoom(true);
      }
      this.syncActivePageFromScroll();
    },

    scrollToPage(index) {
      const scroller = document.getElementById('canvasScroll');
      if (!scroller) return;
      const pages = scroller.querySelectorAll('.sheet-page');
      if (!pages[index]) return;

      this._suppressScrollSyncUntil = Date.now() + 520;
      this.setActivePage(index);
      pages[index].scrollIntoView({ behavior: 'smooth', block: 'start' });
    },

    syncActivePageFromScroll() {
      const scroller = document.getElementById('canvasScroll');
      if (!scroller) return;
      const pages = Array.from(scroller.querySelectorAll('.sheet-page'));
      if (pages.length === 0) return;
      if (pages.length === 1) {
        this.setActivePage(0);
        return;
      }

      const viewRect = scroller.getBoundingClientRect();
      const focalY = viewRect.top + viewRect.height * 0.38;

      let bestIdx = 0;
      let bestDist = Infinity;
      pages.forEach((page, i) => {
        const rect = page.getBoundingClientRect();
        // If focal line sits directly inside this page, pick it immediately
        if (rect.top <= focalY && rect.bottom >= focalY) {
          bestIdx = i;
          bestDist = -1;
          return;
        }
        if (bestDist < 0) return;
        const center = (rect.top + rect.bottom) / 2;
        const dist = Math.abs(center - focalY);
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = i;
        }
      });

      this.setActivePage(bestIdx);
    },

    setActivePage(index) {
      const scroller = document.getElementById('canvasScroll');
      const total = scroller ? scroller.querySelectorAll('.sheet-page').length : 1;
      const clamped = Math.max(0, Math.min(index, Math.max(0, total - 1)));
      const changed = clamped !== this.state.activePage;
      this.state.activePage = clamped;

      const pillsWrap = document.getElementById('pagePills') || document.querySelector('.page-pills');
      if (pillsWrap) {
        const pills = Array.from(pillsWrap.querySelectorAll('.page-pill'));
        pills.forEach((p, i) => {
          const pIdx = p.hasAttribute('data-page') ? Number(p.getAttribute('data-page')) : i;
          p.classList.toggle('active', pIdx === clamped);
        });
      }

      if (changed && typeof this.state.onActivePageChange === 'function') {
        this.state.onActivePageChange(clamped, total);
      }
    },

    /* ---------- Mobile Envelope-Flap Preview Sheet ---------- */
    _initMobilePreviewSheet() {
      const root = document.getElementById('appRoot');
      if (root && !root.querySelector(':scope > .mobile-preview-scrim')) {
        const scrim = document.createElement('div');
        scrim.className = 'mobile-preview-scrim';
        scrim.setAttribute('aria-hidden', 'true');
        scrim.addEventListener('click', () => this.closeMobilePreview());
        root.appendChild(scrim);
      }

      const btnOpen = document.getElementById('btnMobilePreviewOpen');
      const btnClose = document.getElementById('btnMobilePreviewClose');

      if (btnOpen) btnOpen.addEventListener('click', () => this.openMobilePreview());
      if (btnClose) btnClose.addEventListener('click', () => this.closeMobilePreview());

      // Proxy mobile preview footer buttons to desktop toolbar buttons
      const proxyPairs = [
        ['btnMobileDownload', 'btnOpenDownload'],
        ['btnMobileReset', 'btnReset'],
        ['btnMobileSave', 'btnSaveJson'],
        ['btnMobileLoad', 'btnLoadJson'],
      ];
      proxyPairs.forEach(([mobileId, desktopId]) => {
        const mBtn = document.getElementById(mobileId);
        if (!mBtn) return;
        mBtn.addEventListener('click', () => {
          const dBtn = document.getElementById(desktopId);
          if (dBtn) dBtn.click();
          else if (mobileId === 'btnMobileDownload') this.openModal('downloadModal');
        });
      });
    },

    openMobilePreview() {
      const root = document.getElementById('appRoot');
      if (!root) return;
      this.state.mobilePreviewOpen = true;
      root.setAttribute('data-mobile-preview', 'open');
      if (typeof this.state.onPreviewOpen === 'function') {
        this.state.onPreviewOpen();
      }
      requestAnimationFrame(() => {
        if (this.state.zoomMode === 'fit') this.recalcZoom(true);
      });
    },

    closeMobilePreview() {
      const root = document.getElementById('appRoot');
      if (!root) return;
      this.state.mobilePreviewOpen = false;
      root.removeAttribute('data-mobile-preview');
    },

    /* ---------- Modals & Confirm Dialog ---------- */
    _initModals() {
      document.querySelectorAll('[data-close]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.closeModal(btn.getAttribute('data-close'));
        });
      });

      document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
        backdrop.addEventListener('click', (e) => {
          if (e.target === backdrop) {
            if (backdrop.id === 'confirmModal') {
              this._resolveConfirm(false);
            } else {
              backdrop.classList.remove('open');
            }
          }
        });
      });

      const cOk = document.getElementById('btnConfirmOk');
      const cCancel = document.getElementById('btnConfirmCancel');
      const cClose = document.getElementById('btnConfirmClose');
      if (cOk) cOk.addEventListener('click', () => this._resolveConfirm(true));
      if (cCancel) cCancel.addEventListener('click', () => this._resolveConfirm(false));
      if (cClose) cClose.addEventListener('click', () => this._resolveConfirm(false));

      document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        const openModal = document.querySelector('.modal-backdrop.open');
        if (openModal) {
          if (openModal.id === 'confirmModal') this._resolveConfirm(false);
          else openModal.classList.remove('open');
        } else if (this.state.mobilePreviewOpen) {
          this.closeMobilePreview();
        }
      });
    },

    openModal(id) {
      const el = document.getElementById(id);
      if (el) el.classList.add('open');
    },

    closeModal(id) {
      const el = document.getElementById(id);
      if (el) el.classList.remove('open');
    },

    confirm({ title = 'Notice', message = '', note = '', okLabel = 'Confirm', cancelLabel = 'Cancel' } = {}) {
      const modal = document.getElementById('confirmModal');
      if (!modal) return Promise.resolve(global.confirm(message));

      const tEl = document.getElementById('confirmTitle');
      const mEl = document.getElementById('confirmMessage');
      const nEl = document.getElementById('confirmNote');
      const okEl = document.getElementById('btnConfirmOk');
      const cancelEl = document.getElementById('btnConfirmCancel');

      if (tEl) tEl.textContent = title;
      if (mEl) mEl.textContent = message;
      if (nEl) {
        nEl.textContent = note;
        nEl.style.display = note ? 'block' : 'none';
      }
      if (okEl) okEl.textContent = okLabel;
      if (cancelEl) cancelEl.textContent = cancelLabel;

      modal.classList.add('open');
      return new Promise((resolve) => {
        this._confirmResolver = resolve;
      });
    },

    _resolveConfirm(result) {
      const modal = document.getElementById('confirmModal');
      if (modal) modal.classList.remove('open');
      if (this._confirmResolver) {
        const fn = this._confirmResolver;
        this._confirmResolver = null;
        fn(result);
      }
    },

    /* ---------- Toast ---------- */
    toast(msg, isWarn = false, durationMs = 2400) {
      const el = document.getElementById('toast');
      if (!el) return;
      el.textContent = msg;
      el.classList.toggle('warn', Boolean(isWarn));
      el.classList.add('show');
      clearTimeout(this._toastTimer);
      this._toastTimer = setTimeout(() => el.classList.remove('show'), durationMs);
    },

    /* ---------- Unified Hybrid Picker (PC Dropdown / Mobile Bottom Sheet) ---------- */
    createPicker({ triggerId, title = 'Select Option', items = [], selectedValue = '', onSelect = null } = {}) {
      const trigger = document.getElementById(triggerId);
      if (!trigger) return null;
      const wrapper = trigger.closest('.micro-picker') || trigger.parentElement;

      // Singleton portal backdrop + sheet per picker
      let backdrop = document.getElementById(`${triggerId}__backdrop`);
      let sheet = document.getElementById(`${triggerId}__sheet`);
      if (!backdrop) {
        backdrop = document.createElement('div');
        backdrop.id = `${triggerId}__backdrop`;
        backdrop.className = 'micro-picker-backdrop';
        document.body.appendChild(backdrop);
      }
      if (!sheet) {
        sheet = document.createElement('div');
        sheet.id = `${triggerId}__sheet`;
        sheet.className = 'micro-picker-sheet';
        sheet.setAttribute('role', 'listbox');
        sheet.innerHTML =
          '<div class="micro-picker-handle" aria-hidden="true"></div>' +
          '<div class="micro-picker-sheet-head">' +
            '<span class="micro-picker-sheet-title"></span>' +
            '<button type="button" class="modal-close" aria-label="Close">×</button>' +
          '</div>' +
          '<div class="micro-picker-list"></div>';
        document.body.appendChild(sheet);
      }

      const titleEl = sheet.querySelector('.micro-picker-sheet-title');
      const closeBtn = sheet.querySelector('.modal-close');
      const listEl = sheet.querySelector('.micro-picker-list');

      const api = {
        _items: items,
        _value: selectedValue,
        _title: title,
        _open: false,

        setOptions(nextItems, nextTitle) {
          this._items = nextItems || [];
          if (nextTitle !== undefined) this._title = nextTitle;
          this.render();
        },
        setValue(val) {
          this._value = val;
          this.render();
        },
        render() {
          if (titleEl) titleEl.textContent = this._title;
          const activeItem = this._items.find((it) => String(it.value) === String(this._value));
          const valSpan = trigger.querySelector('.micro-picker-val');
          const subSpan = trigger.querySelector('.micro-picker-sub');
          if (valSpan) valSpan.textContent = activeItem ? activeItem.label : (this._title || 'Custom');
          if (subSpan) subSpan.textContent = activeItem && activeItem.dim ? activeItem.dim : '';

          if (!listEl) return;
          listEl.innerHTML = '';
          this._items.forEach((it) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            const isAct = String(it.value) === String(this._value);
            btn.className = 'micro-picker-opt' + (isAct ? ' active' : '');
            btn.setAttribute('role', 'option');
            btn.setAttribute('aria-selected', isAct ? 'true' : 'false');
            btn.innerHTML =
              `<span class="micro-picker-opt-left">` +
                `<span class="micro-picker-opt-title"></span>` +
                (it.meta ? `<span class="micro-picker-opt-meta"></span>` : '') +
              `</span>` +
              `<span class="micro-picker-opt-right">` +
                (it.dim ? `<span class="micro-picker-opt-dim"></span>` : '') +
                `<span class="micro-picker-opt-check" aria-hidden="true">✓</span>` +
              `</span>`;
            btn.querySelector('.micro-picker-opt-title').textContent = it.label || '';
            const metaEl = btn.querySelector('.micro-picker-opt-meta');
            if (metaEl) metaEl.textContent = it.meta || '';
            const dimEl = btn.querySelector('.micro-picker-opt-dim');
            if (dimEl) dimEl.textContent = it.dim || '';

            btn.addEventListener('click', () => {
              this._value = it.value;
              this.close();
              this.render();
              if (typeof onSelect === 'function') onSelect(it.value, it);
            });
            listEl.appendChild(btn);
          });
        },
        positionDesktop() {
          if (global.matchMedia('(max-width: 960px)').matches) return;
          const rect = trigger.getBoundingClientRect();
          const spaceBelow = global.innerHeight - rect.bottom - 14;
          const menuH = Math.min(340, Math.max(180, spaceBelow));
          sheet.style.left = `${Math.round(rect.left)}px`;
          sheet.style.width = `${Math.round(rect.width)}px`;
          sheet.style.maxHeight = `${Math.round(menuH)}px`;
          if (spaceBelow < 180 && rect.top > spaceBelow) {
            sheet.style.top = 'auto';
            sheet.style.bottom = `${Math.round(global.innerHeight - rect.top + 6)}px`;
          } else {
            sheet.style.bottom = 'auto';
            sheet.style.top = `${Math.round(rect.bottom + 5)}px`;
          }
        },
        open() {
          this._open = true;
          this.render();
          if (wrapper) wrapper.classList.add('open');
          trigger.setAttribute('aria-expanded', 'true');
          backdrop.classList.add('open');
          sheet.classList.add('open');
          this.positionDesktop();
        },
        close() {
          this._open = false;
          if (wrapper) wrapper.classList.remove('open');
          trigger.setAttribute('aria-expanded', 'false');
          backdrop.classList.remove('open');
          sheet.classList.remove('open');
        },
        toggle() {
          if (this._open) this.close();
          else this.open();
        }
      };

      trigger.addEventListener('click', () => api.toggle());
      backdrop.addEventListener('click', () => api.close());
      if (closeBtn) closeBtn.addEventListener('click', () => api.close());
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && api._open) api.close();
      });
      global.addEventListener('resize', () => {
        if (api._open) api.positionDesktop();
      });

      api.render();
      return api;
    },

    /* ---------- Dismissible PC-Recommended Banner (Mobile Only) ---------- */
    _initPcBanner(storageKey) {
      const banner = document.getElementById('pcBanner');
      if (!banner) return;

      let dismissed = false;
      try {
        dismissed = localStorage.getItem(storageKey) === '1';
      } catch (_) {}

      const syncVisibility = () => {
        const isMobile = global.matchMedia('(max-width: 960px)').matches;
        banner.classList.toggle('visible', isMobile && !dismissed);
      };

      syncVisibility();
      global.addEventListener('resize', syncVisibility);

      const closeBtn = banner.querySelector('.pc-banner-close');
      if (closeBtn) {
        closeBtn.addEventListener('click', () => {
          dismissed = true;
          banner.classList.remove('visible');
          try {
            localStorage.setItem(storageKey, '1');
          } catch (_) {}
        });
      }
    },
  };

  global.MicroShell = MicroShell;
})(window);
