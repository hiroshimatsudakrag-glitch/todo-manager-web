/**
 * TODOマネージャー（ブラウザ版）用 Google ドライブ同期スクリプト（Google Apps Script）
 *
 * 【セットアップ手順】
 * 1. https://script.google.com/ を開き、「新しいプロジェクト」を作成
 * 2. このファイルの内容をすべて貼り付けて保存
 * 3. 下の API_TOKEN を、自分だけの推測されにくい「合言葉」に変更
 * 4. 画面右上の「デプロイ」→「新しいデプロイ」→ 種類:「ウェブアプリ」
 *    - 次のユーザーとして実行:「自分」
 *    - アクセスできるユーザー:「全員」
 * 5. 発行された「ウェブアプリ URL」と API_TOKEN を、TODOアプリの「☁️ クラウド同期」に入力
 */

// ★ 必須: あなた専用の合言葉に変更してください（例: "my-todo-2026-secret-9876"）
const API_TOKEN = "CHANGE_THIS_TO_YOUR_SECRET_TOKEN";

// ★ 任意: 特定のファイルを直接指定したい場合のみ、GoogleドライブのファイルIDを記入
//   空文字 "" のままにすると、下の FILE_NAME でGoogleドライブ内から自動検索します
const FILE_ID = "";

// ★ 自動検索・新規作成時に使うファイル名
const FILE_NAME = "todo_data.json";

function doGet(e) {
  try {
    const params = (e && e.parameter) || {};
    const authErr = verifyToken_(params.token);
    if (authErr) return jsonResponse_(authErr);

    const action = params.action || "load";
    const file = getOrCreateDataFile_();
    const lastModified = file.getLastUpdated().getTime();

    if (action === "meta") {
      return jsonResponse_({
        ok: true,
        fileName: file.getName(),
        fileId: file.getId(),
        lastModified: lastModified,
      });
    }

    const tasks = readTasksFromFile_(file);
    return jsonResponse_({
      ok: true,
      fileName: file.getName(),
      fileId: file.getId(),
      lastModified: lastModified,
      tasks: tasks,
    });
  } catch (err) {
    return jsonResponse_({
      ok: false,
      error: "server_error",
      message: String(err && err.message ? err.message : err),
    });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  let locked = false;
  try {
    const rawBody = e && e.postData && e.postData.contents ? e.postData.contents : "";
    if (!rawBody) {
      return jsonResponse_({ ok: false, error: "empty_body", message: "リクエスト本文が空です" });
    }
    const body = JSON.parse(rawBody);
    const authErr = verifyToken_(body.token);
    if (authErr) return jsonResponse_(authErr);

    const action = body.action || "save";
    if (action !== "save") {
      return jsonResponse_({ ok: false, error: "unknown_action", message: "未対応のアクションです" });
    }

    if (!Array.isArray(body.tasks)) {
      return jsonResponse_({ ok: false, error: "invalid_tasks", message: "tasks は配列である必要があります" });
    }

    locked = lock.tryLock(10000);
    if (!locked) {
      return jsonResponse_({
        ok: false,
        error: "busy",
        message: "他端末からの保存処理中です。少し待ってから再試行してください。",
      });
    }

    const file = getOrCreateDataFile_();
    const currentModified = file.getLastUpdated().getTime();
    const expectedLastModified = Number(body.expectedLastModified);
    const force = Boolean(body.force);
    const nextContent = JSON.stringify(body.tasks, null, 2);

    // 競合チェック（サーバー側のファイルが想定より新しく、内容も異なる場合は上書きを中断）
    if (!force && Number.isFinite(expectedLastModified) && expectedLastModified > 0) {
      if (currentModified > expectedLastModified) {
        const currentText = file.getBlob().getDataAsString("UTF-8");
        if (currentText.trim() !== nextContent.trim()) {
          return jsonResponse_({
            ok: false,
            status: "conflict",
            fileName: file.getName(),
            fileId: file.getId(),
            diskLastModified: currentModified,
          });
        }
      }
    }

    file.setContent(nextContent);
    const updatedModified = file.getLastUpdated().getTime();

    return jsonResponse_({
      ok: true,
      status: "saved",
      fileName: file.getName(),
      fileId: file.getId(),
      lastModified: updatedModified,
    });
  } catch (err) {
    return jsonResponse_({
      ok: false,
      error: "server_error",
      message: String(err && err.message ? err.message : err),
    });
  } finally {
    if (locked) {
      lock.releaseLock();
    }
  }
}

function verifyToken_(token) {
  if (!API_TOKEN || API_TOKEN === "CHANGE_THIS_TO_YOUR_SECRET_TOKEN") {
    return {
      ok: false,
      error: "token_not_configured",
      message: "GAS側の API_TOKEN が初期値のままです。任意の合言葉に変更して再デプロイしてください。",
    };
  }
  if (!token || String(token) !== String(API_TOKEN)) {
    return {
      ok: false,
      error: "unauthorized",
      message: "合言葉（APIトークン）が一致しません。",
    };
  }
  return null;
}

function getOrCreateDataFile_() {
  if (FILE_ID && FILE_ID.trim() !== "") {
    return DriveApp.getFileById(FILE_ID.trim());
  }

  const iter = DriveApp.getFilesByName(FILE_NAME);
  let latestFile = null;
  while (iter.hasNext()) {
    const f = iter.next();
    if (f.isTrashed()) continue;
    if (!latestFile || f.getLastUpdated().getTime() > latestFile.getLastUpdated().getTime()) {
      latestFile = f;
    }
  }
  if (latestFile) {
    return latestFile;
  }

  return DriveApp.createFile(FILE_NAME, "[]", MimeType.PLAIN_TEXT);
}

function readTasksFromFile_(file) {
  const text = file.getBlob().getDataAsString("UTF-8");
  if (!text || text.trim() === "") return [];
  const parsed = JSON.parse(text);
  if (!Array.isArray(parsed)) {
    throw new Error("データファイルがJSON配列形式ではありません");
  }
  return parsed;
}

function jsonResponse_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}
