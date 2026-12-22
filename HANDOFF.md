# TODOマネージャー（ブラウザ版）開発引き継ぎ書

本ドキュメントは、ブラウザ版「TODOマネージャー」の開発・機能改善を別プロジェクト／別セッションへ引き継ぐための技術仕様書です。

---

## 1. プロジェクトの目的と設計方針

会社PCなど **Python や Node.js、ビルドツール、社外クラウドが使えない環境でも、フォルダをコピーして `index.html` をダブルクリックするだけでそのまま動く** ことを最優先の設計方針としています。

### 絶対に守るべき前提条件
1. **ランタイム依存ゼロ（Vanilla HTML / CSS / JS）**
   - 外部CDN・npmビルド・バックエンドサーバーを必要としない構成を維持すること。
2. **`file://` プロトコル直接起動の互換性維持**
   - **`<script type="module">`（ES Modules）は使用しないこと**（`file://` 直開き時にブラウザの CORS 制約で読み込みエラーになるため）。
   - 現在は通常 `<script>` タグで `js/utils.js` → `js/storage.js` → `js/app.js` の順に読み込み、グローバル名前空間（`window.TodoUtils`, `window.TodoStorage`）経由で連携しています。
3. **既存データ（`todo_data.json`）の後方互換性**
   - 実運用データ（JSON配列）が存在します。新フィールドを追加する場合は、既存データにそのキーが存在しないケースでもデフォルト値で安全に動作するようにしてください。
4. **キーボードファーストの操作性維持**
   - 矢印キー（`↑`/`↓`）での移動、`Space` での完了切替後も `el.tableWrap.focus({ preventScroll: true })` でフォーカスを保持し、マウスなしで連続操作できるUXを維持すること。

---

## 2. ファイル構成と責務

| パス | 責務 |
| :--- | :--- |
| `index.html` | アプリの画面構造（ヘッダー・ファイル同期バー・フィルタ＆操作パネル・タスクテーブル・フッター・追加/編集モーダル・トースト領域） |
| `assets/icon.ico`, `assets/icon.svg`, `assets/apple-touch-icon.png` | ブラウザタブのファビコン、Windows デスクトップショートカット、iPhone ホーム画面用アイコン |
| `css/style.css` | CSS変数（`:root`）によるテーマ定義、レスポンシブレイアウト、テーブル・バッジ・モーダル・同期バーのスタイル |
| `js/utils.js` | `window.TodoUtils` を公開。DOM非依存の純粋関数群（ID生成、日付計算、ルーチン次回期限算出、時間フォーマット、XSS対策の `escapeHtml`） |
| `js/storage.js` | `window.TodoStorage` を公開。`localStorage` 読み書き、IndexedDB（`TodoManagerFSDB`）でのファイルハンドル永続化、File System Access API による非同期直列書き込みキュー（`writeQueue`）、および Google Apps Script（GAS）経由のクラウド同期（iPhone対応） |
| `gas/Code.gs` | Google Apps Script にデプロイして Google ドライブ上の `todo_data.json` を読み書き・競合チェックするための同期エンドポイント |
| `js/app.js` | 状態管理（`tasks`, `selectedTaskId`, `editingTaskId`）、フィルタ・ソート、DOMレンダリング、タスクCRUD、ルーチン次回生成、モーダル制御、キーボードショートカット |
| `todo_data.json` | ユーザーの実データ（※ `.gitignore` で除外設定済み。Gitにコミットしないこと） |
| `sample_data.json` | 開発・テスト用のダミーデータ |

---

## 3. データ構造（JSONスキーマ）

データファイル（`todo_data.json`）および `localStorage["todo_manager_browser_v1"]` には、以下のタスクオブジェクトの **配列（`Task[]`）** が保存されます。

```json
{
  "id": "t_m3x1k9a_ab12c",
  "title": "タスク名（必須）",
  "description": "詳細メモ（任意・空文字可）",
  "category": "仕事",
  "priority": "高 | 中 | 低",
  "dueDate": "YYYY-MM-DD（未設定時は空文字）",
  "duration": 30,
  "isRoutine": true,
  "routineVal": 1,
  "routineUnit": "days | weeks | months | weekdays",
  "routineBasis": "due | completed",
  "nextGenerated": false,
  "isCompleted": false,
  "isArchived": false,
  "order": 0,
  "createdAt": "2026-12-19T00:00:00.000Z",
  "completedAt": "2026-12-19T01:00:00.000Z（未完了時は空文字）",
  "archivedAt": "2026-12-19T02:00:00.000Z（未アーカイブ時は空文字・旧データでは未定義可）"
}
```

### 各フィールドの補足仕様
- `duration`: 数値（分単位、0以上）。未設定時は `0`。
- `isRoutine`: ルーチンタスクかどうか（boolean）。
- `routineVal`: 繰り返し間隔の数値（1以上の整数）。
- `routineUnit`:
  - `"days"`: N日ごと
  - `"weeks"`: N週間ごと（`val * 7` 日加算）
  - `"months"`: Nヶ月ごと（月末補正あり：例 `1/31 + 1ヶ月 -> 2/28`）
  - `"weekdays"`: N営業日ごと（土日スキップ。祝日は未考慮）
- `routineBasis`:
  - `"due"`: 元の `dueDate` を基準に加算（`dueDate` が空の場合は当日基準）
  - `"completed"`: 完了した当日を基準に加算
- `nextGenerated`: 当該タスク完了時に次回分を生成済みかどうかのフラグ。ユーザーが誤って「完了 → 未完了 → 再度完了」とトグルした際に次回タスクが重複生成されるのを防ぐための仕組み。
- `isArchived` / `archivedAt`: 完了済みタスクを通常一覧・進捗集計・日次ビュー・週次カレンダーから非表示にし、アーカイブ一覧（`📦 アーカイブ`）へ退避するためのフィールド。既存データにキーが存在しない場合は `false` / `""` として安全に扱われます。
- `order`: 手動並び替え順を表す数値（小さいほど上に表示・旧データでは未定義可）。一覧ビュー／日次ビュー／週次カレンダーでドラッグ＆ドロップまたは `Alt+↑↓` により手動並び替えを実行すると、並び替えモードが「手動順（`manual`）」へ切り替わり全アクティブタスクへ連番が採番・永続化されます。未定義タスクは期限日順フォールバックで安全に扱われます。

---

## 4. 永続化とローカルファイル自動同期の仕組み

1. **二重保存**
   - すべての変更は `persistTasks()` を経由して `localStorage` へ即時保存され、ローカルファイルが接続されている場合は `TodoStorage.queueFileWrite()` によって JSON テキストとして非同期上書きされます。
   - 連続操作によるファイル破損を防ぐため、Promise チェーン（`writeQueue`）で書き込みを直列化し、`pendingWriteCount` で書き込み中状態を管理しています。
   - 書き込み途中のタブ閉じ防止のため `beforeunload` で `isWritingFile` を監視しています。
2. **複数PC・クラウド同期フォルダ向けセーフティ機構（外部更新検知＆競合ガード）**
   - Google ドライブ（デスクトップ版）や OneDrive / Dropbox の同期フォルダ上に `todo_data.json` を配置して複数PCから共有する運用に対応しています。
   - 読み込み・書き込み完了時のファイルメタデータ（`lastModified`, `size`）とコンテンツ（`lastKnownContent`）を `js/storage.js` で追跡します。
   - **自動再読み込み**: タブ復帰（`visibilitychange` / `focus`）および 30 秒ごとの定期チェック（`checkExternalUpdate()`）で外部更新を検知した場合、モーダル未表示かつドラッグ中でなければ自動で最新データを再読み込みします。なお、クラウド同期によるタイムスタンプ微調整のみで内容が同一の場合は誤検知せずメタデータのみ追従します。
   - **保存直前の競合ガード**: `queueFileWrite()` 実行直前にディスク上のファイルが外部更新されていた場合、上書きを中断して `hasConflict` 状態へ移行し、競合解決モーダル（`#conflictModalBackdrop`）を表示します。ユーザーは「最新データを読み込む」「このPCの内容をバックアップ保存」「このPCの内容で上書き（`forceOverwriteCurrentFile()`）」を選択できます。
3. **再接続フロー**
   - 接続した `FileSystemFileHandle` は IndexedDB（`TodoManagerFSDB`）に保存されます。
   - ページ再読み込み時に `queryPermission({ mode: "readwrite" })` を確認し、権限が `prompt` なら画面上部にオレンジ色の「再接続」ボタンを表示します。
   - **注意**: HTMLファイルの保存フォルダを移動するとブラウザ側のオリジン／パスが変わるため、移動後の初回起動時のみ「📂 データファイルを開く (自動同期)」から `todo_data.json` を選び直す必要があります。
4. **クラウド同期（Google Apps Script 経由・iPhone/スマホ対応）**
   - iOS Safari など File System Access API 非対応環境向けに、`gas/Code.gs` を Google Apps Script のウェブアプリとしてデプロイし、同じ Google ドライブ上の `todo_data.json` を `fetch` で読み書きできます。
   - CORS プリフライト（`OPTIONS`）を避けるため、読み込み・メタデータ確認は `GET`、書き込みは `Content-Type: text/plain;charset=utf-8` の `POST` を使用しています。
   - GAS 側でも `LockService` と `lastModified` 比較による競合チェックを行い、競合時は PC ローカル同期と同じ `#conflictModalBackdrop` で解決できます。
   - 接続情報（`url`, `token`, `fileName`）は端末の `localStorage`（`todo_manager_browser_v1_cloud_config`）にのみ保存され、`todo_data.json` には保存されません。
5. **フォールバック**
   - File System Access API 非対応ブラウザやセキュリティポリシーで制限された環境では、自動的に手動エクスポート／インポート（ダウンロード保存・`<input type="file">` 読込）へフォールバックします。

---

## 5. 実装時の注意点・既知の制約

- **XSS対策**: タスク一覧のHTML生成にはテンプレートリテラルを使用しているため、ユーザー入力値（`title`, `description`, `category`, `priority`, `dueDate` 等）を埋め込む際は必ず `TodoUtils.escapeHtml()` を通すこと。
- **ショートカット競合**: ブラウザ予約キー（`Ctrl+N`, `Ctrl+T`, `Ctrl+W`, `Ctrl+F` 等）は上書きできないため、新規追加は `Alt+N` / `N`、検索は `/` / `Alt+F` としています。また、`input` / `textarea` / `select` フォーカス中（`isTyping`）は単一キーショートカットを無効化しています。
- **実データの取り扱い**: `todo_data.json` にはユーザーの実タスクが保存されています。開発テスト時は必ず `sample_data.json` を使用するか、バックアップを取った上で作業してください。

---

## 6. 今後の改善アイデア候補

次期プロジェクトでの機能拡張案：
- [x] **完了済みタスクのアーカイブ／一括削除機能**（ルーチンを継続運用すると完了履歴が増えるため）
- [ ] **日本の祝日を考慮した営業日計算**（現状の `weekdays` は土日のみ除外）
- [ ] **サブタスク（チェックリスト）機能**
- [ ] **タスクごとのポモドーロ／実績時間計測タイマー**（見積所要時間 vs 実績時間の比較）
- [x] **ドラッグ＆ドロップによる手動並び替え**（一覧・日次・週次カレンダー対応、`Alt+↑↓` キーボード並び替え対応）
- [x] **日次ビュー（前日/翌日送り・今日へ/明日へ移動対応）・週次カレンダー表示**
- [ ] **ダークモード切替**（`css/style.css` の `:root` 変数切替で実装可能）
- [ ] **配布用単一HTMLファイルへの結合スクリプト**（必要であれば Node.js / PowerShell で1ファイル化）

---

## 7. 別AIセッションで開発を再開するときのプロンプト例

新しいプロジェクトフォルダを開いてAIに作業を依頼する際、最初に以下を伝えるとスムーズに引き継げます：

> `HANDOFF.md` を読んで、この TODOマネージャー（ブラウザ版）の仕様と制約（特に `file://` 直接起動対応・ビルド不要・`todo_data.json` 互換性維持）を把握してください。そのうえで、〇〇の機能を追加したいです。
