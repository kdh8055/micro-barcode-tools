/* ==========================================================================
   Micro Studio — 2호기 Barcode & Product Label Generator (v2.6)
   Pure Deterministic Vector Barcode Encoder & Layout Engine
   - 7 Industry Symbologies: CODE128, EAN-13, UPC-A, EAN-8, CODE39, ITF-14, Codabar
   - Zero external runtime barcode dependency (100% deterministic mm vector rects)
   - Balanced optical centering, guaranteed quiet zones & breathing margins
   - Works identically in Browser, Node.js Master Pack Builder, PDF, JPG, and SVG
   ========================================================================== */
(function (root) {
  'use strict';

  const BC = (root.BC = root.BC || {});

  /* ---------- Utilities ---------- */
  function fmt(n) {
    const v = Math.round(Number(n) * 1000) / 1000;
    return Object.is(v, -0) ? '0' : String(v);
  }

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function escapeXml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function hexToRgb(hex) {
    const clean = String(hex || '#111827').replace('#', '');
    const full = clean.length === 3
      ? clean.split('').map(c => c + c).join('')
      : clean.padEnd(6, '0');
    return [
      parseInt(full.slice(0, 2), 16) || 0,
      parseInt(full.slice(2, 4), 16) || 0,
      parseInt(full.slice(4, 6), 16) || 0
    ];
  }

  // Approximate visual width factor of a string in em units (supports Latin + CJK + bold weight)
  function estimateTextWidthEm(str, isMono, isBold) {
    let sum = 0;
    const s = String(str || '');
    for (let i = 0; i < s.length; i++) {
      const cp = s.charCodeAt(i);
      if (cp >= 0x1100 && (
        (cp >= 0x1100 && cp <= 0x11FF) ||
        (cp >= 0x3000 && cp <= 0x9FFF) ||
        (cp >= 0xAC00 && cp <= 0xD7AF) ||
        (cp >= 0xF900 && cp <= 0xFAFF) ||
        (cp >= 0xFF00 && cp <= 0xFFEF)
      )) {
        sum += 1.05;
      } else if (isMono) {
        sum += 0.65;
      } else if (s[i] === ' ') {
        sum += 0.30;
      } else if ('ijlI1.,:;|!'.includes(s[i])) {
        sum += 0.34;
      } else if ('mwMW@#%&'.includes(s[i])) {
        sum += 0.90;
      } else if (cp >= 65 && cp <= 90) {
        sum += 0.74;
      } else if (cp >= 48 && cp <= 57) {
        sum += 0.66;
      } else {
        sum += 0.60;
      }
    }
    return sum * (isBold ? 1.12 : 1.03);
  }

  function hasCjk(str) {
    return /[\uAC00-\uD7AF\u3130-\u318F\u3040-\u30FF\u4E00-\u9FFF]/.test(String(str || ''));
  }

  function fitFontSize(text, targetSizeMm, minSizeMm, maxWidthMm, isMono, isBold) {
    if (!text) return targetSizeMm;
    const widthEm = Math.max(0.5, estimateTextWidthEm(text, isMono, isBold));
    const needed = widthEm * targetSizeMm;
    if (needed <= maxWidthMm) return targetSizeMm;
    return Math.max(minSizeMm, (maxWidthMm / widthEm) * 0.96);
  }

  function truncateToFit(text, sizeMm, maxWidthMm, isMono, isBold) {
    const s = String(text || '');
    if (!s) return '';
    if (estimateTextWidthEm(s, isMono, isBold) * sizeMm <= maxWidthMm) return s;
    let out = s;
    while (out.length > 2 && estimateTextWidthEm(out + '…', isMono, isBold) * sizeMm > maxWidthMm) {
      out = out.slice(0, -1);
    }
    return out.trimEnd() + '…';
  }

  /* ========================================================================
     1. DETERMINISTIC BARCODE SYMBOLOGY ENCODERS (100% ISO/GS1 Compliant)
     Returns: { ok, format, displayText, bits, guardMask, checkDigitAdded, error }
     - bits: string of '1' (black bar) and '0' (white space)
     - guardMask: optional string of 'G' (long guard bar) / 'N' (normal)
     ======================================================================== */

  /* --- 1A. CODE 128 (ISO/IEC 15417 — Patterns 0..106) --- */
  const CODE128_PATTERNS = [
    '11011001100','11001101100','11001100110','10010011000','10010001100',
    '10001001100','10011001000','10011000100','10001100100','11001001000',
    '11001000100','11000100100','10110011100','10011011100','10011001110',
    '10111001100','10011101100','10011100110','11001110010','11001011100',
    '11001001110','11011100100','11001110100','11101101110','11101001100',
    '11100101100','11100100110','11101100100','11100110100','11100110010',
    '11011011000','11011000110','11000110110','10100011000','10001011000',
    '10001000110','10110001000','10001101000','10001100010','11010001000',
    '11000101000','11000100010','10110111000','10110001110','10001101110',
    '10111011000','10111000110','10001110110','11101110110','11010001110',
    '11000101110','11011101000','11011100010','11011101110','11101011000',
    '11101000110','11100010110','11101101000','11101100010','11100011010',
    '11101111010','11001000010','11110001010','10100110000','10100001100',
    '10010110000','10010000110','10000101100','10000100110','10110010000',
    '10110000100','10011010000','10011000010','10000110100','10000110010',
    '11000010010','11001010000','11110111010','11000010100','10001111010',
    '10100111100','10010111100','10010011110','10111100100','10011110100',
    '10011110010','11110100100','11110010100','11110010010','11011011110',
    '11011110110','11110110110','10101111000','10100011110','10001011110',
    '10111101000','10111100010','11110101000','11110100010','10111011110',
    '10111101110','11101011110','11110101110','11010000100','11010010000',
    '11010011100','1100011101011'
  ];

  function encodeCode128(raw) {
    const text = String(raw || '').trim();
    if (!text) return { ok: false, errKey: 'errEmpty', error: 'Enter a barcode value.' };
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      if (c < 32 || c > 126) {
        return { ok: false, errKey: 'errCode128Ascii', error: 'CODE 128 supports standard ASCII characters (A–Z, 0–9, symbols).' };
      }
    }

    // Optimal Code B / Code C switching (uses Code C for 4+ consecutive digits)
    const codes = [];
    let mode = 'B';
    const countDigitsFrom = (idx) => {
      let n = 0;
      while (idx + n < text.length && text[idx + n] >= '0' && text[idx + n] <= '9') n++;
      return n;
    };

    let i = 0;
    const initDigits = countDigitsFrom(0);
    if (initDigits >= 4 && (initDigits === text.length ? initDigits % 2 === 0 : true)) {
      codes.push(105); // Start C
      mode = 'C';
    } else {
      codes.push(104); // Start B
      mode = 'B';
    }

    while (i < text.length) {
      if (mode === 'C') {
        const dCount = countDigitsFrom(i);
        if (dCount >= 2) {
          codes.push(parseInt(text.slice(i, i + 2), 10));
          i += 2;
        } else {
          codes.push(100); // Switch to Code B
          mode = 'B';
        }
      } else {
        const dCount = countDigitsFrom(i);
        if (dCount >= 4 && (i + dCount === text.length ? dCount % 2 === 0 : dCount >= 4)) {
          if (dCount % 2 === 1 && i + dCount === text.length) {
            codes.push(text.charCodeAt(i) - 32);
            i++;
          } else {
            codes.push(99); // Switch to Code C
            mode = 'C';
          }
        } else {
          codes.push(text.charCodeAt(i) - 32);
          i++;
        }
      }
    }

    let sum = codes[0];
    for (let k = 1; k < codes.length; k++) {
      sum += codes[k] * k;
    }
    codes.push(sum % 103);
    codes.push(106); // Stop

    const bits = codes.map(c => CODE128_PATTERNS[c]).join('');
    return { ok: true, format: 'CODE128', displayText: text, bits, guardMask: null, checkDigitAdded: null };
  }

  /* --- 1B. EAN / UPC Shared GS1 Tables --- */
  const EAN_L = [
    '0001101','0011001','0010011','0111101','0100011',
    '0110001','0101111','0111011','0110111','0001011'
  ];
  const EAN_G = [
    '0100111','0110011','0011011','0100001','0011101',
    '0111001','0000101','0010001','0001001','0010111'
  ];
  const EAN_R = [
    '1110010','1100110','1101100','1000010','1011100',
    '1001110','1010000','1000100','1001000','1110100'
  ];
  const EAN13_PARITY = [
    'LLLLLL','LLGLGG','LLGGLG','LLGGGL','LGLLGG',
    'LGGLLG','LGGGLL','LGLGLG','LGLGGL','LGGLGL'
  ];

  function gs1CheckDigit(digits) {
    // Standard GS1 Mod-10 from right to left (weight 3 on rightmost data digit)
    let sum = 0;
    for (let i = digits.length - 1, pos = 0; i >= 0; i--, pos++) {
      const d = digits.charCodeAt(i) - 48;
      sum += d * (pos % 2 === 0 ? 3 : 1);
    }
    return String((10 - (sum % 10)) % 10);
  }

  function encodeEan13(raw) {
    const clean = String(raw || '').replace(/[\s-]/g, '');
    if (!/^\d{12,13}$/.test(clean)) {
      return { ok: false, errKey: 'errEan13Digits', error: 'EAN-13 requires 12 digits (auto check digit) or 13 digits.' };
    }
    const base = clean.slice(0, 12);
    const expected = gs1CheckDigit(base);
    let checkDigitAdded = null;
    if (clean.length === 13 && clean[12] !== expected) {
      return { ok: false, errKey: 'errCheckDigit', errParams: { fmt: 'EAN-13', expected, got: clean[12] }, error: `Invalid EAN-13 check digit (expected ${expected}, got ${clean[12]}).` };
    }
    if (clean.length === 12) checkDigitAdded = expected;
    const full = base + expected;

    const first = Number(full[0]);
    const parity = EAN13_PARITY[first];
    let bits = '101';
    let guard = 'GGG';
    for (let i = 1; i <= 6; i++) {
      const d = Number(full[i]);
      bits += parity[i - 1] === 'L' ? EAN_L[d] : EAN_G[d];
      guard += 'NNNNNNN';
    }
    bits += '01010';
    guard += 'GGGGG';
    for (let i = 7; i <= 12; i++) {
      bits += EAN_R[Number(full[i])];
      guard += 'NNNNNNN';
    }
    bits += '101';
    guard += 'GGG';

    return {
      ok: true,
      format: 'EAN13',
      displayText: full,
      gs1Groups: { lead: full[0], left: full.slice(1, 7), right: full.slice(7, 13), trail: '' },
      bits,
      guardMask: guard,
      checkDigitAdded
    };
  }

  function encodeUpcA(raw) {
    const clean = String(raw || '').replace(/[\s-]/g, '');
    if (!/^\d{11,12}$/.test(clean)) {
      return { ok: false, errKey: 'errUpcaDigits', error: 'UPC-A requires 11 digits (auto check digit) or 12 digits.' };
    }
    const base = clean.slice(0, 11);
    const expected = gs1CheckDigit(base);
    let checkDigitAdded = null;
    if (clean.length === 12 && clean[11] !== expected) {
      return { ok: false, errKey: 'errCheckDigit', errParams: { fmt: 'UPC-A', expected, got: clean[11] }, error: `Invalid UPC-A check digit (expected ${expected}, got ${clean[11]}).` };
    }
    if (clean.length === 11) checkDigitAdded = expected;
    const full = base + expected;

    let bits = '101';
    let guard = 'GGG';
    for (let i = 0; i < 6; i++) {
      bits += EAN_L[Number(full[i])];
      guard += (i === 0) ? 'GGGGGGG' : 'NNNNNNN';
    }
    bits += '01010';
    guard += 'GGGGG';
    for (let i = 6; i < 12; i++) {
      bits += EAN_R[Number(full[i])];
      guard += (i === 11) ? 'GGGGGGG' : 'NNNNNNN';
    }
    bits += '101';
    guard += 'GGG';

    return {
      ok: true,
      format: 'UPCA',
      displayText: full,
      gs1Groups: { lead: full[0], left: full.slice(1, 6), right: full.slice(6, 11), trail: full[11] },
      bits,
      guardMask: guard,
      checkDigitAdded
    };
  }

  function encodeEan8(raw) {
    const clean = String(raw || '').replace(/[\s-]/g, '');
    if (!/^\d{7,8}$/.test(clean)) {
      return { ok: false, errKey: 'errEan8Digits', error: 'EAN-8 requires 7 digits (auto check digit) or 8 digits.' };
    }
    const base = clean.slice(0, 7);
    const expected = gs1CheckDigit(base);
    let checkDigitAdded = null;
    if (clean.length === 8 && clean[7] !== expected) {
      return { ok: false, errKey: 'errCheckDigit', errParams: { fmt: 'EAN-8', expected, got: clean[7] }, error: `Invalid EAN-8 check digit (expected ${expected}, got ${clean[7]}).` };
    }
    if (clean.length === 7) checkDigitAdded = expected;
    const full = base + expected;

    let bits = '101';
    let guard = 'GGG';
    for (let i = 0; i < 4; i++) {
      bits += EAN_L[Number(full[i])];
      guard += 'NNNNNNN';
    }
    bits += '01010';
    guard += 'GGGGG';
    for (let i = 4; i < 8; i++) {
      bits += EAN_R[Number(full[i])];
      guard += 'NNNNNNN';
    }
    bits += '101';
    guard += 'GGG';

    return {
      ok: true,
      format: 'EAN8',
      displayText: full,
      gs1Groups: { lead: '', left: full.slice(0, 4), right: full.slice(4, 8), trail: '' },
      bits,
      guardMask: guard,
      checkDigitAdded
    };
  }

  /* --- 1C. CODE 39 (ISO/IEC 16388) --- */
  const CODE39_MAP = {
    '0': 'nnnwwnwnn', '1': 'wnnwnnnnw', '2': 'nnwwnnnnw', '3': 'wnwwnnnnn',
    '4': 'nnnwwnnnw', '5': 'wnnwwnnnn', '6': 'nnwwwnnnn', '7': 'nnnwnnwnw',
    '8': 'wnnwnnwnn', '9': 'nnwwnnwnn', 'A': 'wnnnnwnnw', 'B': 'nnwnnwnnw',
    'C': 'wnwnnwnnn', 'D': 'nnnnwwnnw', 'E': 'wnnnwwnnn', 'F': 'nnwnwwnnn',
    'G': 'nnnnnwwnw', 'H': 'wnnnnwwnn', 'I': 'nnwnnwwnn', 'J': 'nnnnwwwnn',
    'K': 'wnnnnnnww', 'L': 'nnwnnnnww', 'M': 'wnwnnnnwn', 'N': 'nnnnwnnww',
    'O': 'wnnnwnnwn', 'P': 'nnwnwnnwn', 'Q': 'nnnnnnwww', 'R': 'wnnnnnwwn',
    'S': 'nnwnnnwwn', 'T': 'nnnnwnwwn', 'U': 'wwnnnnnnw', 'V': 'nwwnnnnnw',
    'W': 'wwwnnnnnn', 'X': 'nwnnwnnnw', 'Y': 'wwnnwnnnn', 'Z': 'nwwnwnnnn',
    '-': 'nwnnnnwnw', '.': 'wwnnnnwnn', ' ': 'nwwnnnwnn', '$': 'nwnwnwnnn',
    '/': 'nwnwnnnwn', '+': 'nwnnnwnwn', '%': 'nnnwnwnwn', '*': 'nwnnwnwnn'
  };

  function encodeCode39(raw) {
    let text = String(raw || '').trim().toUpperCase().replace(/^\*|\*$/g, '');
    if (!text) return { ok: false, errKey: 'errCode39Empty', error: 'Enter a CODE 39 value (A–Z, 0–9, - . $ / + %).' };
    for (let i = 0; i < text.length; i++) {
      if (!CODE39_MAP[text[i]] || text[i] === '*') {
        return { ok: false, errKey: 'errCode39Char', errParams: { ch: text[i] }, error: `CODE 39 does not support "${text[i]}". Use A–Z, 0–9, - . $ / + %.` };
      }
    }
    const wrapped = '*' + text + '*';
    let bits = '';
    for (let i = 0; i < wrapped.length; i++) {
      const pat = CODE39_MAP[wrapped[i]];
      for (let j = 0; j < 9; j++) {
        const isBar = j % 2 === 0;
        const w = pat[j] === 'w' ? 3 : 1;
        bits += (isBar ? '1' : '0').repeat(w);
      }
      if (i < wrapped.length - 1) bits += '0'; // inter-character narrow space
    }
    return { ok: true, format: 'CODE39', displayText: `*${text}*`, bits, guardMask: null, checkDigitAdded: null };
  }

  /* --- 1D. ITF-14 (Interleaved 2 of 5 for GS1 Cartons) --- */
  const ITF_PATTERNS = [
    'nnwwn','wnnnw','nwnnw','wwnnn','nnwnw',
    'wnwnn','nwwnn','nnnww','wnnwn','nwnwn'
  ];

  function encodeItf14(raw) {
    const clean = String(raw || '').replace(/[\s-]/g, '');
    if (!/^\d{13,14}$/.test(clean)) {
      return { ok: false, errKey: 'errItf14Digits', error: 'ITF-14 requires 13 digits (auto check digit) or 14 digits.' };
    }
    const base = clean.slice(0, 13);
    const expected = gs1CheckDigit(base);
    let checkDigitAdded = null;
    if (clean.length === 14 && clean[13] !== expected) {
      return { ok: false, errKey: 'errCheckDigit', errParams: { fmt: 'ITF-14', expected, got: clean[13] }, error: `Invalid ITF-14 check digit (expected ${expected}, got ${clean[13]}).` };
    }
    if (clean.length === 13) checkDigitAdded = expected;
    const full = base + expected;

    let bits = '1010'; // Start
    for (let i = 0; i < full.length; i += 2) {
      const pBar = ITF_PATTERNS[Number(full[i])];
      const pSpc = ITF_PATTERNS[Number(full[i + 1])];
      for (let k = 0; k < 5; k++) {
        bits += '1'.repeat(pBar[k] === 'w' ? 3 : 1);
        bits += '0'.repeat(pSpc[k] === 'w' ? 3 : 1);
      }
    }
    bits += '11101'; // Stop

    const formatted = `${full[0]} ${full.slice(1, 3)} ${full.slice(3, 8)} ${full.slice(8, 13)} ${full[13]}`;
    return { ok: true, format: 'ITF14', displayText: formatted, bits, guardMask: null, checkDigitAdded, bearerFrame: true };
  }

  /* --- 1E. Codabar (Library / Lab / Logistics) --- */
  const CODABAR_MAP = {
    '0': 'nnnnnww', '1': 'nnnnwwn', '2': 'nnnwnnw', '3': 'wwnnnnn',
    '4': 'nnwnnwn', '5': 'wnnnnwn', '6': 'nwnnnnw', '7': 'nwnnwnn',
    '8': 'nwwnnnn', '9': 'wnnwnnn', '-': 'nnnwwnn', '$': 'nnwwnnn',
    ':': 'wnnnwnw', '/': 'wnwnnnw', '.': 'wnwnwnn', '+': 'nnwnwnw',
    'A': 'nnwwnwn', 'B': 'nwnwnnw', 'C': 'nnnwnww', 'D': 'nnnwwwn'
  };

  function encodeCodabar(raw) {
    let text = String(raw || '').trim().toUpperCase();
    if (!text) return { ok: false, errKey: 'errCodabarEmpty', error: 'Enter a Codabar value (0–9, - $ : / . +).' };
    if (!/^[ABCD]/.test(text)) text = 'A' + text;
    if (!/[ABCD]$/.test(text)) text = text + 'A';
    if (text.length < 3) return { ok: false, errKey: 'errCodabarShort', error: 'Codabar needs at least 1 digit.' };
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (!CODABAR_MAP[ch]) return { ok: false, errKey: 'errCodabarChar', errParams: { ch }, error: `Codabar does not support "${ch}".` };
      if (i > 0 && i < text.length - 1 && 'ABCD'.includes(ch)) {
        return { ok: false, errKey: 'errCodabarInner', error: 'A–D are start/stop characters only in Codabar.' };
      }
    }
    let bits = '';
    for (let i = 0; i < text.length; i++) {
      const pat = CODABAR_MAP[text[i]];
      for (let j = 0; j < 7; j++) {
        const isBar = j % 2 === 0;
        const w = pat[j] === 'w' ? 3 : 1;
        bits += (isBar ? '1' : '0').repeat(w);
      }
      if (i < text.length - 1) bits += '0';
    }
    return { ok: true, format: 'CODABAR', displayText: text, bits, guardMask: null, checkDigitAdded: null };
  }

  function encodeBarcode(format, value) {
    switch (String(format || 'CODE128').toUpperCase()) {
      case 'EAN13':   return encodeEan13(value);
      case 'UPCA':
      case 'UPC':     return encodeUpcA(value);
      case 'EAN8':    return encodeEan8(value);
      case 'CODE39':  return encodeCode39(value);
      case 'ITF14':   return encodeItf14(value);
      case 'CODABAR': return encodeCodabar(value);
      case 'CODE128':
      default:        return encodeCode128(value);
    }
  }

  /* ========================================================================
     2. BATCH / SEQUENCE ITEM EXPANSION
     ======================================================================== */
  function incrementBarcodeValue(format, prefix, num, pad) {
    const numStr = String(num).padStart(pad, '0');
    const combined = `${prefix}${numStr}`;
    if (format === 'EAN13') {
      const digits = combined.replace(/\D/g, '').padStart(12, '0').slice(-12);
      return digits + gs1CheckDigit(digits);
    }
    if (format === 'UPCA') {
      const digits = combined.replace(/\D/g, '').padStart(11, '0').slice(-11);
      return digits + gs1CheckDigit(digits);
    }
    if (format === 'EAN8') {
      const digits = combined.replace(/\D/g, '').padStart(7, '0').slice(-7);
      return digits + gs1CheckDigit(digits);
    }
    if (format === 'ITF14') {
      const digits = combined.replace(/\D/g, '').padStart(13, '0').slice(-13);
      return digits + gs1CheckDigit(digits);
    }
    return combined;
  }

  function buildItemList(state, sheetSlotCount) {
    const maxItems = (BC.CONSTANTS && BC.CONSTANTS.MAX_BATCH_ITEMS) || 120;
    const mode = state.batchMode || 'repeat';

    if (mode === 'sequence') {
      const count = clamp(Math.round(Number(state.seqCount) || 1), 1, maxItems);
      const start = Math.max(0, Math.round(Number(state.seqStart) || 1));
      const pad = clamp(Math.round(Number(state.seqPad) || 3), 1, 13);
      const prefix = String(state.seqPrefix !== undefined ? state.seqPrefix : 'SKU-');
      const items = [];
      for (let i = 0; i < count; i++) {
        items.push({
          code: incrementBarcodeValue(state.format, prefix, start + i, pad),
          title: state.title || '',
          subtitle: state.subtitle || '',
          price: state.price || ''
        });
      }
      return items;
    }

    if (mode === 'list') {
      const lines = String(state.batchList || '')
        .split(/\r?\n/)
        .map(l => l.trim())
        .filter(Boolean)
        .slice(0, maxItems);
      if (lines.length === 0) {
        return [{ code: state.code || 'SKU-001', title: state.title || '', subtitle: state.subtitle || '', price: state.price || '' }];
      }
      return lines.map(line => {
        const parts = line.split(',').map(p => p.trim());
        return {
          code: parts[0] || state.code || 'SKU-001',
          title: parts[1] !== undefined ? parts[1] : (state.title || ''),
          price: parts[2] !== undefined ? parts[2] : (state.price || ''),
          subtitle: parts[3] !== undefined ? parts[3] : ''
        };
      });
    }

    // Repeat mode
    const copies = state.outputMode === 'sheet'
      ? (Number(state.sheetCopies) > 0 ? clamp(Math.round(Number(state.sheetCopies)), 1, maxItems) : sheetSlotCount)
      : 1;
    const item = {
      code: state.code || '',
      title: state.title || '',
      subtitle: state.subtitle || '',
      price: state.price || ''
    };
    const items = [];
    for (let i = 0; i < copies; i++) items.push(item);
    return items;
  }

  /* ========================================================================
     3. LABEL PRIMITIVE GENERATOR (Exact Optical Centering & Breathing Room)
     Produces clean mm-space primitives for a single label at offset (ox, oy):
     { rects, lines, texts, scanInfo, encoded }
     ======================================================================== */
  function resolveLocalizedError(enc, translateErr) {
    if (!enc || enc.ok) return '';
    if (typeof translateErr === 'function' && enc.errKey) {
      return translateErr(enc.errKey, enc.errParams || {}, enc.error || '');
    }
    return enc.error || '';
  }

  function buildLabelPrimitives(ox, oy, w, h, item, state, translateErr) {
    const rects = [];
    const lines = [];
    const texts = [];

    const fontFamily = state.fontFamily || 'Inter';
    const fontMeta = (BC.FONT_META && BC.FONT_META[fontFamily]) || {
      css: "'Inter', sans-serif"
    };
    const isMono = fontFamily === 'Roboto Mono';
    const codeFontFamily = 'Roboto Mono';
    const codeFontCss = (BC.FONT_META && BC.FONT_META['Roboto Mono'])
      ? BC.FONT_META['Roboto Mono'].css
      : "'Roboto Mono', monospace";

    const enc = encodeBarcode(state.format, item.code);

    // Corner radius clamped safely
    const cornerR = clamp(Number(state.cornerR) || 0, 0, Math.min(w, h) * 0.25);

    // Outer frame border & optional Red Die-Cut Line (#FF0000)
    if (state.showBorder && !state.showCutLine) {
      const inset = 0.25;
      rects.push({
        group: 'LabelFrames',
        x: ox + inset, y: oy + inset, w: w - inset * 2, h: h - inset * 2, rx: Math.max(0, cornerR - inset),
        fill: 'none',
        stroke: '#cbd5e1',
        strokeWidth: 0.24
      });
    }
    if (state.showCutLine) {
      rects.push({
        group: 'CutLines',
        x: ox, y: oy, w, h, rx: cornerR,
        fill: 'none',
        stroke: '#ff0000',
        strokeWidth: 0.15
      });
    }

    // Generous proportional safe padding so nothing EVER hugs the edge
    const padX = clamp(w * 0.062, 2.0, 5.2);
    const padY = clamp(h * 0.082, 1.5, 4.4);
    const ix = ox + padX;
    const iy = oy + padY;
    const iw = Math.max(8, w - padX * 2);
    const ih = Math.max(6, h - padY * 2);
    const cx = ox + w / 2;

    const layout = state.layout || 'stacked';
    const titleStr = layout === 'minimal' ? '' : String(item.title || '').trim();
    const subStr = layout === 'minimal' ? '' : String(item.subtitle || '').trim();
    const priceStr = layout === 'minimal' ? '' : String(item.price || '').trim();
    const showHuman = Boolean(state.showHumanText);

    // Base proportional typography scale (scales gracefully from 12.7mm mini tags to 100×50mm cartons)
    const compact = h <= 16;
    const scaleRef = Math.min(h, w * 0.62);
    const gapUnit = clamp(ih * 0.055, compact ? 0.65 : 1.15, 2.8);

    // Determine barcode X-dimension (module width) & scanability metrics
    // Quiet Zone is measured from label edge (not stacked on top of padX!) per ISO/GS1 standards
    let moduleW = 0.33;
    let totalBarsW = iw * 0.8;
    let scanStatus = 'ok'; // 'ok' | 'warn' | 'err'
    const qzTarget = clamp(Number(state.quietZoneMm) || 3.0, 1.5, Math.max(1.5, w * 0.18));
    const hasGs1Lead = enc.ok && enc.gs1Groups && enc.gs1Groups.lead;
    const hasGs1Trail = enc.ok && enc.gs1Groups && enc.gs1Groups.trail;
    const effectiveQz = Math.max(qzTarget, hasGs1Lead ? Math.max(3.6, padX + 1.2) : Math.max(2.0, padX));
    const maxBarAreaW = Math.max(8, w - effectiveQz * 2);

    const densityCap = state.barDensity === 'compact' ? 0.28 : (state.barDensity === 'wide' ? 0.48 : 0.36);

    if (enc.ok) {
      const mods = enc.bits.length;
      const fitMod = maxBarAreaW / mods;
      moduleW = Math.min(fitMod, densityCap);
      totalBarsW = moduleW * mods;
      if (moduleW < 0.175) scanStatus = 'warn';
    } else {
      scanStatus = 'err';
    }

    // Helper: add barcode block at exact vertical band [by, by + bh]
    const drawBarcodeBlock = (by, bh, humanH) => {
      if (!enc.ok) {
        // Clean centered localized error placeholder inside barcode band
        const errText = resolveLocalizedError(enc, translateErr);
        rects.push({
          group: 'LabelFrames',
          x: ix + 1, y: by, w: iw - 2, h: Math.max(4, bh), rx: 1,
          fill: '#fef2f2', stroke: '#ef4444', strokeWidth: 0.25
        });
        const errSize = fitFontSize(errText, clamp(scaleRef * 0.095, 1.9, 2.9), 1.6, iw - 4, false, true);
        texts.push({
          group: 'LabelText',
          text: truncateToFit(errText, errSize, iw - 4, false, true),
          x: cx,
          y: by + bh / 2 + errSize * (hasCjk(errText) ? 0.36 : 0.34),
          size: errSize,
          weight: '600',
          align: 'middle',
          color: '#b91c1c',
          fontFamily: 'Inter',
          fontCss: BC.FONT_META['Inter'].css
        });
        return;
      }

      const barStartX = cx - totalBarsW / 2;
      const isGs1 = Boolean(enc.gs1Groups);
      const textGap = clamp(gapUnit * 0.58, 0.8, 1.55);
      const barH = showHuman && !isGs1
        ? Math.max(3.5, bh - humanH - textGap)
        : (showHuman && isGs1 ? Math.max(3.5, bh - humanH * 0.48) : Math.max(3.5, bh));
      const guardExtra = (showHuman && isGs1) ? Math.min(humanH * 0.65, barH * 0.16) : 0;
      const normalBarH = isGs1 ? Math.max(3.0, barH - guardExtra) : barH;

      // Optional ITF-14 bearer frame (top & bottom horizontal bars)
      if (enc.bearerFrame) {
        const bearerThick = clamp(moduleW * 2.4, 0.5, 1.4);
        const bx = barStartX - Math.min(effectiveQz, 3.2);
        const bw = totalBarsW + Math.min(effectiveQz, 3.2) * 2;
        rects.push({ group: 'BarcodeBars', x: bx, y: by, w: bw, h: bearerThick, rx: 0, fill: '#000000', stroke: 'none' });
        rects.push({ group: 'BarcodeBars', x: bx, y: by + normalBarH - bearerThick, w: bw, h: bearerThick, rx: 0, fill: '#000000', stroke: 'none' });
      }

      // Merge contiguous '1' modules into clean single vector <rect> runs (fewer DOM nodes, sharper PDF/SVG!)
      const bits = enc.bits;
      const mask = enc.guardMask;
      let runStart = -1;
      let runIsGuard = false;
      for (let i = 0; i <= bits.length; i++) {
        const isOne = i < bits.length && bits[i] === '1';
        const isG = isOne && mask && mask[i] === 'G';
        if (isOne) {
          if (runStart < 0) {
            runStart = i;
            runIsGuard = isG;
          } else if (isG !== runIsGuard) {
            const rx = barStartX + runStart * moduleW;
            const rw = (i - runStart) * moduleW;
            const rh = runIsGuard ? barH : normalBarH;
            rects.push({ group: 'BarcodeBars', x: rx, y: by, w: rw, h: rh, rx: 0, fill: '#000000', stroke: 'none' });
            runStart = i;
            runIsGuard = isG;
          }
        } else if (runStart >= 0) {
          const rx = barStartX + runStart * moduleW;
          const rw = (i - runStart) * moduleW;
          const rh = runIsGuard ? barH : normalBarH;
          rects.push({ group: 'BarcodeBars', x: rx, y: by, w: rw, h: rh, rx: 0, fill: '#000000', stroke: 'none' });
          runStart = -1;
        }
      }

      // Human-readable code text
      if (showHuman) {
        if (isGs1) {
          const g = enc.gs1Groups;
          const digitSize = clamp(Math.min(humanH * 0.96, moduleW * 8.4), 1.75, 4.2);
          const baseY = by + normalBarH + digitSize * 0.92;
          const totalM = bits.length;
          if (enc.format === 'EAN13') {
            // Lead digit outside left guard, 6 digits centered under modules 3..45, 6 digits under 50..92
            texts.push({
              group: 'BarcodeText', text: g.lead,
              x: barStartX - Math.max(1.2, moduleW * 4.5), y: baseY,
              size: digitSize, weight: '600', align: 'end', color: '#111827',
              fontFamily: codeFontFamily, fontCss: codeFontCss
            });
            texts.push({
              group: 'BarcodeText', text: g.left,
              x: barStartX + 24 * moduleW, y: baseY,
              size: digitSize, weight: '600', align: 'middle', color: '#111827',
              fontFamily: codeFontFamily, fontCss: codeFontCss
            });
            texts.push({
              group: 'BarcodeText', text: g.right,
              x: barStartX + 71 * moduleW, y: baseY,
              size: digitSize, weight: '600', align: 'middle', color: '#111827',
              fontFamily: codeFontFamily, fontCss: codeFontCss
            });
          } else if (enc.format === 'UPCA') {
            const smallD = digitSize * 0.84;
            texts.push({
              group: 'BarcodeText', text: g.lead,
              x: barStartX - Math.max(1.1, moduleW * 4.0), y: baseY,
              size: smallD, weight: '600', align: 'end', color: '#111827',
              fontFamily: codeFontFamily, fontCss: codeFontCss
            });
            texts.push({
              group: 'BarcodeText', text: g.left,
              x: barStartX + 27.5 * moduleW, y: baseY,
              size: digitSize, weight: '600', align: 'middle', color: '#111827',
              fontFamily: codeFontFamily, fontCss: codeFontCss
            });
            texts.push({
              group: 'BarcodeText', text: g.right,
              x: barStartX + 67.5 * moduleW, y: baseY,
              size: digitSize, weight: '600', align: 'middle', color: '#111827',
              fontFamily: codeFontFamily, fontCss: codeFontCss
            });
            texts.push({
              group: 'BarcodeText', text: g.trail,
              x: barStartX + totalM * moduleW + Math.max(1.1, moduleW * 4.0), y: baseY,
              size: smallD, weight: '600', align: 'start', color: '#111827',
              fontFamily: codeFontFamily, fontCss: codeFontCss
            });
          } else if (enc.format === 'EAN8') {
            texts.push({
              group: 'BarcodeText', text: g.left,
              x: barStartX + 17 * moduleW, y: baseY,
              size: digitSize, weight: '600', align: 'middle', color: '#111827',
              fontFamily: codeFontFamily, fontCss: codeFontCss
            });
            texts.push({
              group: 'BarcodeText', text: g.right,
              x: barStartX + 50 * moduleW, y: baseY,
              size: digitSize, weight: '600', align: 'middle', color: '#111827',
              fontFamily: codeFontFamily, fontCss: codeFontCss
            });
          }
        } else {
          const rawSize = clamp(humanH * 0.86, 1.75, 3.6);
          const codeSize = fitFontSize(enc.displayText, rawSize, 1.65, Math.max(totalBarsW, iw * 0.90), true, true);
          const textBandCenter = by + barH + textGap + humanH * 0.46;
          texts.push({
            group: 'BarcodeText',
            text: enc.displayText,
            x: cx,
            y: textBandCenter + codeSize * 0.34,
            size: codeSize,
            weight: '600',
            align: 'middle',
            color: '#111827',
            fontFamily: codeFontFamily,
            fontCss: codeFontCss
          });
        }
      }
    };

    /* ---------- Vertical Band Budget & Exact Centered Placement ---------- */
    const barPct = clamp(Number(state.barHeightPct) || 48, 28, 72) / 100;
    const humanH = showHuman ? clamp(scaleRef * 0.105, 1.9, 3.8) : 0;

    if (layout === 'minimal') {
      // Pure centered barcode + optional human-readable text
      const targetBandH = clamp(ih * clamp(barPct + 0.22, 0.55, 0.90), 6, ih);
      const startY = iy + (ih - targetBandH) / 2;
      drawBarcodeBlock(startY, targetBandH, humanH);
    } else if (layout === 'retail') {
      // Top Header Row (Title left, Price right with guaranteed breathing gutter) + Hairline + Barcode + Optional Subtitle
      const hasTop = Boolean(titleStr || priceStr);
      const hasBot = Boolean(subStr);
      const topH = hasTop ? clamp(scaleRef * 0.155, 2.4, 5.2) : 0;
      const botH = hasBot ? clamp(scaleRef * 0.105, 1.8, 3.4) : 0;
      const dividerSpace = hasTop ? clamp(gapUnit * 1.25, 1.4, 2.8) : 0;
      const botGap = hasBot ? clamp(gapUnit * 1.1, 1.15, 2.5) : 0;
      const availForBarcode = Math.max(5.5, ih - topH - dividerSpace - botH - botGap);
      const bcBandH = clamp(ih * barPct + humanH, Math.min(availForBarcode, 6.5), availForBarcode);
      const totalUsedH = topH + dividerSpace + bcBandH + botGap + botH;
      let yCur = iy + Math.max(0, (ih - totalUsedH) / 2);

      if (hasTop) {
        const headerCy = yCur + topH / 2;
        if (titleStr && priceStr) {
          const colGutter = clamp(iw * 0.085, 3.2, 7.0);
          const baseHeaderSize = clamp(topH * 0.78, 1.95, 4.1);
          const priceSize = fitFontSize(priceStr, baseHeaderSize, 1.75, iw * 0.30, isMono, true);
          const priceEstW = estimateTextWidthEm(priceStr, isMono, true) * priceSize;
          const titleMaxW = Math.max(6, iw - priceEstW - colGutter);
          const titleSize = fitFontSize(titleStr, baseHeaderSize, 1.75, titleMaxW, isMono, true);
          // Harmonize price size so price is never dramatically oversized relative to title
          const finalPriceSize = Math.min(priceSize, titleSize * 1.18);
          texts.push({
            group: 'LabelText',
            text: truncateToFit(titleStr, titleSize, titleMaxW, isMono, true),
            x: ix,
            y: headerCy + titleSize * (hasCjk(titleStr) ? 0.36 : 0.34),
            size: titleSize,
            weight: '700',
            align: 'start',
            color: '#111827',
            fontFamily,
            fontCss: fontMeta.css
          });
          texts.push({
            group: 'LabelText',
            text: priceStr,
            x: ix + iw,
            y: headerCy + finalPriceSize * (hasCjk(priceStr) ? 0.36 : 0.34),
            size: finalPriceSize,
            weight: '700',
            align: 'end',
            color: '#111827',
            fontFamily,
            fontCss: fontMeta.css
          });
        } else {
          const onlyStr = titleStr || priceStr;
          const onlySize = fitFontSize(onlyStr, clamp(topH * 0.80, 2.0, 4.4), 1.8, iw, isMono, true);
          texts.push({
            group: 'LabelText',
            text: truncateToFit(onlyStr, onlySize, iw, isMono, true),
            x: cx,
            y: headerCy + onlySize * (hasCjk(onlyStr) ? 0.36 : 0.34),
            size: onlySize,
            weight: '700',
            align: 'middle',
            color: '#111827',
            fontFamily,
            fontCss: fontMeta.css
          });
        }
        yCur += topH;
        // Clean hairline rule with balanced vertical spacing
        const lineY = yCur + dividerSpace * 0.44;
        lines.push({
          group: 'LabelFrames',
          x1: ix, y1: lineY, x2: ix + iw, y2: lineY,
          stroke: '#cbd5e1', strokeWidth: 0.2
        });
        yCur += dividerSpace;
      }

      drawBarcodeBlock(yCur, bcBandH, humanH);
      yCur += bcBandH;

      if (hasBot) {
        yCur += botGap;
        const subSize = fitFontSize(subStr, clamp(botH * 0.80, 1.7, 3.0), 1.6, iw, isMono, false);
        const subCy = yCur + botH / 2;
        texts.push({
          group: 'LabelText',
          text: truncateToFit(subStr, subSize, iw, isMono, false),
          x: cx,
          y: subCy + subSize * (hasCjk(subStr) ? 0.36 : 0.34),
          size: subSize,
          weight: '400',
          align: 'middle',
          color: '#475569',
          fontFamily,
          fontCss: fontMeta.css
        });
      }
    } else if (layout === 'fba') {
      // Amazon FBA / Warehouse: Barcode ON TOP -> Title -> Condition/Note (Bold)
      const noteLine = [subStr, priceStr].filter(Boolean).join(' · ');
      const hasTitle = Boolean(titleStr);
      const hasNote = Boolean(noteLine);
      const titleH = hasTitle ? clamp(scaleRef * 0.145, 2.1, 4.4) : 0;
      const noteH = hasNote ? clamp(scaleRef * 0.12, 1.9, 3.6) : 0;
      const g1 = hasTitle ? clamp(gapUnit * 1.1, 1.15, 2.5) : 0;
      const g2 = hasNote ? clamp(gapUnit * 0.65, 0.75, 1.7) : 0;
      const availForBarcode = Math.max(5.5, ih - titleH - noteH - g1 - g2);
      const bcBandH = clamp(ih * clamp(barPct + 0.08, 0.42, 0.70) + humanH * 0.6, Math.min(availForBarcode, 6.5), availForBarcode);
      const totalUsedH = bcBandH + g1 + titleH + g2 + noteH;
      let yCur = iy + Math.max(0, (ih - totalUsedH) / 2);

      drawBarcodeBlock(yCur, bcBandH, humanH);
      yCur += bcBandH;

      if (hasTitle) {
        yCur += g1;
        const tSize = fitFontSize(titleStr, clamp(titleH * 0.80, 1.9, 3.8), 1.7, iw, isMono, true);
        texts.push({
          group: 'LabelText',
          text: truncateToFit(titleStr, tSize, iw, isMono, true),
          x: cx,
          y: yCur + titleH / 2 + tSize * (hasCjk(titleStr) ? 0.36 : 0.34),
          size: tSize,
          weight: '700',
          align: 'middle',
          color: '#111827',
          fontFamily,
          fontCss: fontMeta.css
        });
        yCur += titleH;
      }

      if (hasNote) {
        yCur += g2;
        const nSize = fitFontSize(noteLine, clamp(noteH * 0.82, 1.8, 3.4), 1.65, iw, isMono, true);
        texts.push({
          group: 'LabelText',
          text: truncateToFit(noteLine, nSize, iw, isMono, true),
          x: cx,
          y: yCur + noteH / 2 + nSize * (hasCjk(noteLine) ? 0.36 : 0.34),
          size: nSize,
          weight: '700',
          align: 'middle',
          color: '#334155',
          fontFamily,
          fontCss: fontMeta.css
        });
      }
    } else {
      // 'stacked' (Standard Retail): Centered Title -> Optional Subtitle -> Barcode -> Optional Price
      const hasTitle = Boolean(titleStr);
      const hasSub = Boolean(subStr);
      const hasPrice = Boolean(priceStr);

      const titleH = hasTitle ? clamp(scaleRef * 0.15, 2.2, 4.8) : 0;
      const subH = hasSub ? clamp(scaleRef * 0.105, 1.7, 3.1) : 0;
      const priceH = hasPrice ? clamp(scaleRef * 0.14, 2.1, 4.4) : 0;

      const gapTitleSub = (hasTitle && hasSub) ? clamp(gapUnit * 0.48, 0.6, 1.4) : 0;
      const gapTopBc = (hasTitle || hasSub) ? clamp(gapUnit * 1.15, 1.2, 2.7) : 0;
      const gapBcPrice = hasPrice ? clamp(gapUnit * 1.15, 1.15, 2.6) : 0;

      const nonBcH = titleH + gapTitleSub + subH + gapTopBc + gapBcPrice + priceH;
      const availForBarcode = Math.max(5.5, ih - nonBcH);
      const bcBandH = clamp(ih * barPct + humanH * 0.8, Math.min(availForBarcode, 6.2), availForBarcode);
      const totalUsedH = nonBcH + bcBandH;
      let yCur = iy + Math.max(0, (ih - totalUsedH) / 2);

      if (hasTitle) {
        const tSize = fitFontSize(titleStr, clamp(titleH * 0.82, 2.0, 4.4), 1.75, iw, isMono, true);
        texts.push({
          group: 'LabelText',
          text: truncateToFit(titleStr, tSize, iw, isMono, true),
          x: cx,
          y: yCur + titleH / 2 + tSize * (hasCjk(titleStr) ? 0.36 : 0.34),
          size: tSize,
          weight: '700',
          align: 'middle',
          color: '#111827',
          fontFamily,
          fontCss: fontMeta.css
        });
        yCur += titleH + gapTitleSub;
      }

      if (hasSub) {
        const sSize = fitFontSize(subStr, clamp(subH * 0.82, 1.7, 2.9), 1.6, iw, isMono, false);
        texts.push({
          group: 'LabelText',
          text: truncateToFit(subStr, sSize, iw, isMono, false),
          x: cx,
          y: yCur + subH / 2 + sSize * (hasCjk(subStr) ? 0.36 : 0.34),
          size: sSize,
          weight: '400',
          align: 'middle',
          color: '#475569',
          fontFamily,
          fontCss: fontMeta.css
        });
        yCur += subH;
      }

      yCur += gapTopBc;
      drawBarcodeBlock(yCur, bcBandH, humanH);
      yCur += bcBandH;

      if (hasPrice) {
        yCur += gapBcPrice;
        const pSize = fitFontSize(priceStr, clamp(priceH * 0.84, 2.0, 4.2), 1.75, iw, isMono, true);
        texts.push({
          group: 'LabelText',
          text: truncateToFit(priceStr, pSize, iw, isMono, true),
          x: cx,
          y: yCur + priceH / 2 + pSize * (hasCjk(priceStr) ? 0.36 : 0.34),
          size: pSize,
          weight: '700',
          align: 'middle',
          color: '#111827',
          fontFamily,
          fontCss: fontMeta.css
        });
      }
    }

    return {
      rects,
      lines,
      texts,
      encoded: enc,
      scanInfo: {
        status: scanStatus,
        moduleMm: moduleW,
        quietZoneMm: Math.max(0, (w - totalBarsW) / 2),
        checkDigitAdded: enc.checkDigitAdded || null,
        errKey: enc.ok ? '' : (enc.errKey || ''),
        errParams: enc.ok ? null : (enc.errParams || null),
        error: enc.ok ? '' : resolveLocalizedError(enc, translateErr)
      }
    };
  }

  /* ========================================================================
     4. SHEET / DOCUMENT BUILDER (Single Label OR Multi-Up A4 / US Letter)
     Returns: { pages: [{ w, h, pageNum, totalPages, labelCount, groups }], meta, scanInfo }
     ======================================================================== */
  function createEmptyGroups() {
    return {
      LabelFrames: { rects: [], lines: [], texts: [] },
      BarcodeBars: { rects: [], lines: [], texts: [] },
      BarcodeText: { rects: [], lines: [], texts: [] },
      LabelText:   { rects: [], lines: [], texts: [] },
      CutLines:    { rects: [], lines: [], texts: [] },
      CalibGuide:  { rects: [], lines: [], texts: [] }
    };
  }

  function pushPrimitives(groups, prims) {
    prims.rects.forEach(r => { (groups[r.group] || groups.LabelFrames).rects.push(r); });
    prims.lines.forEach(l => { (groups[l.group] || groups.LabelFrames).lines.push(l); });
    prims.texts.forEach(t => { (groups[t.group] || groups.LabelText).texts.push(t); });
  }

  function addSheetCalibrationBar(groups, pageW, pageH, sheetLabel, pageNum, totalPages) {
    // Placed safely in bottom margin (3.5mm..8.5mm from bottom edge — zero collision with Avery/A4 grids)
    const barY = pageH - 6.6;
    const leftX = 8.0;
    const rightX = pageW - 8.0;

    // 30mm / 1" Real-Size Scale Verification Ruler (compact horizontal gauge so it fits even 10mm bottom margins!)
    const rulerH = 2.6;
    // 30mm metric bar
    groups.CalibGuide.rects.push({
      group: 'CalibGuide', x: leftX, y: barY, w: 30.0, h: rulerH, rx: 0,
      fill: 'none', stroke: '#475569', strokeWidth: 0.22
    });
    // 1 inch (25.4mm) tick inside the 30mm bar
    groups.CalibGuide.lines.push({
      group: 'CalibGuide', x1: leftX + 25.4, y1: barY - 0.5, x2: leftX + 25.4, y2: barY + rulerH + 0.5,
      stroke: '#2563eb', strokeWidth: 0.26
    });
    // 10mm & 20mm ticks
    groups.CalibGuide.lines.push({
      group: 'CalibGuide', x1: leftX + 10, y1: barY, x2: leftX + 10, y2: barY + rulerH,
      stroke: '#94a3b8', strokeWidth: 0.18
    });
    groups.CalibGuide.lines.push({
      group: 'CalibGuide', x1: leftX + 20, y1: barY, x2: leftX + 20, y2: barY + rulerH,
      stroke: '#94a3b8', strokeWidth: 0.18
    });

    const fontCss = BC.FONT_META['Inter'].css;
    groups.CalibGuide.texts.push({
      group: 'CalibGuide',
      text: 'SCALE TEST: 30mm (Blue tick = 1 in / 25.4mm)  ·  PRINT AT 100% / ACTUAL SIZE (DO NOT FIT TO PAGE)',
      x: leftX + 32.5,
      y: barY + 2.05,
      size: 2.15,
      weight: '600',
      align: 'start',
      color: '#475569',
      fontFamily: 'Inter',
      fontCss
    });

    groups.CalibGuide.texts.push({
      group: 'CalibGuide',
      text: `Micro Studio · ${sheetLabel} · P${pageNum}/${totalPages}`,
      x: rightX,
      y: barY + 2.05,
      size: 2.05,
      weight: '400',
      align: 'end',
      color: '#64748b',
      fontFamily: 'Inter',
      fontCss
    });
  }

  function buildDocument(state, translateErr) {
    const isSheet = state.outputMode === 'sheet';
    let sheetTpl = null;
    let slotCount = 1;

    if (isSheet) {
      sheetTpl = (BC.SHEET_TEMPLATES || []).find(s => s.id === state.sheetId) || BC.SHEET_TEMPLATES[0];
      slotCount = sheetTpl.cols * sheetTpl.rows;
    }

    const items = buildItemList(state, slotCount);
    const pages = [];
    let firstScanInfo = null;
    let firstErrInfo = null;

    if (!isSheet) {
      const lw = clamp(Number(state.labelW) || 50, 20, 180);
      const lh = clamp(Number(state.labelH) || 30, 12, 120);
      items.forEach((item, idx) => {
        const groups = createEmptyGroups();
        const prims = buildLabelPrimitives(0, 0, lw, lh, item, state, translateErr);
        if (!firstScanInfo) firstScanInfo = prims.scanInfo;
        if (!firstErrInfo && prims.scanInfo.status === 'err') firstErrInfo = prims.scanInfo;
        pushPrimitives(groups, prims);
        pages.push({
          w: lw,
          h: lh,
          pageNum: idx + 1,
          totalPages: items.length,
          labelCount: 1,
          itemCode: item.code,
          groups
        });
      });
      return {
        pages,
        scanInfo: firstErrInfo || firstScanInfo || { status: 'ok', moduleMm: 0.33, quietZoneMm: 3, error: '' },
        meta: {
          mode: 'single',
          labelW: lw,
          labelH: lh,
          totalLabels: items.length,
          sheetLabel: `${fmt(lw)}×${fmt(lh)}mm`
        }
      };
    }

    // Sticker Sheet Multi-Up Mode
    const paper = BC.PAPER_SIZES[sheetTpl.paper] || BC.PAPER_SIZES.Letter;
    const totalPages = Math.max(1, Math.ceil(items.length / slotCount));

    // Exact centered grid horizontally on page (verifying margins)
    const gridW = sheetTpl.cols * sheetTpl.lw + (sheetTpl.cols - 1) * sheetTpl.gx;
    const startX = Math.max(3, (paper.w - gridW) / 2);
    const startY = sheetTpl.my;

    for (let p = 0; p < totalPages; p++) {
      const groups = createEmptyGroups();
      const slice = items.slice(p * slotCount, (p + 1) * slotCount);
      slice.forEach((item, idx) => {
        const r = Math.floor(idx / sheetTpl.cols);
        const c = idx % sheetTpl.cols;
        const ox = startX + c * (sheetTpl.lw + sheetTpl.gx);
        const oy = startY + r * (sheetTpl.lh + sheetTpl.gy);
        const prims = buildLabelPrimitives(ox, oy, sheetTpl.lw, sheetTpl.lh, item, state, translateErr);
        if (!firstScanInfo) firstScanInfo = prims.scanInfo;
        if (!firstErrInfo && prims.scanInfo.status === 'err') firstErrInfo = prims.scanInfo;
        pushPrimitives(groups, prims);
      });

      if (state.showCalib) {
        addSheetCalibrationBar(groups, paper.w, paper.h, sheetTpl.label, p + 1, totalPages);
      }

      pages.push({
        w: paper.w,
        h: paper.h,
        pageNum: p + 1,
        totalPages,
        labelCount: slice.length,
        groups
      });
    }

    return {
      pages,
      scanInfo: firstErrInfo || firstScanInfo || { status: 'ok', moduleMm: 0.33, quietZoneMm: 3, error: '' },
      meta: {
        mode: 'sheet',
        sheetId: sheetTpl.id,
        sheetLabel: sheetTpl.label,
        paper: sheetTpl.paper,
        labelW: sheetTpl.lw,
        labelH: sheetTpl.lh,
        cols: sheetTpl.cols,
        rows: sheetTpl.rows,
        totalLabels: items.length
      }
    };
  }

  /* ========================================================================
     5. SVG SERIALIZER (Preview & Clean Editable SVG — Zero Clip-Masks)
     ======================================================================== */
  function serializePageSvg(page, opts = {}) {
    const forEditable = Boolean(opts.forEditable);
    const xmlDecl = opts.xmlDecl ? '<?xml version="1.0" encoding="UTF-8"?>\n' : '';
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
        const fam = forEditable ? escapeXml(tx.fontFamily) : escapeXml(tx.fontCss || tx.fontFamily);
        const anchor = tx.align && tx.align !== 'start' ? ` text-anchor="${tx.align}"` : '';
        const weight = tx.weight && tx.weight !== '400' ? ` font-weight="${tx.weight}"` : '';
        body += `    <text x="${fmt(tx.x)}" y="${fmt(tx.y)}" font-family="${fam}" font-size="${fmt(tx.size)}"${weight}${anchor} fill="${tx.color || '#111827'}">${escapeXml(tx.text)}</text>\n`;
      });
      body += `  </g>\n`;
    });

    const isIn = opts.unit === 'in';
    const wAttr = isIn ? `${Number((page.w / 25.4).toFixed(4))}in` : `${fmt(page.w)}mm`;
    const hAttr = isIn ? `${Number((page.h / 25.4).toFixed(4))}in` : `${fmt(page.h)}mm`;
    return `${xmlDecl}<svg xmlns="http://www.w3.org/2000/svg" version="1.1" width="${wAttr}" height="${hAttr}" viewBox="0 0 ${fmt(page.w)} ${fmt(page.h)}">\n${body}</svg>`;
  }

  BC.engine = {
    fmt,
    clamp,
    escapeXml,
    hexToRgb,
    gs1CheckDigit,
    incrementBarcodeValue,
    encodeBarcode,
    buildDocument,
    serializePageSvg
  };
})(typeof window !== 'undefined' ? window : globalThis);
