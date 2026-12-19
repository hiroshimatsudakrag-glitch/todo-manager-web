# GEMINI.md — TODOマネージャー（ブラウザ版）開発ルール

このリポジトリ（`todo-manager-web`）で作業する際は、以下の設計方針・制約・運用ルールを常に遵守してください。詳細なデータ仕様や改善候補は `HANDOFF.md` を参照してください。

---

## 1. プロジェクトの目的

Python / Node.js / ビルドツール / 社外クラウドが使えない会社PC等でも、**フォルダをコピーして `index.html` をダブルクリック（または Edge `--app=file:///...`）するだけでそのまま動く** ブラウザ版 TODOマネージャーを維持・改善すること。

---

## 2. 絶対に守るべき技術制約

1. **ランタイム依存ゼロ（Vanilla HTML / CSS / JS）**
   - 外部CDN・npmパッケージ・ビルド工程・バックエンドサーバーを必要とする実装は行わない。
2. **`file://` プロトコル直接起動の互換性維持**
   - **`<script type="module">`（ES Modules）は使用禁止**（`file://` 直開き時の CORS エラー回避のため）。
   - 通常 `<script>` タグで `js/utils.js` → `js/storage.js` → `js/app.js` の順に読み込み、`window.TodoUtils` / `window.TodoStorage` 経由で連携する。
3. **既存データ（`todo_data.json`）の後方互換性**
   - データ形式はタスクオブジェクトの JSON 配列（`Task[]`）。
   - 新フィールド（例：`isArchived`, `archivedAt`, `order` など）を追加する場合は、**既存データにそのキーが存在しない場合でもデフォルト値で安全に動作する** ように実装する。
   - **`todo_data.json` はユーザーの実データのため、開発・テストで絶対に編集・上書き・削除しないこと**（テストには `sample_data.json` またはインメモリのモックデータを使用する）。
4. **XSS 対策の徹底**
   - テンプレートリテラルで HTML を組み立てる際、ユーザー入力値（`title`, `description`, `category`, `priority`, `dueDate`, `id` 等）は必ず `TodoUtils.escapeHtml()` を通す。
5. **キーボードファーストUXの維持**
   - 矢印キー移動・`Space` 完了切替・削除・モーダル閉鎖などの操作後は `focusActiveView()` でアクティブビューにフォーカスを戻し、連続キーボード操作を維持する。
   - `input` / `textarea` / `select` フォーカス中（`isTyping`）は単一キーショートカットを無効化する。
   - ブラウザ予約キー（`Ctrl+N`, `Ctrl+T`, `Ctrl+W`, `Ctrl+F` 等）と競合するショートカットは割り当てない。

---

## 3. ファイル構成と責務

| パス | 責務 |
| :--- | :--- |
| `index.html` | 画面構造（ヘッダー・ファイル同期バー・ビュー切替・フィルタ＆操作パネル・一覧/今日/週次ビュー・モーダル・トースト・ファビコン指定） |
| `css/style.css` | CSS変数（`:root`）テーマ、レスポンシブレイアウト、各ビュー・アニメーション・モーダルのスタイル |
| `js/utils.js` | `window.TodoUtils`。DOM非依存の純粋関数群（ID生成、日付/週計算、ルーチン次回期限、時間フォーマット、`escapeHtml`） |
| `js/storage.js` | `window.TodoStorage`。`localStorage`、IndexedDB（`TodoManagerFSDB`）、File System Access API の直列書き込みキュー（`writeQueue`） |
| `js/app.js` | 状態管理、3ビュー描画（一覧 / 今日ビュー / 週次カレンダー）、タスクCRUD、ルーチン次回生成、完了演出＆Undo（`Ctrl+Z`）、アーカイブ／一括整理、ドラッグ＆ドロップ並び替え＆期限変更、キーボードショートカット |
| `assets/icon.ico`, `assets/icon.svg` | ファビコンおよび Windows デスクトップショートカット用アイコン |
| `sample_data.json` | 開発・テスト用サンプルデータ |
| `todo_data.json` | ユーザーの実データ（`.gitignore` 除外対象・編集禁止） |
| `HANDOFF.md` / `README.md` | 技術仕様書・利用ガイド |

---

## 4. 変更時の確認・ドキュメント同期ルール

- **検証**: JS 変更後は最低限以下を確認する。
  - `node --check js/utils.js` / `js/storage.js` / `js/app.js` で構文エラーがないこと
  - `index.html` に `type="module"` や外部 `http://` / `https://` 依存が混入していないこと
  - `js/app.js` が参照する DOM ID がすべて `index.html` に存在すること
  - 旧スキーマデータ（新フィールド欠損）でもエラーなく描画・操作できること
- **ドキュメント更新**: 機能追加・データスキーマ変更・ショートカット変更を行った場合は、`HANDOFF.md` と `README.md` もあわせて更新する。

---

## 5. Git・プライバシー管理ルール

- **機密・個人データの除外**: `todo_data.json`、`todo_backup_*.json`、`todo_archive_*.json`、`*.local.json` は `.gitignore` で除外し、絶対にコミット・プッシュしない。
- **ローカルパスの混入禁止**: ソースコードやドキュメントにPC固有のユーザー名やローカル絶対パスをハードコードしない。
- **コミットメール**: Git の `user.email` には GitHub の `@users.noreply.github.com` アドレスを使用する。

---

## 6. コミュニケーション方針

- 回答・説明は **日本語** で簡潔かつ分かりやすく行う。
- 仕様に曖昧さがある場合や、履歴書き換え・強制プッシュ等の影響が大きい操作の前には必ずユーザーへ確認する。
