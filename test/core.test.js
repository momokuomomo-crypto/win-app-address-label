const { test } = require('node:test');
const assert = require('node:assert');
const core = require('../core.js');

// Shift_JIS の住所録CSV: "氏名,郵便番号,住所,建物名\n山田太郎,1000001,東京都千代田区千代田1-1,皇居ビル101\n"
const SJIS = new Uint8Array([
  0x8e,0x81,0x96,0xbc,0x2c,0x97,0x58,0x95,0xd6,0x94,0xd4,0x8d,0x86,0x2c,0x8f,0x5a,0x8f,0x8a,0x2c,0x8c,0x9a,0x95,0xa8,0x96,0xbc,0x0a,0x8e,0x52,0x93,0x63,0x91,0xbe,0x98,0x59,0x2c,0x31,0x30,0x30,0x30,0x30,0x30,0x31,0x2c,0x93,0x8c,0x8b,0x9e,0x93,0x73,0x90,0xe7,0x91,0xe3,0x93,0x63,0x8b,0xe6,0x90,0xe7,0x91,0xe3,0x93,0x63,0x31,0x2d,0x31,0x2c,0x8d,0x63,0x8b,0x8f,0x83,0x72,0x83,0x8b,0x31,0x30,0x31,0x0a
]);

test('Shift_JISの住所録を検出して読める', () => {
  const d = core.detectEncoding(SJIS);
  assert.strictEqual(d.encoding, 'shift_jis');
  const rows = core.parseCsv(core.decode(SJIS, d.encoding));
  assert.deepStrictEqual(rows[0], ['氏名', '郵便番号', '住所', '建物名']);
  assert.strictEqual(rows[1][0], '山田太郎');
});

test('UTF-8（BOMあり・なし）を検出する', () => {
  const plain = new TextEncoder().encode('氏名,住所\n佐藤,東京\n');
  assert.strictEqual(core.detectEncoding(plain).encoding, 'utf-8');
  const bom = new Uint8Array([0xef, 0xbb, 0xbf, ...plain]);
  const d = core.detectEncoding(bom);
  assert.strictEqual(d.encoding, 'utf-8');
  assert.strictEqual(d.bom, true);
  assert.strictEqual(core.decode(bom, 'utf-8').startsWith('氏名'), true);
});

test('CSVパース（引用符内のカンマ・改行・空行スキップ）', () => {
  const rows = core.parseCsv('氏名,住所\n"山田,太郎","1行目\n2行目"\n\n佐藤,なし\n');
  assert.strictEqual(rows.length, 3);
  assert.deepStrictEqual(rows[1], ['山田,太郎', '1行目\n2行目']);
  assert.deepStrictEqual(rows[2], ['佐藤', 'なし']);
});

test('区切り文字の推定（カンマ/タブ）', () => {
  assert.strictEqual(core.detectDelimiter('a,b,c'), ',');
  assert.strictEqual(core.detectDelimiter('a\tb\tc'), '\t');
});

test('見出しから列を自動対応付けする', () => {
  const m = core.findColumnMapping(['氏名', '郵便番号', '住所', '建物名', '敬称']);
  assert.deepStrictEqual(m, { name: 0, postalCode: 1, address: 2, address2: 3, honorific: 4 });
});

test('英語・別名の見出しにも対応する', () => {
  const m = core.findColumnMapping(['名前', '〒', '住所1', '住所2']);
  assert.strictEqual(m.name, 0);
  assert.strictEqual(m.postalCode, 1);
  assert.strictEqual(m.address, 2);
  assert.strictEqual(m.address2, 3);
});

test('住所と住所2が同じ列を指さない', () => {
  const m = core.findColumnMapping(['氏名', '住所']);
  assert.strictEqual(m.address, 1);
  assert.strictEqual(m.address2, -1);
});

test('郵便番号を123-4567形式に整える', () => {
  assert.deepStrictEqual(core.formatPostalCode('1000001'), { text: '100-0001', ok: true });
  assert.deepStrictEqual(core.formatPostalCode('〒100-0001'), { text: '100-0001', ok: true });
  assert.deepStrictEqual(core.formatPostalCode('１０００００１'), { text: '100-0001', ok: true });
  const bad = core.formatPostalCode('12345');
  assert.strictEqual(bad.ok, false);
  assert.strictEqual(bad.text, '12345');
});

test('レコード生成（住所2の結合・敬称付与・警告）', () => {
  const rows = [
    ['山田太郎', '1000001', '東京都千代田区千代田1-1', '皇居ビル101', ''],
    ['', '0600001', '北海道札幌市', '', ''],
    ['佐藤花子', '123', '', '', '']
  ];
  const mapping = { name: 0, postalCode: 1, address: 2, address2: 3, honorific: 4 };
  const { records, warnings } = core.buildRecords(rows, mapping, { addHonorific: true });
  assert.strictEqual(records.length, 3);
  assert.strictEqual(records[0].address, '東京都千代田区千代田1-1 皇居ビル101');
  assert.strictEqual(records[0].postalCode, '100-0001');
  assert.strictEqual(records[0].honorific, '様');
  assert.ok(warnings.some((w) => w.includes('氏名が空')));
  assert.ok(warnings.some((w) => w.includes('郵便番号')));
  assert.ok(warnings.some((w) => w.includes('住所が空')));
});

test('敬称列の値を優先し、addHonorific=falseでは付けない', () => {
  const rows = [['山田', '1000001', '東京', '', '御中'], ['佐藤', '1000001', '東京', '', '']];
  const mapping = { name: 0, postalCode: 1, address: 2, address2: 3, honorific: 4 };
  const { records } = core.buildRecords(rows, mapping, { addHonorific: false });
  assert.strictEqual(records[0].honorific, '御中');
  assert.strictEqual(records[1].honorific, '');
});

test('全規格がA4に収まる', () => {
  for (const id of Object.keys(core.LABEL_SPECS)) {
    const v = core.validateSpec(core.LABEL_SPECS[id]);
    assert.ok(v.ok, id + '面: ' + v.totalWidthMm + 'x' + v.totalHeightMm);
  }
});

test('面付けのセル数と開始位置（使いかけシート）', () => {
  const spec = core.LABEL_SPECS['24'];
  const records = Array.from({ length: 30 }, (_, i) => ({ name: '氏名' + i }));
  const pages = core.paginate(records, spec, 0);
  assert.strictEqual(pages.length, 2);
  assert.strictEqual(pages[0].cells.length, 24);
  assert.strictEqual(pages[1].cells.length, 6);
  const started = core.paginate(records.slice(0, 3), spec, 5);
  assert.strictEqual(started[0].cells.length, 8);
  assert.strictEqual(started[0].cells[0].record, null);
  assert.strictEqual(started[0].cells[5].record.name, '氏名0');
});

test('セル座標が用紙内に収まり、列・行が正しい', () => {
  const spec = core.LABEL_SPECS['12'];
  const p0 = core.cellPosition(spec, 0);
  assert.deepStrictEqual([p0.col, p0.row], [0, 0]);
  assert.strictEqual(p0.xMm, spec.marginLeftMm);
  assert.strictEqual(p0.yMm, spec.marginTopMm);
  const last = core.cellPosition(spec, 11);
  assert.deepStrictEqual([last.col, last.row], [1, 5]);
  assert.ok(last.xMm + spec.labelWidthMm <= core.PAGE_WIDTH_MM);
  assert.ok(last.yMm + spec.labelHeightMm <= core.PAGE_HEIGHT_MM);
});

test('ラベルHTMLに郵便番号・住所・氏名が入り、HTMLがエスケープされる', () => {
  const html = core.labelHtml({ name: '<山田>', postalCode: '100-0001', address: '東京&都', honorific: '様' });
  assert.ok(html.includes('〒100-0001'));
  assert.ok(html.includes('&lt;山田&gt; 様'));
  assert.ok(html.includes('東京&amp;都'));
  assert.strictEqual(core.labelHtml(null), '');
});

test('ファイル上限は50MB', () => {
  assert.strictEqual(core.MAX_FILE_BYTES, 50 * 1024 * 1024);
});
