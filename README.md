# Todo

ビルド不要のシンプルな Todo アプリです（HTML / CSS / JavaScript のみ）。
Playwright による E2E テスト付き。

**デモ: https://yukihiri.github.io/tod/**

`main` に push すると GitHub Actions がテストを実行し、成功したら `public/` を GitHub Pages に公開します
（`.github/workflows/deploy.yml`）。

## 機能

- タスクの追加（Enter または「追加」ボタン）・期限日の設定（任意）
- 完了 / 未完了の切り替え、「すべて完了」で一括切り替え
- 編集（タスク名をダブルクリック、または鉛筆ボタン）… Enter で保存 / Esc でキャンセル
- 削除（削除後 6 秒間は「元に戻す」で復元可能）、完了済みの一括削除
- 絞り込み（すべて / 未完了 / 完了済み）… URL（`#/active` など）に反映
- 期限の表示（今日・明日・期限切れを色で強調）
- 残り件数と進捗バー
- ブラウザ（localStorage）に自動保存、別タブとも自動で同期
- ダークモード（OS の設定に追従）、スマホ表示、キーボード操作・スクリーンリーダー対応

## 使い方

### いちばん簡単な方法

`public/index.html` をブラウザで開くだけで使えます。

### 開発用サーバーで開く

```bash
npm start
```

→ http://localhost:3000 を開きます。ポートを変える場合は環境変数 `PORT` を指定します
（PowerShell: `$env:PORT=8080; npm start`）。

## テスト（Playwright）

```bash
npm install                      # 初回のみ
npx playwright install chromium  # 初回のみ（ブラウザ本体のダウンロード）
npm test                         # テスト実行（サーバーは自動で起動）
```

| コマンド | 内容 |
| --- | --- |
| `npm test` | ヘッドレスで全テストを実行 |
| `npm run test:ui` | UI モード（テストを選んで実行・タイムトラベルデバッグ） |
| `npm run test:headed` | ブラウザ画面を表示しながら実行 |
| `npm run report` | 前回の HTML レポートを開く |

テストは `getByRole` / `getByLabel` など、ユーザーから見える名前で要素を探す書き方にしています。
日付に依存するテストは `page.clock.setFixedTime()` で時刻を固定しています。

## ファイル構成

```
public/
  index.html        画面の骨組み
  style.css         見た目（ライト / ダーク）
  app.js            アプリの動作
tests/
  todo.spec.js      Playwright の E2E テスト
server.js           public/ を配信する小さな開発用サーバー（依存なし）
playwright.config.js
```

## データについて

タスクはブラウザの localStorage（キー: `tod.todos.v1`）に保存されます。
サーバーには送信されません。別のブラウザや端末とは共有されません。
