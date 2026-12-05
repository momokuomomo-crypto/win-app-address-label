// 宛名ラベル印刷 - コアロジック（ブラウザ / Node 共通）
// 住所録CSVの読み込み（文字コード判定はCSV文字化け修復の考え方を流用）、
// 列の自動対応付け、郵便番号の整形、ラベルシートへの面付け計算を行う。
(function (global) {
  'use strict';

  var MAX_FILE_BYTES = 50 * 1024 * 1024;
  var PAGE_WIDTH_MM = 210; // A4縦
  var PAGE_HEIGHT_MM = 297;

  // 主要な宛名ラベルシート規格（A4）。寸法は代表的な市販シートの値。
  // gapX/gapY はラベル間のすき間、marginLeft/marginTop は用紙端からの余白。
  var LABEL_SPECS = {
    '12': {
      id: '12', label: '12面（2列×6段）', cols: 2, rows: 6,
      labelWidthMm: 83.8, labelHeightMm: 42.3,
      marginLeftMm: 21.2, marginTopMm: 21.6, gapXMm: 0, gapYMm: 0
    },
    '18': {
      id: '18', label: '18面（3列×6段）', cols: 3, rows: 6,
      labelWidthMm: 63.5, labelHeightMm: 42.3,
      marginLeftMm: 9.75, marginTopMm: 21.6, gapXMm: 0, gapYMm: 0
    },
    '24': {
      id: '24', label: '24面（3列×8段）', cols: 3, rows: 8,
      labelWidthMm: 70, labelHeightMm: 33.9,
      marginLeftMm: 0, marginTopMm: 12.9, gapXMm: 0, gapYMm: 0
    },
    '44': {
      id: '44', label: '44面（4列×11段）', cols: 4, rows: 11,
      labelWidthMm: 48.3, labelHeightMm: 25.4,
      marginLeftMm: 8.4, marginTopMm: 8.8, gapXMm: 0, gapYMm: 0
    },
    '65': {
      id: '65', label: '65面（5列×13段）', cols: 5, rows: 13,
      labelWidthMm: 38.1, labelHeightMm: 21.2,
      marginLeftMm: 9.75, marginTopMm: 10.7, gapXMm: 0, gapYMm: 0
    }
  };

  function startsWith(bytes, prefix) {
    if (bytes.length < prefix.length) return false;
    for (var i = 0; i < prefix.length; i++) {
      if (bytes[i] !== prefix[i]) return false;
    }
    return true;
  }

  function isProbablyBinary(bytes) {
    if (!bytes || bytes.length === 0) return false;
    if (startsWith(bytes, [0xff, 0xfe]) || startsWith(bytes, [0xfe, 0xff])) return false;
    var sampleLength = Math.min(bytes.length, 8192);
    var nul = 0, control = 0;
    for (var i = 0; i < sampleLength; i++) {
      var b = bytes[i];
      if (b === 0x00) nul++;
      else if ((b < 0x20 && b !== 0x09 && b !== 0x0a && b !== 0x0d && b !== 0x1b) || b === 0x7f) control++;
    }
    return nul > 0 || control / sampleLength > 0.02;
  }

  // 日本語テキストとして自然かどうか（CSV文字化け修復と同じ評価方法）。
  function scoreJapaneseText(text) {
    var score = 0;
    for (var i = 0; i < text.length; i++) {
      var code = text.charCodeAt(i);
      if (code === 0xfffd) score -= 100;
      else if (code >= 0x3040 && code <= 0x309f) score += 9;
      else if (code >= 0x30a0 && code <= 0x30ff) score += 7;
      else if ((code >= 0x4e00 && code <= 0x9fff) || (code >= 0x3400 && code <= 0x4dbf)) score += 6;
      else if (code >= 0xff66 && code <= 0xff9f) score -= 7;
      else if (code >= 0x3000 && code <= 0x303f) score += 3;
      else if (code >= 0xff01 && code <= 0xff60) score += 1;
      else if (code === 0x09 || code === 0x0a || code === 0x0d) score += 0.2;
      else if (code >= 0x20 && code <= 0x7e) score += 0.2;
      else if (code < 0x20 || code === 0x7f) score -= 60;
      else if (code >= 0xe000 && code <= 0xf8ff) score -= 25;
      else if (code >= 0x00c0 && code <= 0x024f) score -= 4;
      else score -= 1;
    }
    return score;
  }

  function countReplacement(text) {
    var n = 0;
    for (var i = 0; i < text.length; i++) { if (text.charCodeAt(i) === 0xfffd) n++; }
    return n;
  }

  // 文字コード推定: utf-8(BOM有無) / utf-16(BOM) / shift_jis / euc-jp
  function detectEncoding(bytes) {
    if (startsWith(bytes, [0xef, 0xbb, 0xbf])) return { encoding: 'utf-8', bom: true, confidence: 'high' };
    if (startsWith(bytes, [0xff, 0xfe])) return { encoding: 'utf-16le', bom: true, confidence: 'high' };
    if (startsWith(bytes, [0xfe, 0xff])) return { encoding: 'utf-16be', bom: true, confidence: 'high' };
    try {
      new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      var hasNonAscii = false;
      for (var i = 0; i < bytes.length; i++) { if (bytes[i] >= 0x80) { hasNonAscii = true; break; } }
      return { encoding: 'utf-8', bom: false, confidence: hasNonAscii ? 'high' : 'medium' };
    } catch (e) { /* fall through */ }
    var sjisText = new TextDecoder('shift_jis').decode(bytes);
    var eucText = new TextDecoder('euc-jp').decode(bytes);
    var sjisScore = scoreJapaneseText(sjisText);
    var eucScore = scoreJapaneseText(eucText);
    if (eucScore > sjisScore) {
      return { encoding: 'euc-jp', bom: false, confidence: Math.abs(eucScore - sjisScore) >= 20 ? 'high' : 'low' };
    }
    return { encoding: 'shift_jis', bom: false, confidence: Math.abs(sjisScore - eucScore) >= 20 ? 'high' : 'low' };
  }

  function decode(bytes, encoding) {
    var text = new TextDecoder(encoding).decode(bytes);
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    return text;
  }

  function detectDelimiter(text) {
    var firstLine = text.split(/\r\n|\r|\n/)[0] || '';
    var counts = { ',': 0, '\t': 0, ';': 0 };
    var inQuote = false;
    for (var i = 0; i < firstLine.length; i++) {
      var c = firstLine[i];
      if (c === '"') inQuote = !inQuote;
      else if (!inQuote && counts.hasOwnProperty(c)) counts[c]++;
    }
    var best = ',', bestN = -1;
    for (var k in counts) { if (counts[k] > bestN) { bestN = counts[k]; best = k; } }
    return best;
  }

  // 引用符対応のCSV全行パース。戻り値: string[][]（空行は除く）
  function parseCsv(text, delimiter) {
    delimiter = delimiter || detectDelimiter(text);
    var rows = [], row = [], cell = '', inQuote = false;
    function pushCell() { row.push(cell); cell = ''; }
    function pushRow() { pushCell(); rows.push(row); row = []; }
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (inQuote) {
        if (c === '"') {
          if (text[i + 1] === '"') { cell += '"'; i++; }
          else inQuote = false;
        } else cell += c;
      } else if (c === '"') {
        inQuote = true;
      } else if (c === delimiter) {
        pushCell();
      } else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        pushRow();
      } else cell += c;
    }
    if (cell !== '' || row.length > 0) pushRow();
    return rows.filter(function (r) {
      return r.some(function (v) { return String(v).trim() !== ''; });
    });
  }

  // 見出し名の正規化（空白・記号を除き小文字化）
  function normalizeHeader(h) {
    return String(h == null ? '' : h).replace(/[\s　_\-・]/g, '').toLowerCase();
  }

  var HEADER_ALIASES = {
    name: ['氏名', '名前', '宛名', 'お名前', '宛先', 'name', 'フルネーム'],
    postalCode: ['郵便番号', '郵便', '〒', 'zip', 'zipcode', 'postal', 'postalcode'],
    address: ['住所', '住所1', 'address', '所在地', '宛先住所'],
    address2: ['住所2', '建物名', '建物', 'マンション名', '部屋番号', '方書'],
    honorific: ['敬称', '様', 'title', 'honorific']
  };

  // 見出し行から列の対応を推定する。戻り値: { name, postalCode, address, address2, honorific }（列番号、無ければ -1）
  function findColumnMapping(headers) {
    var normalized = headers.map(normalizeHeader);
    var mapping = { name: -1, postalCode: -1, address: -1, address2: -1, honorific: -1 };
    Object.keys(HEADER_ALIASES).forEach(function (key) {
      var aliases = HEADER_ALIASES[key].map(normalizeHeader);
      // 完全一致を優先し、次に「住所1」のような前方一致、最後に含むもの
      var idx = normalized.findIndex(function (h) { return aliases.indexOf(h) >= 0; });
      if (idx < 0) {
        idx = normalized.findIndex(function (h) {
          return aliases.some(function (a) { return a && h.indexOf(a) === 0; });
        });
      }
      if (idx < 0) {
        idx = normalized.findIndex(function (h) {
          return aliases.some(function (a) { return a && h.indexOf(a) >= 0; });
        });
      }
      mapping[key] = idx;
    });
    // 住所と住所2が同じ列を指したら住所2を外す
    if (mapping.address2 >= 0 && mapping.address2 === mapping.address) mapping.address2 = -1;
    return mapping;
  }

  // 郵便番号を「123-4567」形式に整える。7桁にできない場合は ok:false で原文を返す。
  function formatPostalCode(value) {
    var raw = String(value == null ? '' : value).trim().replace(/^〒/, '').trim();
    var digits = raw.replace(/[^0-9]/g, '');
    // 全角数字を半角へ
    digits = String(value == null ? '' : value).replace(/[０-９]/g, function (s) {
      return String.fromCharCode(s.charCodeAt(0) - 0xfee0);
    }).replace(/[^0-9]/g, '');
    if (digits.length === 7) {
      return { text: digits.slice(0, 3) + '-' + digits.slice(3), ok: true };
    }
    return { text: raw, ok: false };
  }

  function cellAt(row, idx) {
    if (idx == null || idx < 0 || idx >= row.length) return '';
    return String(row[idx] == null ? '' : row[idx]).trim();
  }

  // データ行群から宛名レコードを作る。
  // options: { addHonorific: boolean }（敬称列が無い/空の行に「様」を付ける）
  // 戻り値: { records: [{name, postalCode, postalOk, address, honorific}], warnings: string[] }
  function buildRecords(rows, mapping, options) {
    options = options || {};
    var records = [], warnings = [];
    rows.forEach(function (row, i) {
      var name = cellAt(row, mapping.name);
      var address = [cellAt(row, mapping.address), cellAt(row, mapping.address2)]
        .filter(function (v) { return v !== ''; }).join(' ');
      var postal = formatPostalCode(cellAt(row, mapping.postalCode));
      if (name === '' && address === '' && postal.text === '') return; // 空行
      if (name === '') warnings.push((i + 1) + '行目: 氏名が空です');
      if (address === '') warnings.push((i + 1) + '行目: 住所が空です');
      if (!postal.ok) warnings.push((i + 1) + '行目: 郵便番号を7桁に直せませんでした（原文のまま印刷します）');
      var honorific = cellAt(row, mapping.honorific);
      if (!honorific && options.addHonorific) honorific = '様';
      records.push({
        name: name,
        postalCode: postal.text,
        postalOk: postal.ok,
        address: address,
        honorific: honorific
      });
    });
    return { records: records, warnings: warnings };
  }

  // 規格の寸法がA4に収まるか検証する
  function validateSpec(spec) {
    var width = spec.marginLeftMm * 2 + spec.cols * spec.labelWidthMm + (spec.cols - 1) * spec.gapXMm;
    var height = spec.marginTopMm * 2 + spec.rows * spec.labelHeightMm + (spec.rows - 1) * spec.gapYMm;
    return {
      ok: width <= PAGE_WIDTH_MM + 0.01 && height <= PAGE_HEIGHT_MM + 0.01,
      totalWidthMm: Math.round(width * 100) / 100,
      totalHeightMm: Math.round(height * 100) / 100
    };
  }

  // セル番号（0始まり、左上から横方向）→ 用紙上の左上座標mm
  function cellPosition(spec, index) {
    var col = index % spec.cols;
    var row = Math.floor(index / spec.cols);
    return {
      col: col,
      row: row,
      xMm: spec.marginLeftMm + col * (spec.labelWidthMm + spec.gapXMm),
      yMm: spec.marginTopMm + row * (spec.labelHeightMm + spec.gapYMm)
    };
  }

  // レコード群をページに割り付ける。
  // startPosition: 使いかけシートの開始位置（0始まり）。先頭ページではその分だけ空白セルになる。
  // 戻り値: pages = [{ cells: [{ index, position:{xMm,yMm,col,row}, record|null }] }]
  function paginate(records, spec, startPosition) {
    startPosition = Math.max(0, Math.floor(startPosition || 0));
    var perPage = spec.cols * spec.rows;
    var slots = [];
    for (var i = 0; i < startPosition; i++) slots.push(null);
    records.forEach(function (r) { slots.push(r); });
    var pages = [];
    for (var p = 0; p < slots.length; p += perPage) {
      var cells = [];
      for (var j = 0; j < perPage && p + j < slots.length; j++) {
        var idx = j;
        cells.push({ index: idx, position: cellPosition(spec, idx), record: slots[p + j] });
      }
      pages.push({ cells: cells });
    }
    if (pages.length === 0) pages.push({ cells: [] });
    return pages;
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // 1件分のラベル内HTML（郵便番号・住所・氏名＋敬称）
  function labelHtml(record) {
    if (!record) return '';
    var nameLine = escapeHtml(record.name) +
      (record.honorific ? ' ' + escapeHtml(record.honorific) : '');
    return '<div class="label-postal">〒' + escapeHtml(record.postalCode) + '</div>' +
      '<div class="label-address">' + escapeHtml(record.address) + '</div>' +
      '<div class="label-name">' + nameLine + '</div>';
  }

  var api = {
    MAX_FILE_BYTES: MAX_FILE_BYTES,
    PAGE_WIDTH_MM: PAGE_WIDTH_MM,
    PAGE_HEIGHT_MM: PAGE_HEIGHT_MM,
    LABEL_SPECS: LABEL_SPECS,
    detectEncoding: detectEncoding,
    decode: decode,
    detectDelimiter: detectDelimiter,
    parseCsv: parseCsv,
    normalizeHeader: normalizeHeader,
    findColumnMapping: findColumnMapping,
    formatPostalCode: formatPostalCode,
    buildRecords: buildRecords,
    validateSpec: validateSpec,
    cellPosition: cellPosition,
    paginate: paginate,
    escapeHtml: escapeHtml,
    labelHtml: labelHtml,
    isProbablyBinary: isProbablyBinary,
    countReplacement: countReplacement
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.AddressLabelCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
