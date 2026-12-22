(() => {
  "use strict";

  const STORAGE_KEY = "todo_manager_browser_v1";
  const CLOUD_CONFIG_KEY = STORAGE_KEY + "_cloud_config";
  const IDB_NAME = "TodoManagerFSDB";
  const IDB_STORE = "handles";
  const IDB_KEY = "lastFileHandle";
  const DEFAULT_CATEGORIES = ["一般", "仕事", "プライベート", "学習", "買い物"];

  const hasFSAPI =
    typeof window.showOpenFilePicker === "function" &&
    typeof window.showSaveFilePicker === "function";

  let fileHandle = null;
  let pendingHandle = null;
  let cloudConfig = null; // { url, token, fileName }
  let cloudLastModified = null;
  let cloudLastContent = null;
  let lastSavedTime = "";
  let writeQueue = Promise.resolve();
  let pendingWriteCount = 0;
  let lastKnownModified = null;
  let lastKnownSize = null;
  let lastKnownContent = null;
  let hasConflict = false;
  let lastConflictInfo = null;

  // --- localStorage ---
  function loadLocalTasks() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      return [];
    }
  }

  function saveLocalTasks(tasks) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
  }

  function isInitialized() {
    return Boolean(localStorage.getItem(STORAGE_KEY + "_initialized"));
  }

  function markInitialized() {
    localStorage.setItem(STORAGE_KEY + "_initialized", "1");
  }

  // --- IndexedDB (ファイルハンドル記憶用) ---
  function openHandleDB() {
    return new Promise((resolve, reject) => {
      try {
        if (!window.indexedDB) return reject(new Error("IndexedDB unavailable"));
        const req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) {
            db.createObjectStore(IDB_STORE);
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      } catch (e) {
        reject(e);
      }
    });
  }

  async function saveHandleToIDB(handle) {
    try {
      const db = await openHandleDB();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, "readwrite");
        tx.objectStore(IDB_STORE).put(handle, IDB_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    } catch (e) {
      // file:// で IDB が制限されている場合は無視
    }
  }

  async function loadHandleFromIDB() {
    try {
      const db = await openHandleDB();
      const handle = await new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, "readonly");
        const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
      db.close();
      return handle;
    } catch (e) {
      return null;
    }
  }

  async function clearHandleFromIDB() {
    try {
      const db = await openHandleDB();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, "readwrite");
        tx.objectStore(IDB_STORE).delete(IDB_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    } catch (e) {
      // ignore
    }
  }

  function resetFileTracking() {
    lastKnownModified = null;
    lastKnownSize = null;
    lastKnownContent = null;
    cloudLastModified = null;
    cloudLastContent = null;
    hasConflict = false;
    lastConflictInfo = null;
  }

  // --- クラウド同期（Google Apps Script 経由 Googleドライブ連携） ---
  function loadSavedCloudConfig() {
    try {
      const raw = localStorage.getItem(CLOUD_CONFIG_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.url === "string" && parsed.url.trim() && typeof parsed.token === "string") {
        return {
          url: parsed.url.trim(),
          token: parsed.token,
          fileName: parsed.fileName || "todo_data.json",
        };
      }
    } catch (e) {
      // ignore
    }
    return null;
  }

  function saveCloudConfigToStorage(cfg) {
    try {
      if (cfg) {
        localStorage.setItem(CLOUD_CONFIG_KEY, JSON.stringify(cfg));
      } else {
        localStorage.removeItem(CLOUD_CONFIG_KEY);
      }
    } catch (e) {
      // ignore
    }
  }

  function buildCloudGetUrl(baseUrl, token, action) {
    const sep = baseUrl.includes("?") ? "&" : "?";
    return `${baseUrl}${sep}token=${encodeURIComponent(token)}&action=${encodeURIComponent(action)}&_t=${Date.now()}`;
  }

  async function fetchCloudJson(url, options = {}) {
    const res = await fetch(url, {
      redirect: "follow",
      cache: "no-store",
      ...options,
    });
    const text = await res.text();
    let data = null;
    try {
      data = JSON.parse(text);
    } catch (e) {
      throw new Error("サーバーからの応答を解析できませんでした。GASのデプロイ設定（アクセスできるユーザー: 全員）とURLを確認してください。");
    }
    return data;
  }

  async function readTasksFromCloud(cfg) {
    const data = await fetchCloudJson(buildCloudGetUrl(cfg.url, cfg.token, "load"), { method: "GET" });
    if (!data || !data.ok) {
      throw new Error((data && data.message) || "Googleドライブからの読み込みに失敗しました");
    }
    const parsedTasks = Array.isArray(data.tasks) ? data.tasks : [];
    const fileName = data.fileName || cfg.fileName || "todo_data.json";
    saveLocalTasks(parsedTasks);
    cloudConfig = { url: cfg.url, token: cfg.token, fileName };
    saveCloudConfigToStorage(cloudConfig);
    cloudLastModified = Number(data.lastModified) || Date.now();
    cloudLastContent = JSON.stringify(parsedTasks, null, 2);
    hasConflict = false;
    lastConflictInfo = null;
    lastSavedTime = new Date().toTimeString().slice(0, 8);
    return { tasks: parsedTasks, fileName, lastModified: cloudLastModified };
  }

  async function connectCloudSync(url, token) {
    const cleanUrl = String(url || "").trim();
    const cleanToken = String(token || "").trim();
    if (!/^https:\/\/script\.google\.com\//i.test(cleanUrl)) {
      throw new Error("Google Apps Script のウェブアプリURL（https://script.google.com/...）を入力してください。");
    }
    if (!cleanToken) {
      throw new Error("合言葉（APIトークン）を入力してください。");
    }
    const result = await readTasksFromCloud({ url: cleanUrl, token: cleanToken, fileName: "todo_data.json" });
    fileHandle = null;
    pendingHandle = null;
    await clearHandleFromIDB();
    return {
      handle: { name: result.fileName },
      tasks: result.tasks,
    };
  }

  async function checkSavedCloudSync() {
    const saved = loadSavedCloudConfig();
    if (!saved) return { status: "none", tasks: null };
    cloudConfig = saved;
    try {
      const result = await readTasksFromCloud(saved);
      return { status: "connected", tasks: result.tasks, handle: { name: result.fileName } };
    } catch (err) {
      return { status: "offline", tasks: null, error: err };
    }
  }

  // --- File System Access API ---
  async function readTasksFromHandle(handle) {
    const file = await handle.getFile();
    const text = await file.text();
    let parsedTasks = [];
    if (text.trim() !== "") {
      const parsed = JSON.parse(text);
      if (!Array.isArray(parsed)) {
        throw new Error("JSON配列形式ではありません");
      }
      parsedTasks = parsed;
    }
    saveLocalTasks(parsedTasks);
    lastKnownModified = file.lastModified;
    lastKnownSize = file.size;
    lastKnownContent = text;
    hasConflict = false;
    lastConflictInfo = null;
    lastSavedTime = new Date().toTimeString().slice(0, 8);
    return parsedTasks;
  }

  async function checkExternalUpdate() {
    if (pendingWriteCount > 0 || hasConflict) {
      return { status: "skip" };
    }
    if (cloudConfig) {
      try {
        if (cloudLastModified !== null) {
          const meta = await fetchCloudJson(buildCloudGetUrl(cloudConfig.url, cloudConfig.token, "meta"), {
            method: "GET",
          });
          if (!meta || !meta.ok) return { status: "retry" };
          if (Number(meta.lastModified) === cloudLastModified) {
            return { status: "unchanged" };
          }
        }
        const prevContent = cloudLastContent;
        const result = await readTasksFromCloud(cloudConfig);
        if (prevContent !== null && cloudLastContent === prevContent) {
          return { status: "unchanged" };
        }
        return {
          status: "updated",
          handle: { name: result.fileName },
          tasks: result.tasks,
          lastModified: result.lastModified,
        };
      } catch (err) {
        return { status: "retry", error: err };
      }
    }
    if (!fileHandle) {
      return { status: "skip" };
    }
    try {
      const file = await fileHandle.getFile();
      if (
        lastKnownModified !== null &&
        file.lastModified === lastKnownModified &&
        file.size === lastKnownSize
      ) {
        return { status: "unchanged" };
      }
      const text = await file.text();
      if (lastKnownContent !== null && text === lastKnownContent) {
        // クラウド同期によるタイムスタンプ微調整のみの場合は静かにメタデータを追従
        lastKnownModified = file.lastModified;
        lastKnownSize = file.size;
        return { status: "unchanged" };
      }
      let parsedTasks = [];
      if (text.trim() !== "") {
        const parsed = JSON.parse(text);
        if (!Array.isArray(parsed)) {
          return { status: "retry" };
        }
        parsedTasks = parsed;
      }
      saveLocalTasks(parsedTasks);
      lastKnownModified = file.lastModified;
      lastKnownSize = file.size;
      lastKnownContent = text;
      hasConflict = false;
      lastConflictInfo = null;
      lastSavedTime = new Date().toTimeString().slice(0, 8);
      return {
        status: "updated",
        handle: fileHandle,
        tasks: parsedTasks,
        lastModified: file.lastModified,
      };
    } catch (err) {
      // クラウド同期の書き込み途中などで一時的に読めない・JSONパースできない場合は次回に回す
      return { status: "retry", error: err };
    }
  }

  async function checkSavedFileHandle() {
    if (!hasFSAPI) return { status: "unsupported", tasks: null };
    const saved = await loadHandleFromIDB();
    if (!saved) return { status: "none", tasks: null };
    try {
      const perm = await saved.queryPermission({ mode: "readwrite" });
      if (perm === "granted") {
        fileHandle = saved;
        const loaded = await readTasksFromHandle(fileHandle);
        return { status: "connected", tasks: loaded };
      } else {
        pendingHandle = saved;
        return { status: "pending", tasks: null };
      }
    } catch (e) {
      pendingHandle = null;
      return { status: "none", tasks: null };
    }
  }

  function queueFileWrite(tasks, onSaved, onError, onConflict, options = {}) {
    if (!fileHandle && !cloudConfig) return;
    const force = Boolean(options && options.force);
    pendingWriteCount++;
    const snapshot = JSON.stringify(tasks, null, 2);
    writeQueue = writeQueue.then(async () => {
      if (cloudConfig) {
        try {
          if (!force && hasConflict) {
            if (onConflict) {
              onConflict(lastConflictInfo || { fileName: cloudConfig.fileName, diskLastModified: null });
            }
            return;
          }
          const payload = {
            token: cloudConfig.token,
            action: "save",
            tasks: JSON.parse(snapshot),
            expectedLastModified: force ? 0 : cloudLastModified || 0,
            force,
          };
          const res = await fetchCloudJson(cloudConfig.url, {
            method: "POST",
            headers: { "Content-Type": "text/plain;charset=utf-8" },
            body: JSON.stringify(payload),
          });
          if (res && res.status === "conflict") {
            hasConflict = true;
            lastConflictInfo = {
              fileName: res.fileName || cloudConfig.fileName,
              diskLastModified: res.diskLastModified || null,
            };
            if (onConflict) onConflict(lastConflictInfo);
            return;
          }
          if (!res || !res.ok) {
            throw new Error((res && res.message) || "Googleドライブへの保存に失敗しました");
          }
          if (res.fileName && res.fileName !== cloudConfig.fileName) {
            cloudConfig.fileName = res.fileName;
            saveCloudConfigToStorage(cloudConfig);
          }
          cloudLastModified = Number(res.lastModified) || Date.now();
          cloudLastContent = snapshot;
          hasConflict = false;
          lastConflictInfo = null;
          lastSavedTime = new Date().toTimeString().slice(0, 8);
          if (onSaved) onSaved();
        } catch (err) {
          console.error("Cloud write failed:", err);
          if (onError) onError(err);
        } finally {
          pendingWriteCount = Math.max(0, pendingWriteCount - 1);
        }
        return;
      }

      if (!fileHandle) {
        pendingWriteCount = Math.max(0, pendingWriteCount - 1);
        return;
      }
      try {
        if (!force) {
          if (hasConflict) {
            if (onConflict) onConflict(lastConflictInfo || { fileName: fileHandle.name, diskLastModified: null });
            return;
          }
          if (lastKnownModified !== null) {
            const currentFile = await fileHandle.getFile();
            const metaChanged =
              currentFile.lastModified !== lastKnownModified ||
              currentFile.size !== lastKnownSize;
            if (metaChanged) {
              const diskText = await currentFile.text();
              if (lastKnownContent !== null && diskText === lastKnownContent) {
                lastKnownModified = currentFile.lastModified;
                lastKnownSize = currentFile.size;
              } else {
                hasConflict = true;
                lastConflictInfo = {
                  fileName: fileHandle.name,
                  diskLastModified: currentFile.lastModified,
                };
                if (onConflict) onConflict(lastConflictInfo);
                return;
              }
            }
          }
        }

        const writable = await fileHandle.createWritable();
        await writable.write(snapshot);
        await writable.close();
        try {
          const updatedFile = await fileHandle.getFile();
          lastKnownModified = updatedFile.lastModified;
          lastKnownSize = updatedFile.size;
        } catch (e) {
          lastKnownModified = Date.now();
          lastKnownSize = snapshot.length;
        }
        lastKnownContent = snapshot;
        hasConflict = false;
        lastConflictInfo = null;
        lastSavedTime = new Date().toTimeString().slice(0, 8);
        if (onSaved) onSaved();
      } catch (err) {
        console.error("File write failed:", err);
        if (onError) onError(err);
      } finally {
        pendingWriteCount = Math.max(0, pendingWriteCount - 1);
      }
    });
  }

  function forceOverwriteCurrentFile(tasks, onSaved, onError) {
    if (!fileHandle && !cloudConfig) return;
    hasConflict = false;
    lastConflictInfo = null;
    queueFileWrite(tasks, onSaved, onError, null, { force: true });
  }

  async function openExistingFile() {
    const [handle] = await window.showOpenFilePicker({
      types: [{ description: "JSON Data File", accept: { "application/json": [".json"] } }],
      multiple: false,
    });
    const loaded = await readTasksFromHandle(handle);
    cloudConfig = null;
    saveCloudConfigToStorage(null);
    fileHandle = handle;
    pendingHandle = null;
    await saveHandleToIDB(handle);
    return { handle, tasks: loaded };
  }

  async function createNewFile(tasks, onSaved, onError) {
    const handle = await window.showSaveFilePicker({
      suggestedName: "todo_data.json",
      types: [{ description: "JSON Data File", accept: { "application/json": [".json"] } }],
    });
    cloudConfig = null;
    saveCloudConfigToStorage(null);
    fileHandle = handle;
    pendingHandle = null;
    resetFileTracking();
    await saveHandleToIDB(handle);
    queueFileWrite(tasks, onSaved, onError, null, { force: true });
    return handle;
  }

  async function reconnectPendingFile() {
    if (!pendingHandle) return null;
    const perm = await pendingHandle.requestPermission({ mode: "readwrite" });
    if (perm !== "granted") {
      return { granted: false };
    }
    const loaded = await readTasksFromHandle(pendingHandle);
    cloudConfig = null;
    saveCloudConfigToStorage(null);
    fileHandle = pendingHandle;
    pendingHandle = null;
    return { granted: true, handle: fileHandle, tasks: loaded };
  }

  async function clearPendingFile() {
    pendingHandle = null;
    await clearHandleFromIDB();
  }

  async function reloadCurrentFile() {
    if (cloudConfig) {
      const result = await readTasksFromCloud(cloudConfig);
      return { handle: { name: result.fileName }, tasks: result.tasks };
    }
    if (!fileHandle) return null;
    const loaded = await readTasksFromHandle(fileHandle);
    return { handle: fileHandle, tasks: loaded };
  }

  async function disconnectFile() {
    fileHandle = null;
    pendingHandle = null;
    cloudConfig = null;
    saveCloudConfigToStorage(null);
    resetFileTracking();
    await clearHandleFromIDB();
  }

  function getSyncState() {
    const syncMode = fileHandle ? "file" : cloudConfig ? "cloud" : "none";
    return {
      hasFSAPI,
      syncMode,
      fileHandle,
      pendingHandle,
      cloudConfig,
      lastSavedTime,
      isWritingFile: pendingWriteCount > 0,
      hasConflict,
      lastConflictInfo,
    };
  }

  window.TodoStorage = {
    STORAGE_KEY,
    DEFAULT_CATEGORIES,
    hasFSAPI,
    loadLocalTasks,
    saveLocalTasks,
    isInitialized,
    markInitialized,
    checkSavedFileHandle,
    checkSavedCloudSync,
    connectCloudSync,
    loadSavedCloudConfig,
    checkExternalUpdate,
    queueFileWrite,
    forceOverwriteCurrentFile,
    openExistingFile,
    createNewFile,
    reconnectPendingFile,
    clearPendingFile,
    reloadCurrentFile,
    disconnectFile,
    getSyncState,
  };
})();
