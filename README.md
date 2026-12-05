# 宛名ラベル印刷（住所録CSV→面付け）（MVP）

住所録CSVを読み込み、氏名・郵便番号・住所を取り出して、一般的な宛名ラベルシート（A4）に
面付けした印刷用レイアウトを生成する小さい道具。
Microsoft Store向け候補として、既存アプリ（CSV文字化け修復・QRコード一括生成）と同じ構成で作成したローカルMVP。未提出・未公開。

## できること

- 住所録CSV / TSV / TXT のドラッグ＆ドロップ、またはファイル選択
- 文字コードの自動判定（Shift_JIS / UTF-8（BOM有無）/ EUC-JP / UTF-16（BOMあり））と手動切替
- 見出し（氏名・郵便番号・住所・建物名・敬称など）から列を自動で対応付け。画面で変更も可能
- 郵便番号を「123-4567」形式に整形（〒・全角数字にも対応。7桁にできない場合は警告して原文のまま）
- 住所2（建物名・部屋番号）を住所の後ろに結合
- 敬称列の値を優先し、無い行には「様」を付ける設定あり
- ラベルシート規格は 12面 / 18面 / 24面 / 44面 / 65面（A4）から選択
- 使いかけシート向けに開始位置（何枚目から印刷するか）を指定可能
- ブラウザ印刷で、そのままプリンタ出力またはPDF保存
- ファイル内容を外部送信しない。ファイルはPC内だけで処理し、元のファイルは変更しない
- 50MB超・空ファイル・バイナリ等はエラー表示。氏名・住所の空欄や郵便番号の異常は警告表示

## 動かし方

静的ファイルのみ。ローカルサーバーで開くのが確実（Service Workerのため）。

```sh
python3 -m http.server 8932
# http://localhost:8932/index.html を開く
```

動作確認用サンプル同梱：

- `sample-address-utf8.csv`（UTF-8）
- `sample-address-shift_jis.csv`（Shift_JIS）

印刷時は「A4・余白なし・倍率100%」を選ぶこと。

## テスト

```sh
node --test test/core.test.js
```

文字コード判定・CSVパース・列対応付け・郵便番号整形・レコード生成・規格寸法・面付け計算など15件。

## 構成

- `index.html` … 画面と印刷用レイアウト（@page A4、mm単位で絶対配置）
- `core.js` … 読み込み・対応付け・面付けロジック（ブラウザ/Node共通）
- `manifest.webmanifest` / `sw.js` / `icon-*.png` … PWA用
- `src-tauri/` / `packaging/` / `scripts/prepare-web.mjs` … Tauri化とMSIX作成（CSV文字化け修復と同じ方式）
- `privacy.html` … プライバシーポリシーの公開用ページ
- `docs/store-listing.md` … Store掲載文案
- `PRIVACY.md` … プライバシーポリシー案

## Store提出の進め方（CSV文字化け修復と同じ方式）

- Tauri化の準備は済み：`src-tauri/` 一式、`packaging/AppxManifest.xml` と `pack-msix.ps1`、
  `scripts/prepare-web.mjs`、`.github/workflows/build-msix.yml`（ローカル作成済み）を用意した。
- **Identityは仮置き**：`packaging/AppxManifest.xml` の Identity Name / Publisher と
  `src-tauri/tauri.conf.json` はプレースホルダのまま。Partner Centerで製品を作成したあと、
  「製品ID」ページの値（Package/Identity/Name と Package/Identity/Publisher）に差し替えてから
  ビルドすること。差し替えずに提出すると認定で落ちる。
- プライバシーポリシーは `privacy.html` を同梱。GitHub Pagesを有効化すると
  https://momokuomomo-crypto.github.io/win-app-address-label/privacy.html で公開される。
- `.github/workflows/build-msix.yml` はGitHub連携の権限ではpushできないため、
  ブラウザ等でリポジトリへ設置してからワークフローを実行し、MSIXと実画面スクリーンショット
  （1366x768）を取得する。

## Store提出に向けた残作業（未実施）

- Partner Centerでの製品作成（名前予約・価格1,000円・試用1日・カテゴリ設定）とIdentity差し替え
- ワークフロー設置とMSIXビルド、実画面スクリーンショットの取得
- 実機プリンタでの位置合わせ確認（プリンタごとの余白差の検証）と、ずれた場合の微調整機能
- Partner Centerへの提出
