(() => {
  "use strict";

  const STORAGE_KEY = "todo_manager_browser_v1";
  const IDB_NAME = "TodoManagerFSDB";
  const IDB_STORE = "handles";
  const IDB_KEY = "lastFileHandle";
  const DEFAULT_CATEGORIES = ["一般", "仕事", "プライベート", "学習", "買い物"];

  const hasFSAPI =
    typeof window.showOpenFilePicker === "function" &&
    typeof window.showSaveFilePicker === "function";

  let fileHandle = null;
  let pendingHandle = null;
  let lastSavedTime = "";
  let writeQueue = Promise.resolve();
  let isWritingFile = false;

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
    lastSavedTime = new Date().toTimeString().slice(0, 8);
    return parsedTasks;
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

  function queueFileWrite(tasks, onSaved, onError) {
    if (!fileHandle) return;
    isWritingFile = true;
    const snapshot = JSON.stringify(tasks, null, 2);
    writeQueue = writeQueue.then(async () => {
      if (!fileHandle) return;
      try {
        const writable = await fileHandle.createWritable();
        await writable.write(snapshot);
        await writable.close();
        lastSavedTime = new Date().toTimeString().slice(0, 8);
        if (onSaved) onSaved();
      } catch (err) {
        console.error("File write failed:", err);
        if (onError) onError(err);
      } finally {
        isWritingFile = false;
      }
    });
  }

  async function openExistingFile() {
    const [handle] = await window.showOpenFilePicker({
      types: [{ description: "JSON Data File", accept: { "application/json": [".json"] } }],
      multiple: false,
    });
    const loaded = await readTasksFromHandle(handle);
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
    fileHandle = handle;
    pendingHandle = null;
    await saveHandleToIDB(handle);
    queueFileWrite(tasks, onSaved, onError);
    return handle;
  }

  async function reconnectPendingFile() {
    if (!pendingHandle) return null;
    const perm = await pendingHandle.requestPermission({ mode: "readwrite" });
    if (perm !== "granted") {
      return { granted: false };
    }
    const loaded = await readTasksFromHandle(pendingHandle);
    fileHandle = pendingHandle;
    pendingHandle = null;
    return { granted: true, handle: fileHandle, tasks: loaded };
  }

  async function clearPendingFile() {
    pendingHandle = null;
    await clearHandleFromIDB();
  }

  async function reloadCurrentFile() {
    if (!fileHandle) return null;
    const loaded = await readTasksFromHandle(fileHandle);
    return { handle: fileHandle, tasks: loaded };
  }

  async function disconnectFile() {
    fileHandle = null;
    pendingHandle = null;
    await clearHandleFromIDB();
  }

  function getSyncState() {
    return {
      hasFSAPI,
      fileHandle,
      pendingHandle,
      lastSavedTime,
      isWritingFile,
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
    queueFileWrite,
    openExistingFile,
    createNewFile,
    reconnectPendingFile,
    clearPendingFile,
    reloadCurrentFile,
    disconnectFile,
    getSyncState,
  };
})();
