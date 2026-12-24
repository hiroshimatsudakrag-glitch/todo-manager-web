(() => {
  "use strict";

  const U = window.TodoUtils;
  const S = window.TodoStorage;
  const VIEW_STORAGE_KEY = S.STORAGE_KEY + "_view";
  const SORT_STORAGE_KEY = S.STORAGE_KEY + "_sort";
  const VALID_SORT_MODES = ["manual", "dueDate", "priority", "duration", "createdDesc", "createdAsc"];
  const PRIO_WEIGHT = { "高": 1, "中": 2, "低": 3 };
  const COMPLETE_FADE_MS = 300;
  const COMPLETE_DELAY_MS = 560;
  const EXTERNAL_CHECK_COOLDOWN_MS = 2000;
  const EXTERNAL_POLL_INTERVAL_MS = 30000;

  let tasks = [];
  let selectedTaskId = null;
  let editingTaskId = null;
  let currentView = "list"; // "list" | "today" | "week"
  let dayOffset = 0;
  let weekOffset = 0;
  let weekShowCompleted = true;
  let todayShowUndated = false;
  let draggedTaskId = null;
  let dragSourceContext = null; // "list" | "today" | "week"
  let dragSourceGroup = null;
  let pendingCompleteTimers = new Map();
  let lastUndoAction = null;
  let recentlyArrivedTaskId = null;
  let lastExternalCheckAt = 0;
  let isCheckingExternalUpdate = false;
  let externalCheckTimerId = null;

  // DOM要素
  const el = {
    syncBar: document.getElementById("syncBar"),
    syncStatusText: document.getElementById("syncStatusText"),
    btnResolveConflict: document.getElementById("btnResolveConflict"),
    btnReconnect: document.getElementById("btnReconnect"),
    btnOpenFile: document.getElementById("btnOpenFile"),
    btnCreateFile: document.getElementById("btnCreateFile"),
    btnCloudSync: document.getElementById("btnCloudSync"),
    btnReloadFile: document.getElementById("btnReloadFile"),
    btnDisconnectFile: document.getElementById("btnDisconnectFile"),
    viewTabs: document.querySelectorAll(".view-tab"),
    todayTabBadge: document.getElementById("todayTabBadge"),
    viewContextHint: document.getElementById("viewContextHint"),
    searchInput: document.getElementById("searchInput"),
    filterStatusGroup: document.getElementById("filterStatusGroup"),
    filterStatus: document.getElementById("filterStatus"),
    filterCategory: document.getElementById("filterCategory"),
    filterPriority: document.getElementById("filterPriority"),
    sortByGroup: document.getElementById("sortByGroup"),
    sortBy: document.getElementById("sortBy"),
    btnCleanup: document.getElementById("btnCleanup"),
    cleanupBadge: document.getElementById("cleanupBadge"),
    tableWrap: document.getElementById("tableWrap"),
    taskTable: document.getElementById("taskTable"),
    archiveBanner: document.getElementById("archiveBanner"),
    archiveBannerCount: document.getElementById("archiveBannerCount"),
    btnRestoreSelected: document.getElementById("btnRestoreSelected"),
    btnPurgeArchivedBanner: document.getElementById("btnPurgeArchivedBanner"),
    btnExitArchive: document.getElementById("btnExitArchive"),
    tbody: document.getElementById("taskTableBody"),
    emptyState: document.getElementById("emptyState"),
    todayWrap: document.getElementById("todayWrap"),
    weekWrap: document.getElementById("weekWrap"),
    displayCount: document.getElementById("displayCount"),
    progressFill: document.getElementById("progressFill"),
    statsSummary: document.getElementById("statsSummary"),
    statsDuration: document.getElementById("statsDuration"),
    statsOverdue: document.getElementById("statsOverdue"),
    statsArchived: document.getElementById("statsArchived"),
    // タスク追加・編集モーダル
    modalBackdrop: document.getElementById("taskModalBackdrop"),
    modalTitle: document.getElementById("modalTitle"),
    taskForm: document.getElementById("taskForm"),
    inputTitle: document.getElementById("inputTitle"),
    inputCategory: document.getElementById("inputCategory"),
    categorySuggestions: document.getElementById("categorySuggestions"),
    inputPriority: document.getElementById("inputPriority"),
    inputDueDate: document.getElementById("inputDueDate"),
    inputDuration: document.getElementById("inputDuration"),
    inputIsRoutine: document.getElementById("inputIsRoutine"),
    routineSettings: document.getElementById("routineSettings"),
    inputRoutineVal: document.getElementById("inputRoutineVal"),
    inputRoutineUnit: document.getElementById("inputRoutineUnit"),
    inputDesc: document.getElementById("inputDesc"),
    btnSaveModal: document.getElementById("btnSaveModal"),
    // 完了整理モーダル
    cleanupModalBackdrop: document.getElementById("cleanupModalBackdrop"),
    cleanupOlderDays: document.getElementById("cleanupOlderDays"),
    cleanupCountAll: document.getElementById("cleanupCountAll"),
    cleanupCountOlder: document.getElementById("cleanupCountOlder"),
    cleanupCountRoutine: document.getElementById("cleanupCountRoutine"),
    cleanupMatchSummary: document.getElementById("cleanupMatchSummary"),
    btnBulkArchive: document.getElementById("btnBulkArchive"),
    btnBulkDelete: document.getElementById("btnBulkDelete"),
    archivedSummaryText: document.getElementById("archivedSummaryText"),
    btnViewArchived: document.getElementById("btnViewArchived"),
    btnExportArchived: document.getElementById("btnExportArchived"),
    btnPurgeArchived: document.getElementById("btnPurgeArchived"),
    // 競合解決モーダル
    conflictModalBackdrop: document.getElementById("conflictModalBackdrop"),
    conflictFileName: document.getElementById("conflictFileName"),
    conflictDiskTime: document.getElementById("conflictDiskTime"),
    btnConflictClose: document.getElementById("btnConflictClose"),
    btnConflictCancel: document.getElementById("btnConflictCancel"),
    btnConflictReload: document.getElementById("btnConflictReload"),
    btnConflictBackup: document.getElementById("btnConflictBackup"),
    btnConflictOverwrite: document.getElementById("btnConflictOverwrite"),
    // クラウド同期設定モーダル
    cloudModalBackdrop: document.getElementById("cloudModalBackdrop"),
    cloudSyncForm: document.getElementById("cloudSyncForm"),
    inputCloudUrl: document.getElementById("inputCloudUrl"),
    inputCloudToken: document.getElementById("inputCloudToken"),
    btnToggleCloudToken: document.getElementById("btnToggleCloudToken"),
    cloudErrorMsg: document.getElementById("cloudErrorMsg"),
    btnCloudClose: document.getElementById("btnCloudClose"),
    btnCloudCancel: document.getElementById("btnCloudCancel"),
    btnCloudConnect: document.getElementById("btnCloudConnect"),
    btnCloudDisconnectModal: document.getElementById("btnCloudDisconnectModal"),
    importFileInput: document.getElementById("importFileInput"),
    toastContainer: document.getElementById("toastContainer"),
  };

  function isArchived(task) {
    return Boolean(task && task.isArchived);
  }

  function loadSavedView() {
    try {
      const saved = localStorage.getItem(VIEW_STORAGE_KEY);
      if (saved === "list" || saved === "today" || saved === "week") {
        return saved;
      }
    } catch (e) {
      // ignore
    }
    return "list";
  }

  function saveCurrentView(view) {
    try {
      localStorage.setItem(VIEW_STORAGE_KEY, view);
    } catch (e) {
      // ignore
    }
  }

  function loadSavedSort() {
    try {
      const saved = localStorage.getItem(SORT_STORAGE_KEY);
      if (VALID_SORT_MODES.includes(saved)) {
        return saved;
      }
    } catch (e) {
      // ignore
    }
    return "dueDate";
  }

  function saveCurrentSort(sort) {
    try {
      if (VALID_SORT_MODES.includes(sort)) {
        localStorage.setItem(SORT_STORAGE_KEY, sort);
      }
    } catch (e) {
      // ignore
    }
  }

  function getActiveViewElement() {
    if (currentView === "today") return el.todayWrap;
    if (currentView === "week") return el.weekWrap;
    return el.tableWrap;
  }

  function focusActiveView() {
    const target = getActiveViewElement();
    if (target) target.focus({ preventScroll: true });
  }

  function findTaskElement(taskId) {
    const container = getActiveViewElement();
    if (!container || !taskId) return null;
    const nodes = container.querySelectorAll("[data-id]");
    for (const node of nodes) {
      if (node.dataset && node.dataset.id === taskId) {
        return node;
      }
    }
    return null;
  }

  function cancelCompleteTimer(taskId) {
    const entry = pendingCompleteTimers.get(taskId);
    if (!entry) return false;
    clearTimeout(entry.fadeTimer);
    clearTimeout(entry.renderTimer);
    pendingCompleteTimers.delete(taskId);
    return true;
  }

  function flushPendingCompletes() {
    if (pendingCompleteTimers.size === 0) return false;
    pendingCompleteTimers.forEach(entry => {
      clearTimeout(entry.fadeTimer);
      clearTimeout(entry.renderTimer);
    });
    pendingCompleteTimers.clear();
    return true;
  }

  // 初期化
  async function init() {
    currentView = loadSavedView();
    el.sortBy.value = loadSavedSort();
    tasks = S.loadLocalTasks();
    if (tasks.length === 0 && !S.isInitialized()) {
      seedInitialSample();
      S.markInitialized();
    }
    bindEvents();
    refreshCategoryOptions();
    syncViewTabsUI();
    render();

    const fsResult = await S.checkSavedFileHandle();
    if (fsResult.status === "connected" && Array.isArray(fsResult.tasks)) {
      tasks = fsResult.tasks;
      refreshCategoryOptions();
      render();
    } else if (fsResult.status !== "pending") {
      const cloudResult = await S.checkSavedCloudSync();
      if (cloudResult.status === "connected" && Array.isArray(cloudResult.tasks)) {
        tasks = cloudResult.tasks;
        refreshCategoryOptions();
        render();
      } else if (cloudResult.status === "offline") {
        showToast("ℹ️ オフラインのためブラウザ内のキャッシュを表示中（復帰後に自動同期します）");
      }
    }
    updateSyncUI();
    startExternalUpdateWatcher();
    focusActiveView();
  }

  function seedInitialSample() {
    const today = U.formatDate(new Date());
    tasks = [
      {
        id: U.generateId(),
        title: "朝のメールチェック＆返信",
        description: "ルーチンタスクの例です。完了すると次回分（翌営業日）が自動生成されます。",
        category: "仕事",
        priority: "中",
        dueDate: today,
        duration: 15,
        isRoutine: true,
        routineVal: 1,
        routineUnit: "weekdays",
        routineBasis: "due",
        nextGenerated: false,
        isCompleted: false,
        isArchived: false,
        createdAt: new Date().toISOString(),
        completedAt: "",
        archivedAt: "",
      },
      {
        id: U.generateId(),
        title: "週次レポートの提出",
        description: "毎週金曜日の定例レポート",
        category: "仕事",
        priority: "高",
        dueDate: U.addDaysStr(today, 3),
        duration: 45,
        isRoutine: true,
        routineVal: 1,
        routineUnit: "weeks",
        routineBasis: "due",
        nextGenerated: false,
        isCompleted: false,
        isArchived: false,
        createdAt: new Date().toISOString(),
        completedAt: "",
        archivedAt: "",
      },
    ];
    persistTasks();
  }

  function persistTasks() {
    S.saveLocalTasks(tasks);
    S.queueFileWrite(
      tasks,
      () => updateSyncUI(),
      () => showToast("⚠️ ファイルへの自動保存に失敗しました（ブラウザ内には保存済み）"),
      (info) => handleSyncConflict(info)
    );
  }

  // --- ビュー切替 ---
  function setView(view) {
    if (!["list", "today", "week"].includes(view)) return;
    currentView = view;
    saveCurrentView(view);
    syncViewTabsUI();
    render();
    focusActiveView();
  }

  function syncViewTabsUI() {
    el.viewTabs.forEach(tab => {
      const active = tab.dataset.view === currentView;
      tab.classList.toggle("active", active);
      tab.setAttribute("aria-selected", active ? "true" : "false");
    });

    const isList = currentView === "list";
    el.tableWrap.style.display = isList ? "block" : "none";
    el.todayWrap.style.display = currentView === "today" ? "flex" : "none";
    el.weekWrap.style.display = currentView === "week" ? "flex" : "none";

    // 今日ビュー・週次カレンダーでは状態/並び替えセレクトを隠して絞り込みを明快に
    el.filterStatusGroup.style.display = isList ? "flex" : "none";
    el.sortByGroup.style.display = isList ? "flex" : "none";

    if (currentView === "today") {
      el.viewContextHint.textContent =
        el.sortBy.value === "manual"
          ? "手動順を反映中（←→で日付移動 / ドラッグ＆ドロップや Alt+↑↓ で並び替え可）"
          : "日次ビュー（←→で前日・翌日へ移動 / 今日へ・明日へボタンやドラッグで日程調整可）";
    } else if (currentView === "week") {
      el.viewContextHint.textContent =
        "別の日へドラッグで期限変更 / 同じ列内でドラッグして並び替えできます";
    } else if (el.filterStatus.value === "archived") {
      el.viewContextHint.textContent = "";
    } else if (el.sortBy.value === "manual") {
      el.viewContextHint.textContent =
        "手動順で表示中（行をドラッグ＆ドロップまたは Alt+↑↓ で並び替えできます）";
    } else {
      el.viewContextHint.textContent =
        "行をドラッグ＆ドロップまたは Alt+↑↓ で手動並び替えできます";
    }
  }

  // --- ローカルファイル連携UIアクション ---
  async function handleConnectOpenFile() {
    if (!S.hasFSAPI) {
      showToast("ℹ️ このブラウザ環境は直接同期に非対応のため、通常読込を行います");
      el.importFileInput.click();
      return;
    }
    try {
      const { handle, tasks: loaded } = await S.openExistingFile();
      tasks = loaded;
      lastUndoAction = null;
      refreshCategoryOptions();
      render();
      updateSyncUI();
      showToast(`📂 「${handle.name}」から ${tasks.length} 件読み込みました`);
    } catch (err) {
      if (err.name === "AbortError") return;
      if (err.name === "SecurityError" || err.name === "NotAllowedError") {
        showToast("ℹ️ セキュリティ制限により直接同期できないため、通常読込を行います");
        el.importFileInput.click();
      } else {
        alert("ファイルの読み込みに失敗しました: " + err.message);
      }
    }
  }

  async function handleConnectCreateFile() {
    if (!S.hasFSAPI) {
      showToast("ℹ️ 直接作成非対応のため、ファイルとしてダウンロード保存します");
      exportBackup();
      return;
    }
    try {
      const handle = await S.createNewFile(
        tasks,
        () => updateSyncUI(),
        () => showToast("⚠️ ファイルへの自動保存に失敗しました（ブラウザ内には保存済み）")
      );
      updateSyncUI();
      showToast(`🆕 「${handle.name}」を作成し、自動保存を開始しました`);
    } catch (err) {
      if (err.name === "AbortError") return;
      if (err.name === "SecurityError" || err.name === "NotAllowedError") {
        showToast("ℹ️ セキュリティ制限により直接保存できないため、ダウンロード保存を行います");
        exportBackup();
      } else {
        alert("ファイルの作成に失敗しました: " + err.message);
      }
    }
  }

  async function handleReconnectLastFile() {
    try {
      const result = await S.reconnectPendingFile();
      if (!result) return;
      if (!result.granted) {
        alert("ファイルへの読み書き権限が許可されませんでした。");
        return;
      }
      tasks = result.tasks;
      lastUndoAction = null;
      refreshCategoryOptions();
      render();
      updateSyncUI();
      showToast(`📂 「${result.handle.name}」から ${tasks.length} 件読み込みました`);
    } catch (err) {
      alert("再接続に失敗しました。もう一度「データファイルを開く」から選択してください。");
      await S.clearPendingFile();
      updateSyncUI();
    }
  }

  async function handleReloadFile() {
    try {
      const result = await S.reloadCurrentFile();
      if (!result) return;
      tasks = result.tasks;
      lastUndoAction = null;
      refreshCategoryOptions();
      render();
      updateSyncUI();
      showToast(`📂 「${result.handle.name}」から ${tasks.length} 件読み込みました`);
    } catch (err) {
      alert("ファイルの再読み込みに失敗しました: " + err.message);
    }
  }

  async function handleDisconnectFile() {
    const wasCloud = S.getSyncState().syncMode === "cloud";
    await S.disconnectFile();
    closeConflictModal();
    closeCloudModal();
    updateSyncUI();
    showToast(
      wasCloud
        ? "🔌 クラウド同期を解除しました（今後はブラウザ内にのみ保存されます）"
        : "🔌 ファイル連携を解除しました（今後はブラウザ内にのみ保存されます）"
    );
  }

  function openCloudModal() {
    const saved = S.loadSavedCloudConfig();
    el.inputCloudUrl.value = saved ? saved.url : "";
    el.inputCloudToken.value = saved ? saved.token : "";
    el.inputCloudToken.type = "password";
    el.btnToggleCloudToken.textContent = "表示";
    el.cloudErrorMsg.style.display = "none";
    el.cloudErrorMsg.textContent = "";
    el.btnCloudConnect.disabled = false;
    el.btnCloudConnect.textContent = "🔗 接続して同期開始";
    el.btnCloudDisconnectModal.style.display = S.getSyncState().syncMode === "cloud" ? "inline-flex" : "none";
    el.cloudModalBackdrop.classList.add("open");
    setTimeout(() => {
      if (!el.inputCloudUrl.value) el.inputCloudUrl.focus();
      else el.inputCloudToken.focus();
    }, 30);
  }

  function closeCloudModal() {
    if (!el.cloudModalBackdrop.classList.contains("open")) return;
    el.cloudModalBackdrop.classList.remove("open");
    focusActiveView();
  }

  async function handleCloudConnectSubmit(e) {
    if (e) e.preventDefault();
    const url = el.inputCloudUrl.value.trim();
    const token = el.inputCloudToken.value.trim();
    el.cloudErrorMsg.style.display = "none";
    el.cloudErrorMsg.textContent = "";
    el.btnCloudConnect.disabled = true;
    el.btnCloudConnect.textContent = "⏳ 接続確認中...";

    try {
      const result = await S.connectCloudSync(url, token);
      tasks = result.tasks;
      lastUndoAction = null;
      refreshCategoryOptions();
      render();
      updateSyncUI();
      closeCloudModal();
      showToast(`☁️ Googleドライブの「${result.handle.name}」と同期開始（${tasks.length} 件）`);
    } catch (err) {
      el.cloudErrorMsg.textContent = "⚠️ " + (err && err.message ? err.message : "接続に失敗しました");
      el.cloudErrorMsg.style.display = "block";
    } finally {
      el.btnCloudConnect.disabled = false;
      el.btnCloudConnect.textContent = "🔗 接続して同期開始";
    }
  }

  function formatDiskModifiedTime(ms) {
    if (!ms || !Number.isFinite(ms)) return "";
    const d = new Date(ms);
    if (Number.isNaN(d.getTime())) return "";
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  }

  function openConflictModal(info) {
    const syncState = S.getSyncState();
    const conflictInfo = info || syncState.lastConflictInfo || {};
    const fileName =
      conflictInfo.fileName ||
      (syncState.fileHandle
        ? syncState.fileHandle.name
        : syncState.cloudConfig
          ? syncState.cloudConfig.fileName
          : "todo_data.json");
    el.conflictFileName.textContent = fileName;
    const formattedTime = formatDiskModifiedTime(conflictInfo.diskLastModified);
    el.conflictDiskTime.textContent = formattedTime
      ? `ディスク上の最終更新日時: ${formattedTime}`
      : "";
    el.conflictModalBackdrop.classList.add("open");
  }

  function closeConflictModal() {
    if (!el.conflictModalBackdrop.classList.contains("open")) return;
    el.conflictModalBackdrop.classList.remove("open");
    focusActiveView();
  }

  function handleSyncConflict(info) {
    updateSyncUI();
    if (!el.conflictModalBackdrop.classList.contains("open")) {
      openConflictModal(info);
    }
  }

  async function handleConflictReload() {
    try {
      const result = await S.reloadCurrentFile();
      if (!result) return;
      tasks = result.tasks;
      lastUndoAction = null;
      refreshCategoryOptions();
      render();
      updateSyncUI();
      closeConflictModal();
      showToast(`🔄 「${result.handle.name}」の最新データ（${tasks.length} 件）を読み込みました`);
    } catch (err) {
      alert("最新データの読み込みに失敗しました: " + err.message);
    }
  }

  function handleConflictOverwrite() {
    if (!confirm("ファイル上の他端末での変更を破棄し、このPCの現在のタスク一覧で上書きしますか？")) {
      return;
    }
    S.forceOverwriteCurrentFile(
      tasks,
      () => {
        updateSyncUI();
        closeConflictModal();
        showToast("⬆ このPCの内容でファイルを上書き保存しました");
      },
      () => {
        showToast("⚠️ ファイルへの上書き保存に失敗しました");
      }
    );
  }

  function canAutoReloadExternalUpdate() {
    if (document.visibilityState !== "visible") return false;
    if (draggedTaskId) return false;
    if (el.modalBackdrop.classList.contains("open")) return false;
    if (el.cleanupModalBackdrop.classList.contains("open")) return false;
    if (el.conflictModalBackdrop.classList.contains("open")) return false;
    if (el.cloudModalBackdrop.classList.contains("open")) return false;
    return true;
  }

  async function checkAndApplyExternalUpdate(force = false) {
    if (isCheckingExternalUpdate) return;
    const syncState = S.getSyncState();
    if (syncState.syncMode === "none" || syncState.hasConflict || syncState.isWritingFile) return;
    if (!canAutoReloadExternalUpdate()) return;

    const now = Date.now();
    if (!force && now - lastExternalCheckAt < EXTERNAL_CHECK_COOLDOWN_MS) return;

    isCheckingExternalUpdate = true;
    lastExternalCheckAt = now;
    try {
      const result = await S.checkExternalUpdate();
      if (result.status === "updated" && Array.isArray(result.tasks)) {
        tasks = result.tasks;
        lastUndoAction = null;
        refreshCategoryOptions();
        render();
        updateSyncUI();
        showToast(`🔄 他端末での更新を検知し、「${result.handle.name}」を再読み込みしました`);
      }
    } finally {
      isCheckingExternalUpdate = false;
    }
  }

  function startExternalUpdateWatcher() {
    if (externalCheckTimerId !== null) return;
    externalCheckTimerId = setInterval(() => {
      checkAndApplyExternalUpdate(false);
    }, EXTERNAL_POLL_INTERVAL_MS);
  }

  function updateSyncUI() {
    const { hasFSAPI, syncMode, fileHandle, pendingHandle, cloudConfig, lastSavedTime, hasConflict } = S.getSyncState();
    el.syncBar.classList.remove("is-connected", "is-cloud", "is-pending", "is-conflict");
    el.btnCloudSync.classList.remove("btn-cloud-primary");
    el.btnResolveConflict.style.display = "none";
    el.btnReconnect.style.display = "none";
    el.btnReloadFile.style.display = "none";
    el.btnDisconnectFile.style.display = "none";
    el.btnOpenFile.style.display = "inline-flex";
    el.btnCreateFile.style.display = "inline-flex";
    el.btnCloudSync.style.display = "inline-flex";

    const activeName = fileHandle
      ? fileHandle.name
      : cloudConfig
        ? cloudConfig.fileName || "todo_data.json"
        : "todo_data.json";

    if (syncMode !== "none" && hasConflict) {
      el.syncBar.classList.add("is-conflict");
      el.syncStatusText.textContent = `同期競合: 「${activeName}」が他端末で更新されたため自動保存を一時停止中`;
      el.btnResolveConflict.style.display = "inline-flex";
      el.btnReloadFile.style.display = "inline-flex";
      el.btnDisconnectFile.style.display = "inline-flex";
      el.btnOpenFile.style.display = "none";
      el.btnCreateFile.style.display = "none";
      el.btnCloudSync.style.display = "none";
    } else if (syncMode === "cloud" && cloudConfig) {
      el.syncBar.classList.add("is-cloud");
      const timeInfo = lastSavedTime ? `（最終同期: ${lastSavedTime}）` : "";
      el.syncStatusText.textContent = `☁️ Googleドライブ自動同期中: 「${activeName}」 ${timeInfo}`;
      el.btnCloudSync.textContent = "⚙ クラウド設定";
      el.btnOpenFile.style.display = "none";
      el.btnCreateFile.style.display = "none";
      el.btnReloadFile.style.display = "inline-flex";
      el.btnDisconnectFile.style.display = "inline-flex";
    } else if (syncMode === "file" && fileHandle) {
      el.syncBar.classList.add("is-connected");
      const timeInfo = lastSavedTime ? `（最終同期: ${lastSavedTime}）` : "";
      el.syncStatusText.textContent = `自動同期中: 「${fileHandle.name}」 に直接保存されます ${timeInfo}`;
      el.btnOpenFile.textContent = "📂 別ファイルへ変更";
      el.btnCreateFile.style.display = "none";
      el.btnCloudSync.style.display = "none";
      el.btnReloadFile.style.display = "inline-flex";
      el.btnDisconnectFile.style.display = "inline-flex";
    } else if (pendingHandle) {
      el.syncBar.classList.add("is-pending");
      el.syncStatusText.textContent = `前回のデータファイル「${pendingHandle.name}」が見つかりました（クリックで再接続して同期再開）`;
      el.btnReconnect.textContent = `⚡ 「${pendingHandle.name}」と再接続`;
      el.btnReconnect.style.display = "inline-flex";
      el.btnOpenFile.textContent = "📂 別ファイルを開く";
      el.btnCloudSync.textContent = "☁️ クラウド同期";
    } else {
      if (!hasFSAPI) {
        el.syncStatusText.textContent = "保存先: ブラウザ内部（iPhone等でGoogleドライブと自動同期するには「☁️ クラウド同期」を設定してください）";
        el.btnCloudSync.textContent = "☁️ クラウド同期を設定";
        el.btnCloudSync.classList.add("btn-cloud-primary");
        el.btnOpenFile.style.display = "none";
        el.btnCreateFile.style.display = "none";
      } else {
        el.syncStatusText.textContent = "保存先: ブラウザ内部（PCのファイル直接同期、または iPhone対応のクラウド同期を選択できます）";
        el.btnOpenFile.textContent = "📂 データファイルを開く (自動同期)";
        el.btnCreateFile.textContent = "🆕 新規データファイル作成";
        el.btnCloudSync.textContent = "☁️ クラウド同期 (iPhone対応)";
      }
    }
  }

  // --- カテゴリ・フィルタ・ソート ---
  function refreshCategoryOptions() {
    const cats = new Set(S.DEFAULT_CATEGORIES);
    tasks.forEach(t => {
      if (t.category && t.category.trim()) cats.add(t.category.trim());
    });
    const sorted = Array.from(cats).sort((a, b) => a.localeCompare(b, "ja"));

    const currentFilter = el.filterCategory.value;
    el.filterCategory.innerHTML =
      `<option value="all">すべて</option>` +
      sorted.map(c => `<option value="${U.escapeHtml(c)}">${U.escapeHtml(c)}</option>`).join("");
    if (sorted.includes(currentFilter)) {
      el.filterCategory.value = currentFilter;
    }

    el.categorySuggestions.innerHTML = sorted
      .map(c => `<option value="${U.escapeHtml(c)}"></option>`)
      .join("");
  }

  function matchesCommonFilters(t) {
    const search = el.searchInput.value.trim().toLowerCase();
    const cat = el.filterCategory.value;
    const prio = el.filterPriority.value;

    if (cat !== "all" && (t.category || "一般") !== cat) return false;
    if (prio !== "all" && t.priority !== prio) return false;
    if (search) {
      const hay = `${t.title || ""} ${t.description || ""} ${t.category || ""}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  }

  function hasManualOrder(t) {
    return Boolean(t) && typeof t.order === "number" && Number.isFinite(t.order);
  }

  function compareDefaultDueOrder(a, b) {
    if (a.isCompleted !== b.isCompleted) return a.isCompleted ? 1 : -1;
    const da = a.dueDate || "9999-99-99";
    const db = b.dueDate || "9999-99-99";
    if (da !== db) return da.localeCompare(db);
    const pa = PRIO_WEIGHT[a.priority] || 9;
    const pb = PRIO_WEIGHT[b.priority] || 9;
    if (pa !== pb) return pa - pb;
    return (b.createdAt || "").localeCompare(a.createdAt || "");
  }

  function compareManualOrder(a, b) {
    const ha = hasManualOrder(a);
    const hb = hasManualOrder(b);
    if (ha && hb && a.order !== b.order) return a.order - b.order;
    if (ha !== hb) return ha ? -1 : 1;
    return compareDefaultDueOrder(a, b);
  }

  function compareTasksBySort(a, b, sort, isArchive = false) {
    if (isArchive && sort === "dueDate") {
      const aa = a.archivedAt || a.completedAt || a.createdAt || "";
      const ab = b.archivedAt || b.completedAt || b.createdAt || "";
      return ab.localeCompare(aa);
    }
    if (sort === "manual") {
      return compareManualOrder(a, b);
    }
    if (sort === "dueDate") {
      return compareDefaultDueOrder(a, b);
    }
    if (sort === "priority") {
      const pa = PRIO_WEIGHT[a.priority] || 9;
      const pb = PRIO_WEIGHT[b.priority] || 9;
      if (pa !== pb) return pa - pb;
      return (a.dueDate || "9999-99-99").localeCompare(b.dueDate || "9999-99-99");
    }
    if (sort === "duration") {
      return (b.duration || 0) - (a.duration || 0);
    }
    if (sort === "createdAsc") {
      return (a.createdAt || "").localeCompare(b.createdAt || "");
    }
    return (b.createdAt || "").localeCompare(a.createdAt || "");
  }

  function getAllActiveTasksOrdered() {
    const sort = el.sortBy.value;
    return tasks
      .filter(t => !isArchived(t))
      .sort((a, b) => compareTasksBySort(a, b, sort, false));
  }

  function assignOrderForNewTask(newTask) {
    const activeOthers = tasks.filter(t => !isArchived(t) && t.id !== newTask.id);
    if (!activeOthers.some(hasManualOrder)) return;
    const ordered = activeOthers.slice().sort(compareManualOrder);
    let insertIdx = 0;
    for (let i = ordered.length - 1; i >= 0; i--) {
      if (!ordered[i].isCompleted) {
        insertIdx = i + 1;
        break;
      }
    }
    ordered.splice(insertIdx, 0, newTask);
    ordered.forEach((t, idx) => {
      t.order = idx;
    });
  }

  function sortByPriorityAndDue(a, b) {
    if (a.isCompleted !== b.isCompleted) return a.isCompleted ? 1 : -1;
    const pa = PRIO_WEIGHT[a.priority] || 9;
    const pb = PRIO_WEIGHT[b.priority] || 9;
    if (pa !== pb) return pa - pb;
    const da = a.dueDate || "9999-99-99";
    const db = b.dueDate || "9999-99-99";
    if (da !== db) return da.localeCompare(db);
    return (b.createdAt || "").localeCompare(a.createdAt || "");
  }

  function getFilteredTasks() {
    const status = el.filterStatus.value;
    const sort = el.sortBy.value;
    const todayStr = U.formatDate(new Date());

    const list = tasks.filter(t => {
      if (status === "archived") {
        if (!isArchived(t)) return false;
      } else {
        if (isArchived(t)) return false;
        if (status === "pending" && t.isCompleted) return false;
        if (status === "completed" && !t.isCompleted) return false;
        if (status === "overdue" && (t.isCompleted || !t.dueDate || t.dueDate >= todayStr)) return false;
        if (status === "routine" && !t.isRoutine) return false;
      }
      return matchesCommonFilters(t);
    });

    list.sort((a, b) => compareTasksBySort(a, b, sort, status === "archived"));

    return list;
  }

  function getDailyTargetDateStr() {
    return U.addDaysStr(U.formatDate(new Date()), dayOffset);
  }

  function getDayOffsetLabel(offset) {
    if (offset === 0) return "今日";
    if (offset === 1) return "明日";
    if (offset === -1) return "昨日";
    if (offset > 1) return `${offset}日後`;
    return `${Math.abs(offset)}日前`;
  }

  function getTodayBuckets() {
    const todayStr = U.formatDate(new Date());
    const tomorrowStr = U.addDaysStr(todayStr, 1);
    const targetDateStr = U.addDaysStr(todayStr, dayOffset);
    const isToday = dayOffset === 0;
    const isPast = dayOffset < 0;
    const isFuture = dayOffset > 0;
    const isManual = el.sortBy.value === "manual";
    const pool = tasks.filter(t => !isArchived(t) && matchesCommonFilters(t));

    // 期限超過セクションは「今日」を表示しているときのみ上部表示
    const overdue = isToday
      ? pool
          .filter(t => !t.isCompleted && t.dueDate && t.dueDate < todayStr)
          .sort(
            isManual
              ? compareManualOrder
              : (a, b) => {
                  if (a.dueDate !== b.dueDate) return a.dueDate.localeCompare(b.dueDate);
                  return sortByPriorityAndDue(a, b);
                }
          )
      : [];

    const dayPending = pool
      .filter(t => !t.isCompleted && t.dueDate === targetDateStr)
      .sort(isManual ? compareManualOrder : sortByPriorityAndDue);

    const dayCompleted = pool
      .filter(t => t.isCompleted && (t.dueDate === targetDateStr || U.isSameLocalDate(t.completedAt, targetDateStr)))
      .sort((a, b) => (b.completedAt || "").localeCompare(a.completedAt || ""));

    const undated = pool
      .filter(t => !t.isCompleted && !t.dueDate)
      .sort(isManual ? compareManualOrder : sortByPriorityAndDue);

    return {
      todayStr,
      tomorrowStr,
      targetDateStr,
      isToday,
      isPast,
      isFuture,
      overdue,
      dayPending,
      dayCompleted,
      undated,
    };
  }

  function getWeekData() {
    const todayStr = U.formatDate(new Date());
    const isManual = el.sortBy.value === "manual";
    const days = U.getWeekDates(weekOffset);
    const weekDateSet = new Set(days.map(d => d.dateStr));
    const pool = tasks.filter(t => !isArchived(t) && matchesCommonFilters(t));

    const byDate = {};
    days.forEach(d => {
      byDate[d.dateStr] = [];
    });

    let weekTotalCount = 0;
    let weekCompletedCount = 0;
    let weekRemainingMinutes = 0;

    pool.forEach(t => {
      if (t.dueDate && weekDateSet.has(t.dueDate)) {
        weekTotalCount++;
        if (t.isCompleted) {
          weekCompletedCount++;
        } else {
          weekRemainingMinutes += parseInt(t.duration, 10) || 0;
        }
        if (weekShowCompleted || !t.isCompleted) {
          byDate[t.dueDate].push(t);
        }
      }
    });

    days.forEach(d => {
      byDate[d.dateStr].sort(isManual ? compareManualOrder : sortByPriorityAndDue);
    });

    const overdueOutside = pool
      .filter(t => !t.isCompleted && t.dueDate && t.dueDate < todayStr && !weekDateSet.has(t.dueDate))
      .sort(
        isManual
          ? compareManualOrder
          : (a, b) => {
              if (a.dueDate !== b.dueDate) return a.dueDate.localeCompare(b.dueDate);
              return sortByPriorityAndDue(a, b);
            }
      );

    const undated = pool
      .filter(t => !t.isCompleted && !t.dueDate)
      .sort(isManual ? compareManualOrder : sortByPriorityAndDue);

    return {
      todayStr,
      days,
      byDate,
      weekTotalCount,
      weekCompletedCount,
      weekRemainingMinutes,
      overdueOutside,
      undated,
    };
  }

  function getVisibleTaskIds() {
    if (currentView === "list") {
      return getFilteredTasks().map(t => t.id);
    }
    if (currentView === "today") {
      const { overdue, dayPending, dayCompleted, undated } = getTodayBuckets();
      const ordered = [...overdue, ...dayPending, ...dayCompleted];
      if (todayShowUndated) ordered.push(...undated);
      return ordered.map(t => t.id);
    }
    const { days, byDate, overdueOutside, undated } = getWeekData();
    const ordered = [];
    days.forEach(d => {
      byDate[d.dateStr].forEach(t => ordered.push(t.id));
    });
    overdueOutside.forEach(t => ordered.push(t.id));
    undated.forEach(t => ordered.push(t.id));
    return ordered;
  }

  function ensureValidSelection(visibleIds) {
    if (visibleIds.length > 0) {
      if (!selectedTaskId || !visibleIds.includes(selectedTaskId)) {
        selectedTaskId = visibleIds[0];
      }
    } else {
      selectedTaskId = null;
    }
  }

  // --- メイン描画 ---
  function render() {
    flushPendingCompletes();
    if (currentView === "list") {
      renderListView();
    } else if (currentView === "today") {
      renderTodayView();
    } else if (currentView === "week") {
      renderWeekView();
    }
    updateStats();
    if (el.cleanupModalBackdrop.classList.contains("open")) {
      updateCleanupModalCounts();
    }
  }

  function renderListView() {
    const filtered = getFilteredTasks();
    const todayStr = U.formatDate(new Date());
    const isArchiveFilter = el.filterStatus.value === "archived";

    ensureValidSelection(filtered.map(t => t.id));
    if (el.taskTable) {
      el.taskTable.classList.toggle("is-archive-mode", isArchiveFilter);
    }

    if (isArchiveFilter) {
      const archivedTotal = tasks.filter(isArchived).length;
      el.archiveBanner.style.display = "flex";
      el.archiveBannerCount.textContent = `${archivedTotal}件`;
      el.btnRestoreSelected.disabled = !selectedTaskId;
      el.btnPurgeArchivedBanner.disabled = archivedTotal === 0;
    } else {
      el.archiveBanner.style.display = "none";
    }

    if (filtered.length === 0) {
      el.tbody.innerHTML = "";
      el.emptyState.style.display = "block";
      if (isArchiveFilter) {
        el.emptyState.innerHTML =
          `アーカイブ済みのタスクはありません。<br />` +
          `完了済みタスクを整理したいときは「🧹 完了整理」ボタンからアーカイブできます。`;
      } else {
        el.emptyState.innerHTML =
          `条件に一致するタスクがありません。<br />` +
          `「＋ 新規タスク追加」または <strong>Nキー</strong> / <strong>Alt+N</strong> で新しいタスクを登録してください。`;
      }
    } else {
      el.emptyState.style.display = "none";
      el.tbody.innerHTML = filtered
        .map(t => {
          const archived = isArchived(t);
          const isOverdue = !t.isCompleted && !archived && t.dueDate && t.dueDate < todayStr;
          const isToday = !t.isCompleted && !archived && t.dueDate && t.dueDate === todayStr;

          let dueHtml = t.dueDate ? U.escapeHtml(t.dueDate) : `<span style="color:#adb5bd">未設定</span>`;
          if (isOverdue) dueHtml = `<span class="due-overdue">⚠️ ${U.escapeHtml(t.dueDate)} (超過)</span>`;
          else if (isToday) dueHtml = `<span class="due-today">🔔 ${U.escapeHtml(t.dueDate)} (今日)</span>`;
          else if (archived && t.archivedAt) {
            const archivedDay = U.formatDate(new Date(t.archivedAt));
            dueHtml = `${dueHtml}<div style="font-size:0.72rem;color:#868e96;">📦 ${U.escapeHtml(archivedDay)}</div>`;
          }

          const routineBadge = t.isRoutine
            ? `<span class="badge badge-routine">🔄 ${U.escapeHtml(U.formatRoutineLabel(t))}</span>`
            : "";

          const archivedBadge = archived
            ? `<span class="badge badge-archived">📦 アーカイブ</span>`
            : "";

          const durText = U.formatDuration(t.duration);
          const durHtml = durText
            ? `<span class="badge badge-duration">⏱ ${U.escapeHtml(durText)}</span>`
            : `<span style="color:#adb5bd">-</span>`;

          const rowClasses = [
            t.isCompleted ? "completed" : "",
            archived ? "archived" : "",
            t.id === selectedTaskId ? "selected" : "",
            t.id === recentlyArrivedTaskId ? "just-arrived" : "",
          ]
            .filter(Boolean)
            .join(" ");

          const archiveActionBtn = archived
            ? `<button type="button" class="btn-sm" data-action="restore" title="アーカイブから復元">↩</button>`
            : t.isCompleted
              ? `<button type="button" class="btn-sm" data-action="archive" title="アーカイブへ移動">📦</button>`
              : "";

          const canDrag = !isArchiveFilter;
          return `
            <tr class="${rowClasses}" data-id="${U.escapeHtml(t.id)}"${canDrag ? ' draggable="true"' : ""}>
              <td class="drag-cell">
                ${canDrag ? '<span class="drag-handle" title="ドラッグして並び替え">⋮⋮</span>' : ""}
              </td>
              <td class="status-cell">
                <button type="button" class="check-btn ${t.isCompleted ? "checked" : ""}" data-action="toggle" title="完了/未完了 切り替え">
                  ${t.isCompleted ? "✓" : ""}
                </button>
              </td>
              <td class="title-cell">
                <div class="task-title-row">
                  <span class="task-title">${U.escapeHtml(t.title)}</span>
                  ${routineBadge}
                  ${archivedBadge}
                </div>
                ${t.description ? `<div class="task-desc-preview">${U.escapeHtml(t.description)}</div>` : ""}
              </td>
              <td><span class="badge badge-cat">${U.escapeHtml(t.category || "一般")}</span></td>
              <td><span class="badge badge-prio-${U.escapeHtml(t.priority)}">${U.escapeHtml(t.priority)}</span></td>
              <td>${durHtml}</td>
              <td>${dueHtml}</td>
              <td>
                <div class="row-actions">
                  ${archiveActionBtn}
                  <button type="button" class="btn-sm" data-action="edit" title="編集">✏</button>
                  <button type="button" class="btn-sm btn-danger-outline" data-action="delete" title="削除">🗑</button>
                </div>
              </td>
            </tr>
          `;
        })
        .join("");
    }

    el.displayCount.textContent = isArchiveFilter
      ? `アーカイブ表示中: ${filtered.length} 件`
      : `表示中: ${filtered.length} 件`;
  }

  function renderTodayCard(t, mode, ctx) {
    const routineBadge = t.isRoutine
      ? `<span class="badge badge-routine">🔄 ${U.escapeHtml(U.formatRoutineLabel(t))}</span>`
      : "";
    const durText = U.formatDuration(t.duration);
    const durBadge = durText
      ? `<span class="badge badge-duration">⏱ ${U.escapeHtml(durText)}</span>`
      : "";

    let dueBadge = "";
    if (mode === "overdue" && t.dueDate) {
      dueBadge = `<span class="due-overdue">⚠️ ${U.escapeHtml(U.formatShortDateJP(t.dueDate))}</span>`;
    } else if (mode === "today" && ctx.isPast) {
      dueBadge = `<span class="due-overdue">⚠️ 超過</span>`;
    }

    const cardClasses = [
      "today-task-card",
      t.isCompleted ? "completed" : "",
      t.id === selectedTaskId ? "selected" : "",
      t.id === recentlyArrivedTaskId ? "just-arrived" : "",
    ]
      .filter(Boolean)
      .join(" ");

    const quickBtns = [];
    if (mode === "overdue") {
      quickBtns.push(
        `<button type="button" class="btn-sm" data-action="move-date" data-date="${U.escapeHtml(ctx.todayStr)}" title="期限を今日に設定">📅 今日へ</button>`
      );
      quickBtns.push(
        `<button type="button" class="btn-sm" data-action="move-date" data-date="${U.escapeHtml(ctx.tomorrowStr)}" title="期限を明日に設定">➡ 明日へ</button>`
      );
    } else if (mode === "today") {
      if (t.dueDate !== ctx.todayStr) {
        quickBtns.push(
          `<button type="button" class="btn-sm" data-action="move-date" data-date="${U.escapeHtml(ctx.todayStr)}" title="期限を今日に設定">📅 今日へ</button>`
        );
      }
      if (t.dueDate !== ctx.tomorrowStr) {
        quickBtns.push(
          `<button type="button" class="btn-sm" data-action="move-date" data-date="${U.escapeHtml(ctx.tomorrowStr)}" title="期限を明日に設定">➡ 明日へ</button>`
        );
      }
    } else if (mode === "undated") {
      if (ctx.targetDateStr !== ctx.todayStr && ctx.targetDateStr !== ctx.tomorrowStr) {
        quickBtns.push(
          `<button type="button" class="btn-sm" data-action="move-date" data-date="${U.escapeHtml(ctx.targetDateStr)}" title="期限を表示中の日（${U.escapeHtml(U.formatShortDateJP(ctx.targetDateStr))}）に設定">📅 ${U.escapeHtml(U.formatShortDateJP(ctx.targetDateStr))}へ</button>`
        );
      }
      quickBtns.push(
        `<button type="button" class="btn-sm" data-action="move-date" data-date="${U.escapeHtml(ctx.todayStr)}" title="期限を今日に設定">📅 今日へ</button>`
      );
      quickBtns.push(
        `<button type="button" class="btn-sm" data-action="move-date" data-date="${U.escapeHtml(ctx.tomorrowStr)}" title="期限を明日に設定">➡ 明日へ</button>`
      );
    } else if (mode === "done") {
      quickBtns.push(
        `<button type="button" class="btn-sm" data-action="archive" title="アーカイブへ移動">📦</button>`
      );
    }

    const canDrag = mode !== "done";
    return `
      <div class="${cardClasses}" data-id="${U.escapeHtml(t.id)}" data-group="${U.escapeHtml(mode)}"${canDrag ? ' draggable="true"' : ""}>
        <div class="today-card-main">
          ${canDrag ? '<span class="drag-handle" title="ドラッグして並び替え">⋮⋮</span>' : ""}
          <button type="button" class="check-btn ${t.isCompleted ? "checked" : ""}" data-action="toggle" title="完了/未完了 切り替え">
            ${t.isCompleted ? "✓" : ""}
          </button>
          <div class="today-card-body">
            <div class="task-title-row">
              <span class="task-title">${U.escapeHtml(t.title)}</span>
              ${routineBadge}
            </div>
            ${t.description ? `<div class="task-desc-preview">${U.escapeHtml(t.description)}</div>` : ""}
            <div class="today-card-meta">
              <span class="badge badge-cat">${U.escapeHtml(t.category || "一般")}</span>
              <span class="badge badge-prio-${U.escapeHtml(t.priority)}">${U.escapeHtml(t.priority)}</span>
              ${durBadge}
              ${dueBadge}
            </div>
          </div>
        </div>
        <div class="today-card-actions">
          ${quickBtns.join("")}
          <button type="button" class="btn-sm" data-action="edit" title="編集">✏</button>
          <button type="button" class="btn-sm btn-danger-outline" data-action="delete" title="削除">🗑</button>
        </div>
      </div>
    `;
  }

  function renderTodayView() {
    const buckets = getTodayBuckets();
    const {
      todayStr,
      tomorrowStr,
      targetDateStr,
      isToday,
      isPast,
      isFuture,
      overdue,
      dayPending,
      dayCompleted,
      undated,
    } = buckets;
    const offsetLabel = getDayOffsetLabel(dayOffset);
    const shortTargetLabel = U.formatShortDateJP(targetDateStr);
    const cardCtx = { todayStr, tomorrowStr, targetDateStr, isToday, isPast };

    const visibleIds = [...overdue, ...dayPending, ...dayCompleted];
    if (todayShowUndated) visibleIds.push(...undated);
    ensureValidSelection(visibleIds.map(t => t.id));

    const focusTotal = overdue.length + dayPending.length + dayCompleted.length;
    const doneRate = focusTotal > 0 ? Math.round((dayCompleted.length / focusTotal) * 100) : 0;
    const remainingMinutes = [...overdue, ...dayPending].reduce(
      (sum, t) => sum + (parseInt(t.duration, 10) || 0),
      0
    );

    const overdueSectionHtml =
      overdue.length > 0
        ? `
          <div class="today-section section-overdue">
            <div class="today-section-header">
              <span>⚠️ 期限超過（${overdue.length}件）</span>
              <div class="btn-group">
                <button type="button" class="btn-sm" data-action="reschedule-all-overdue" data-target-date="${U.escapeHtml(todayStr)}">📅 すべて今日へ</button>
                <button type="button" class="btn-sm" data-action="reschedule-all-overdue" data-target-date="${U.escapeHtml(tomorrowStr)}">➡ すべて明日へ</button>
              </div>
            </div>
            <div class="today-list" data-reorder-group="overdue">
              ${overdue.map(t => renderTodayCard(t, "overdue", cardCtx)).join("")}
            </div>
          </div>
        `
        : "";

    const daySectionClass = isPast
      ? "today-section section-past"
      : isFuture
        ? "today-section section-future"
        : "today-section section-today";

    const daySectionTitle = isToday
      ? `🔔 今日が期限（未完了 ${dayPending.length}件）`
      : isPast
        ? `⚠️ ${U.escapeHtml(shortTargetLabel)} が期限（期限超過 ${dayPending.length}件）`
        : `📅 ${U.escapeHtml(shortTargetLabel)} が期限（未完了 ${dayPending.length}件）`;

    const pastBulkBtns =
      isPast && dayPending.length > 0
        ? `
          <div class="btn-group">
            <button type="button" class="btn-sm" data-action="reschedule-day-pending" data-from-date="${U.escapeHtml(targetDateStr)}" data-target-date="${U.escapeHtml(todayStr)}">📅 すべて今日へ</button>
            <button type="button" class="btn-sm" data-action="reschedule-day-pending" data-from-date="${U.escapeHtml(targetDateStr)}" data-target-date="${U.escapeHtml(tomorrowStr)}">➡ すべて明日へ</button>
          </div>
        `
        : "";

    const dayPendingHtml =
      dayPending.length > 0
        ? dayPending.map(t => renderTodayCard(t, "today", cardCtx)).join("")
        : `<div class="today-empty">${
            dayCompleted.length > 0 && overdue.length === 0
              ? `🎉 ${isToday ? "今日" : U.escapeHtml(shortTargetLabel)}の予定タスクはすべて完了しました！`
              : `${isToday ? "今日" : U.escapeHtml(shortTargetLabel)}が期限の未完了タスクはありません。「＋ タスクを追加」から登録できます。`
          }</div>`;

    const dayDoneSectionHtml =
      dayCompleted.length > 0
        ? `
          <div class="today-section section-done">
            <div class="today-section-header">
              <span>✅ ${isToday ? "今日完了したタスク" : `${U.escapeHtml(shortTargetLabel)} に完了したタスク`}（${dayCompleted.length}件）</span>
            </div>
            <div class="today-list">
              ${dayCompleted.map(t => renderTodayCard(t, "done", cardCtx)).join("")}
            </div>
          </div>
        `
        : "";

    const undatedSectionHtml =
      undated.length > 0
        ? `
          <details class="today-section today-collapsible" id="todayUndatedDetails" ${todayShowUndated ? "open" : ""}>
            <summary class="today-collapsible-summary">
              <span>📌 期限未設定の未完了タスク（${undated.length}件）— クリックして日程に割り当て</span>
              <span>${todayShowUndated ? "▲ 閉じる" : "▼ 開く"}</span>
            </summary>
            <div class="today-list" data-reorder-group="undated">
              ${undated.map(t => renderTodayCard(t, "undated", cardCtx)).join("")}
            </div>
          </details>
        `
        : "";

    const overdueMetricCount = isToday ? overdue.length : isPast ? dayPending.length : 0;
    const addBtnLabel = isToday ? "＋ 今日のタスクを追加" : `＋ ${shortTargetLabel} のタスクを追加`;

    el.todayWrap.innerHTML = `
      <div class="today-hero">
        <div class="today-hero-left">
          <div class="today-nav">
            <button type="button" class="btn-sm" data-action="day-prev" title="前の日へ (←)">◀ 前日</button>
            <button type="button" class="btn-sm ${isToday ? "btn-primary" : ""}" data-action="day-today" title="今日へ戻る (T)">今日</button>
            <button type="button" class="btn-sm" data-action="day-next" title="次の日へ (→)">翌日 ▶</button>
            <span class="today-date-heading">☀ ${U.escapeHtml(U.formatDateJP(targetDateStr))}</span>
            <span class="badge ${isToday ? "badge-day-today" : "badge-cat"}">${U.escapeHtml(offsetLabel)}</span>
          </div>
          <div class="today-metrics">
            <div class="progress-wrap">
              <div class="today-progress-track"><div class="today-progress-fill" style="width:${doneRate}%"></div></div>
              <span><strong>${dayCompleted.length}/${focusTotal}件</strong> 完了 (${doneRate}%)</span>
            </div>
            <span class="today-metric-pill time">⏱ ${U.escapeHtml(offsetLabel)}の残り作業: ${U.escapeHtml(U.formatDuration(remainingMinutes) || "0分")}</span>
            ${overdueMetricCount > 0 ? `<span class="today-metric-pill overdue">⚠️ 期限超過: ${overdueMetricCount}件</span>` : ""}
            ${dayPending.length === 0 && overdue.length === 0 && dayCompleted.length > 0 ? `<span class="today-metric-pill done">🎉 オールクリア</span>` : ""}
          </div>
        </div>
        <button type="button" class="btn-primary" data-action="add-for-date" data-date="${U.escapeHtml(targetDateStr)}">
          ${U.escapeHtml(addBtnLabel)}
        </button>
      </div>
      ${overdueSectionHtml}
      <div class="${daySectionClass}" data-drop-today="true">
        <div class="today-section-header">
          <span>${daySectionTitle}</span>
          ${pastBulkBtns}
        </div>
        <div class="today-list" data-reorder-group="today">
          ${dayPendingHtml}
        </div>
      </div>
      ${dayDoneSectionHtml}
      ${undatedSectionHtml}
    `;

    el.displayCount.textContent = `日次ビュー (${offsetLabel}): 残り ${overdue.length + dayPending.length} 件 / 完了 ${dayCompleted.length} 件`;
  }

  function renderWeekCard(t, showDueBadge = false) {
    const durText = U.formatDuration(t.duration);
    const cardClasses = [
      "week-card",
      `prio-${t.priority || "中"}`,
      t.isCompleted ? "completed" : "",
      t.id === selectedTaskId ? "selected" : "",
      t.id === recentlyArrivedTaskId ? "just-arrived" : "",
    ]
      .filter(Boolean)
      .join(" ");

    return `
      <div class="${cardClasses}" data-id="${U.escapeHtml(t.id)}" draggable="true" title="ドラッグで並び替え・別の日へ移動 / ダブルクリックで編集">
        <div class="week-card-top">
          <button type="button" class="check-btn ${t.isCompleted ? "checked" : ""}" data-action="toggle" title="完了/未完了 切り替え">
            ${t.isCompleted ? "✓" : ""}
          </button>
          <span class="week-card-title">${U.escapeHtml(t.title)}</span>
        </div>
        <div class="week-card-meta">
          <span class="badge badge-cat">${U.escapeHtml(t.category || "一般")}</span>
          ${durText ? `<span class="badge badge-duration">⏱${U.escapeHtml(durText)}</span>` : ""}
          ${t.isRoutine ? `<span class="badge badge-routine">🔄${U.escapeHtml(U.formatRoutineLabel(t))}</span>` : ""}
          ${showDueBadge && t.dueDate ? `<span class="due-overdue" style="font-size:0.7rem;">⚠️${U.escapeHtml(U.formatShortDateJP(t.dueDate))}</span>` : ""}
        </div>
      </div>
    `;
  }

  function renderWeekView() {
    const {
      todayStr,
      days,
      byDate,
      weekTotalCount,
      weekCompletedCount,
      weekRemainingMinutes,
      overdueOutside,
      undated,
    } = getWeekData();

    const visibleIds = [];
    days.forEach(d => byDate[d.dateStr].forEach(t => visibleIds.push(t.id)));
    overdueOutside.forEach(t => visibleIds.push(t.id));
    undated.forEach(t => visibleIds.push(t.id));
    ensureValidSelection(visibleIds);

    const rangeLabel = `${U.formatDateJP(days[0].dateStr)} ～ ${U.formatShortDateJP(days[6].dateStr)}`;
    let offsetTag = "今週";
    if (weekOffset === -1) offsetTag = "先週";
    else if (weekOffset === 1) offsetTag = "来週";
    else if (weekOffset < -1) offsetTag = `${Math.abs(weekOffset)}週前`;
    else if (weekOffset > 1) offsetTag = `${weekOffset}週後`;

    const columnsHtml = days
      .map(d => {
        const dayTasks = byDate[d.dateStr];
        const pendingTasks = dayTasks.filter(t => !t.isCompleted);
        const dayMinutes = pendingTasks.reduce((sum, t) => sum + (parseInt(t.duration, 10) || 0), 0);
        const colClasses = [
          "week-day-col",
          d.isToday ? "is-today" : "",
          d.isSat ? "is-sat" : "",
          d.isSun ? "is-sun" : "",
        ]
          .filter(Boolean)
          .join(" ");

        const statLeft = pendingTasks.length > 0 ? `残 ${pendingTasks.length}件` : dayTasks.length > 0 ? "すべて完了" : "";
        const statRight = dayMinutes > 0 ? `⏱ ${U.escapeHtml(U.formatDuration(dayMinutes))}` : "";

        const cardsHtml =
          dayTasks.length > 0
            ? dayTasks.map(t => renderWeekCard(t, false)).join("")
            : `<div class="week-day-empty">予定なし</div>`;

        return `
          <div class="${colClasses}" data-drop-date="${U.escapeHtml(d.dateStr)}">
            <div class="week-day-header">
              <div class="week-day-top">
                <span class="week-day-title">
                  ${U.escapeHtml(d.shortLabel)} (${U.escapeHtml(d.weekdayLabel)})
                  ${d.isToday ? `<span class="week-today-pill">今日</span>` : ""}
                </span>
                <button type="button" class="btn-sm week-add-btn" data-action="add-for-date" data-date="${U.escapeHtml(d.dateStr)}" title="${U.escapeHtml(d.dateStr)} にタスクを追加">＋</button>
              </div>
              <div class="week-day-stats">
                <span>${statLeft}</span>
                <span>${statRight}</span>
              </div>
            </div>
            <div class="week-day-cards">
              ${cardsHtml}
            </div>
          </div>
        `;
      })
      .join("");

    const shelves = [];
    if (overdueOutside.length > 0) {
      shelves.push(`
        <div class="week-shelf shelf-overdue" data-shelf-group="overdueOutside">
          <div class="week-shelf-header">
            <span>⚠️ この週より前の期限超過（${overdueOutside.length}件）</span>
            <button type="button" class="btn-sm" data-action="reschedule-all-overdue">📅 すべて今日へ移動</button>
          </div>
          <div class="week-shelf-list">
            ${overdueOutside.map(t => renderWeekCard(t, true)).join("")}
          </div>
        </div>
      `);
    }
    if (undated.length > 0) {
      shelves.push(`
        <div class="week-shelf" data-shelf-group="undated">
          <div class="week-shelf-header">
            <span>📌 期限未設定の未完了タスク（${undated.length}件）</span>
            <span class="week-shelf-hint">各曜日の列へドラッグして期限を設定できます</span>
          </div>
          <div class="week-shelf-list">
            ${undated.map(t => renderWeekCard(t, false)).join("")}
          </div>
        </div>
      `);
    }

    el.weekWrap.innerHTML = `
      <div class="week-toolbar">
        <div class="week-nav">
          <button type="button" class="btn-sm" data-action="week-prev" title="前の週へ (←)">◀ 前週</button>
          <button type="button" class="btn-sm ${weekOffset === 0 ? "btn-primary" : ""}" data-action="week-today" title="今週へ戻る (T)">今週</button>
          <button type="button" class="btn-sm" data-action="week-next" title="次の週へ (→)">次週 ▶</button>
          <span class="week-range-label">${U.escapeHtml(rangeLabel)}</span>
          <span class="badge badge-cat">${U.escapeHtml(offsetTag)}</span>
        </div>
        <div class="week-summary-bar">
          <span class="today-metric-pill">📋 週予定: ${weekCompletedCount}/${weekTotalCount}件完了</span>
          <span class="today-metric-pill time">⏱ 週残り: ${U.escapeHtml(U.formatDuration(weekRemainingMinutes) || "0分")}</span>
          <label class="week-toggle-label">
            <input type="checkbox" id="weekShowCompletedToggle" ${weekShowCompleted ? "checked" : ""} />
            完了済みを表示
          </label>
        </div>
      </div>
      <div class="week-grid">
        ${columnsHtml}
      </div>
      ${shelves.length > 0 ? `<div class="week-shelves">${shelves.join("")}</div>` : ""}
    `;

    el.displayCount.textContent = `週次カレンダー (${offsetTag}): ${weekTotalCount} 件（完了 ${weekCompletedCount} 件）`;
  }

  function updateStats() {
    const activeTasks = tasks.filter(t => !isArchived(t));
    const archivedCount = tasks.length - activeTasks.length;

    const total = activeTasks.length;
    const completed = activeTasks.filter(t => t.isCompleted).length;
    const rate = total > 0 ? Math.round((completed / total) * 100) : 0;
    const todayStr = U.formatDate(new Date());
    const overdue = activeTasks.filter(t => !t.isCompleted && t.dueDate && t.dueDate < todayStr).length;
    const todayAttention = activeTasks.filter(
      t => !t.isCompleted && t.dueDate && t.dueDate <= todayStr
    ).length;
    const remainingMinutes = activeTasks
      .filter(t => !t.isCompleted)
      .reduce((sum, t) => sum + (parseInt(t.duration, 10) || 0), 0);

    el.progressFill.style.width = `${rate}%`;
    el.statsSummary.textContent = `${completed}/${total}件 完了 (${rate}%)`;
    el.statsDuration.textContent = `⏱ 残り作業: ${U.formatDuration(remainingMinutes) || "0分"}`;

    if (overdue > 0) {
      el.statsOverdue.style.display = "inline-flex";
      el.statsOverdue.textContent = `⚠️ 期限超過: ${overdue}件`;
    } else {
      el.statsOverdue.style.display = "none";
    }

    if (archivedCount > 0) {
      el.statsArchived.style.display = "inline-flex";
      el.statsArchived.textContent = `📦 アーカイブ: ${archivedCount}件`;
    } else {
      el.statsArchived.style.display = "none";
    }

    if (todayAttention > 0) {
      el.todayTabBadge.style.display = "inline-flex";
      el.todayTabBadge.textContent = String(todayAttention);
    } else {
      el.todayTabBadge.style.display = "none";
    }

    if (completed > 0) {
      el.cleanupBadge.style.display = "inline-flex";
      el.cleanupBadge.textContent = String(completed);
    } else {
      el.cleanupBadge.style.display = "none";
    }
  }

  // --- タスクCRUD & アーカイブ ---
  function undoCompleteAction(action) {
    if (!action) return;
    cancelCompleteTimer(action.taskId);

    const task = tasks.find(t => t.id === action.taskId);
    if (!task) {
      if (lastUndoAction === action) lastUndoAction = null;
      return;
    }

    task.isCompleted = false;
    task.completedAt = "";
    if (task.isArchived) {
      task.isArchived = false;
      task.archivedAt = "";
    }

    let removedRoutineCopy = false;
    if (action.generatedNextTaskId) {
      const nextIdx = tasks.findIndex(
        t => t.id === action.generatedNextTaskId && !t.isCompleted
      );
      if (nextIdx !== -1) {
        tasks.splice(nextIdx, 1);
        task.nextGenerated = Boolean(action.prevNextGenerated);
        removedRoutineCopy = true;
      }
    }

    if (lastUndoAction === action) {
      lastUndoAction = null;
    }

    selectedTaskId = task.id;
    recentlyArrivedTaskId = task.id;
    persistTasks();
    render();
    scrollToSelected();
    setTimeout(() => {
      if (recentlyArrivedTaskId === task.id) recentlyArrivedTaskId = null;
    }, 950);

    showToast(
      removedRoutineCopy
        ? `↩ 「${task.title}」を未完了に戻し、自動生成された次回分を取り消しました`
        : `↩ 「${task.title}」を未完了に戻しました`
    );
    focusActiveView();
  }

  function toggleTask(taskId) {
    const task = tasks.find(t => t.id === taskId);
    if (!task) return;

    // 完了アニメーション中に同じタスクを再度押した場合は即座に元に戻す
    if (pendingCompleteTimers.has(taskId)) {
      if (lastUndoAction && lastUndoAction.taskId === taskId) {
        undoCompleteAction(lastUndoAction);
      } else {
        cancelCompleteTimer(taskId);
        task.isCompleted = false;
        task.completedAt = "";
        persistTasks();
        render();
        showToast(`↩ 「${task.title}」を未完了に戻しました`);
        focusActiveView();
      }
      return;
    }

    // 別のタスクの完了アニメーションが進行中なら先に確定描画する
    if (pendingCompleteTimers.size > 0) {
      render();
    }

    const willComplete = !task.isCompleted;

    if (!willComplete) {
      // 完了 → 未完了
      task.isCompleted = false;
      task.completedAt = "";
      let restoredFromArchive = false;
      if (isArchived(task)) {
        task.isArchived = false;
        task.archivedAt = "";
        restoredFromArchive = true;
      }
      if (lastUndoAction && lastUndoAction.taskId === task.id) {
        lastUndoAction = null;
      }
      selectedTaskId = task.id;
      recentlyArrivedTaskId = task.id;
      persistTasks();
      render();
      scrollToSelected();
      setTimeout(() => {
        if (recentlyArrivedTaskId === task.id) recentlyArrivedTaskId = null;
      }, 950);
      showToast(
        restoredFromArchive
          ? `↩ 「${task.title}」を未完了に戻し、アーカイブから復元しました`
          : `↩ 「${task.title}」を未完了に戻しました`
      );
      focusActiveView();
      return;
    }

    // 未完了 → 完了
    task.isCompleted = true;
    task.completedAt = new Date().toISOString();

    let generatedNextTaskId = null;
    let nextDue = "";
    const prevNextGenerated = Boolean(task.nextGenerated);

    // ルーチンタスク完了時に次回分が未生成なら自動生成
    if (task.isRoutine && !task.nextGenerated) {
      nextDue = U.calculateNextDueDate(task);
      const nextTask = {
        id: U.generateId(),
        title: task.title,
        description: task.description,
        category: task.category,
        priority: task.priority,
        dueDate: nextDue,
        duration: task.duration,
        isRoutine: true,
        routineVal: task.routineVal,
        routineUnit: task.routineUnit,
        routineBasis: task.routineBasis || "due",
        nextGenerated: false,
        isCompleted: false,
        isArchived: false,
        createdAt: new Date().toISOString(),
        completedAt: "",
        archivedAt: "",
      };
      task.nextGenerated = true;
      generatedNextTaskId = nextTask.id;
      tasks.push(nextTask);
      assignOrderForNewTask(nextTask);
    }

    const undoAction = {
      taskId: task.id,
      taskTitle: task.title,
      generatedNextTaskId,
      prevNextGenerated,
    };
    lastUndoAction = undoAction;

    persistTasks();
    updateStats();

    const toastMsg = generatedNextTaskId
      ? `✓ 「${task.title}」を完了（🔄 次回: ${nextDue} を作成）`
      : `✓ 「${task.title}」を完了しました`;
    showToast(toastMsg, generatedNextTaskId ? "routine" : "complete", {
      duration: 5500,
      onUndo: () => undoCompleteAction(undoAction),
    });

    // その場で緑チェック＆取り消し線を見せたあと、一拍置いて移動・非表示にする
    const domEl = findTaskElement(taskId);
    if (domEl && domEl.classList) {
      domEl.classList.add("just-completed");
      const checkBtn = domEl.querySelector ? domEl.querySelector(".check-btn") : null;
      if (checkBtn) {
        checkBtn.classList.add("checked");
        checkBtn.textContent = "✓";
      }

      const fadeTimer = setTimeout(() => {
        domEl.classList.add("completing-fade");
      }, COMPLETE_FADE_MS);

      const renderTimer = setTimeout(() => {
        pendingCompleteTimers.delete(taskId);
        recentlyArrivedTaskId = taskId;
        render();
        setTimeout(() => {
          if (recentlyArrivedTaskId === taskId) recentlyArrivedTaskId = null;
        }, 950);
        focusActiveView();
      }, COMPLETE_DELAY_MS);

      pendingCompleteTimers.set(taskId, { fadeTimer, renderTimer });
    } else {
      recentlyArrivedTaskId = taskId;
      render();
      setTimeout(() => {
        if (recentlyArrivedTaskId === taskId) recentlyArrivedTaskId = null;
      }, 950);
    }

    focusActiveView();
  }

  function archiveTask(taskId) {
    const task = tasks.find(t => t.id === taskId);
    if (!task || isArchived(task)) return;
    task.isArchived = true;
    task.archivedAt = new Date().toISOString();
    persistTasks();
    render();
    showToast(`📦 「${task.title}」をアーカイブしました`);
    focusActiveView();
  }

  function restoreTask(taskId) {
    const task = tasks.find(t => t.id === taskId);
    if (!task || !isArchived(task)) return;
    task.isArchived = false;
    task.archivedAt = "";
    persistTasks();
    render();
    showToast(`↩ 「${task.title}」をアーカイブから復元しました`);
    focusActiveView();
  }

  function rescheduleTask(taskId, targetDateStr) {
    const task = tasks.find(t => t.id === taskId);
    if (!task || task.dueDate === targetDateStr) return;
    task.dueDate = targetDateStr;
    selectedTaskId = task.id;
    persistTasks();
    render();
    showToast(`📅 「${task.title}」の期限を ${U.formatShortDateJP(targetDateStr)} に変更しました`);
    focusActiveView();
  }

  function rescheduleAllOverdueToDate(targetDateStr) {
    const todayStr = U.formatDate(new Date());
    const destDate = targetDateStr || todayStr;
    const targets = tasks.filter(
      t => !isArchived(t) && !t.isCompleted && t.dueDate && t.dueDate < todayStr && matchesCommonFilters(t)
    );
    if (targets.length === 0) return;
    targets.forEach(t => {
      t.dueDate = destDate;
    });
    persistTasks();
    render();
    const tomorrowStr = U.addDaysStr(todayStr, 1);
    const label =
      destDate === todayStr
        ? `今日（${U.formatShortDateJP(destDate)}）`
        : destDate === tomorrowStr
          ? `明日（${U.formatShortDateJP(destDate)}）`
          : U.formatShortDateJP(destDate);
    showToast(`📅 期限超過の ${targets.length} 件を ${label} へ移動しました`);
    focusActiveView();
  }

  function rescheduleDatePendingTo(fromDateStr, targetDateStr) {
    if (!fromDateStr || !targetDateStr || fromDateStr === targetDateStr) return;
    const targets = tasks.filter(
      t => !isArchived(t) && !t.isCompleted && t.dueDate === fromDateStr && matchesCommonFilters(t)
    );
    if (targets.length === 0) return;
    targets.forEach(t => {
      t.dueDate = targetDateStr;
    });
    persistTasks();
    render();
    const todayStr = U.formatDate(new Date());
    const tomorrowStr = U.addDaysStr(todayStr, 1);
    const label =
      targetDateStr === todayStr
        ? `今日（${U.formatShortDateJP(targetDateStr)}）`
        : targetDateStr === tomorrowStr
          ? `明日（${U.formatShortDateJP(targetDateStr)}）`
          : U.formatShortDateJP(targetDateStr);
    showToast(`📅 ${U.formatShortDateJP(fromDateStr)} の未完了 ${targets.length} 件を ${label} へ移動しました`);
    focusActiveView();
  }

  function deleteTask(taskId) {
    const task = tasks.find(t => t.id === taskId);
    if (!task) return;
    if (!confirm(`タスク「${task.title}」を削除しますか？`)) {
      focusActiveView();
      return;
    }
    const visibleBefore = getVisibleTaskIds();
    const idx = visibleBefore.indexOf(taskId);
    cancelCompleteTimer(taskId);
    if (lastUndoAction && lastUndoAction.taskId === taskId) {
      lastUndoAction = null;
    }
    tasks = tasks.filter(t => t.id !== taskId);
    persistTasks();
    refreshCategoryOptions();

    const visibleAfter = getVisibleTaskIds();
    if (visibleAfter.length > 0) {
      const nextIdx = Math.min(Math.max(0, idx), visibleAfter.length - 1);
      selectedTaskId = visibleAfter[nextIdx];
    } else {
      selectedTaskId = null;
    }

    render();
    showToast("🗑 タスクを削除しました");
    focusActiveView();
  }

  // --- 完了済み整理モーダル ---
  function getCleanupScope() {
    const checked = document.querySelector('input[name="cleanupScope"]:checked');
    return checked ? checked.value : "all";
  }

  function getCleanupOlderDays() {
    return Math.max(1, parseInt(el.cleanupOlderDays.value, 10) || 7);
  }

  function getCleanupTargets(scope, olderDays) {
    const candidates = tasks.filter(t => t.isCompleted && !isArchived(t));
    if (scope === "older") {
      return candidates.filter(t => {
        const ref = t.completedAt || t.dueDate || t.createdAt;
        return U.getElapsedDays(ref) >= olderDays;
      });
    }
    if (scope === "routine") {
      return candidates.filter(t => Boolean(t.isRoutine));
    }
    return candidates;
  }

  function updateCleanupModalCounts() {
    const olderDays = getCleanupOlderDays();
    const allTargets = getCleanupTargets("all", olderDays);
    const olderTargets = getCleanupTargets("older", olderDays);
    const routineTargets = getCleanupTargets("routine", olderDays);
    const currentTargets = getCleanupTargets(getCleanupScope(), olderDays);
    const archivedTasks = tasks.filter(isArchived);

    el.cleanupCountAll.textContent = `${allTargets.length}件`;
    el.cleanupCountOlder.textContent = `${olderTargets.length}件`;
    el.cleanupCountRoutine.textContent = `${routineTargets.length}件`;
    el.cleanupMatchSummary.textContent = `選択中の対象タスク: ${currentTargets.length} 件`;

    el.btnBulkArchive.disabled = currentTargets.length === 0;
    el.btnBulkDelete.disabled = currentTargets.length === 0;

    if (archivedTasks.length > 0) {
      el.archivedSummaryText.textContent = `現在アーカイブ済みのタスクは ${archivedTasks.length} 件あります。一覧から確認・復元したり、一括削除できます。`;
    } else {
      el.archivedSummaryText.textContent = "現在アーカイブ済みのタスクはありません。";
    }
    el.btnExportArchived.disabled = archivedTasks.length === 0;
    el.btnPurgeArchived.disabled = archivedTasks.length === 0;
  }

  function openCleanupModal() {
    updateCleanupModalCounts();
    el.cleanupModalBackdrop.classList.add("open");
  }

  function closeCleanupModal() {
    el.cleanupModalBackdrop.classList.remove("open");
    focusActiveView();
  }

  function handleBulkArchive() {
    const targets = getCleanupTargets(getCleanupScope(), getCleanupOlderDays());
    if (targets.length === 0) return;
    const nowIso = new Date().toISOString();
    const targetIds = new Set(targets.map(t => t.id));
    tasks.forEach(t => {
      if (targetIds.has(t.id)) {
        t.isArchived = true;
        t.archivedAt = nowIso;
      }
    });
    persistTasks();
    render();
    updateCleanupModalCounts();
    showToast(`📦 ${targets.length} 件の完了済みタスクをアーカイブしました`);
  }

  function handleBulkDelete() {
    const targets = getCleanupTargets(getCleanupScope(), getCleanupOlderDays());
    if (targets.length === 0) return;
    if (!confirm(`対象の完了済みタスク ${targets.length} 件を完全に削除しますか？（この操作は元に戻せません）`)) {
      return;
    }
    const targetIds = new Set(targets.map(t => t.id));
    tasks = tasks.filter(t => !targetIds.has(t.id));
    persistTasks();
    refreshCategoryOptions();
    render();
    updateCleanupModalCounts();
    showToast(`🗑 ${targets.length} 件の完了済みタスクを削除しました`);
  }

  function handleExportArchived() {
    const archivedTasks = tasks.filter(isArchived);
    if (archivedTasks.length === 0) return;
    const data = JSON.stringify(archivedTasks, null, 2);
    const blob = new Blob([data], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `todo_archive_${U.formatDate(new Date())}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`💾 アーカイブ ${archivedTasks.length} 件を書き出しました`);
  }

  function handlePurgeArchived() {
    const archivedCount = tasks.filter(isArchived).length;
    if (archivedCount === 0) return;
    if (!confirm(`アーカイブ済みのタスク ${archivedCount} 件をすべて完全に削除しますか？（この操作は元に戻せません）`)) {
      return;
    }
    tasks = tasks.filter(t => !isArchived(t));
    persistTasks();
    refreshCategoryOptions();
    render();
    updateCleanupModalCounts();
    showToast(`🗑 アーカイブ ${archivedCount} 件をすべて削除しました`);
  }

  function openArchiveListView() {
    el.cleanupModalBackdrop.classList.remove("open");
    currentView = "list";
    saveCurrentView("list");
    el.filterStatus.value = "archived";
    syncViewTabsUI();
    render();
    focusActiveView();
  }

  // --- 追加・編集モーダル ---
  function openModal(task = null, defaultDueDate = "") {
    editingTaskId = task ? task.id : null;
    el.modalTitle.textContent = task ? "タスクの編集" : "新規タスクの追加";
    el.btnSaveModal.innerHTML =
      (task ? "更新する" : "追加する") + ' <span class="kbd-hint">Ctrl+Enter</span>';

    el.inputTitle.value = task ? task.title : "";
    el.inputCategory.value = task ? task.category || "一般" : "一般";
    el.inputPriority.value = task ? task.priority || "中" : "中";
    if (task) {
      el.inputDueDate.value = task.dueDate || "";
    } else if (defaultDueDate) {
      el.inputDueDate.value = defaultDueDate;
    } else if (currentView === "today") {
      el.inputDueDate.value = getDailyTargetDateStr();
    } else {
      el.inputDueDate.value = "";
    }
    el.inputDuration.value = task && task.duration ? task.duration : "";
    el.inputDesc.value = task ? task.description || "" : "";

    const isRoutine = task ? Boolean(task.isRoutine) : false;
    el.inputIsRoutine.checked = isRoutine;
    el.inputRoutineVal.value = task && task.routineVal ? task.routineVal : 1;
    el.inputRoutineUnit.value = task && task.routineUnit ? task.routineUnit : "days";
    const basis = task && task.routineBasis ? task.routineBasis : "due";
    const radio = document.querySelector(`input[name="routineBasis"][value="${basis}"]`);
    if (radio) radio.checked = true;
    updateRoutineVisibility();

    el.modalBackdrop.classList.add("open");
    setTimeout(() => el.inputTitle.focus(), 30);
  }

  function closeModal() {
    el.modalBackdrop.classList.remove("open");
    editingTaskId = null;
    focusActiveView();
  }

  function updateRoutineVisibility() {
    el.routineSettings.classList.toggle("active", el.inputIsRoutine.checked);
  }

  function handleSaveForm(e) {
    if (e) e.preventDefault();
    const title = el.inputTitle.value.trim();
    if (!title) {
      alert("タスク名を入力してください。");
      el.inputTitle.focus();
      return;
    }

    const isRoutine = el.inputIsRoutine.checked;
    const basisEl = document.querySelector('input[name="routineBasis"]:checked');
    const payload = {
      title,
      category: el.inputCategory.value.trim() || "一般",
      priority: el.inputPriority.value,
      dueDate: el.inputDueDate.value,
      duration: Math.max(0, parseInt(el.inputDuration.value, 10) || 0),
      description: el.inputDesc.value.trim(),
      isRoutine,
      routineVal: Math.max(1, parseInt(el.inputRoutineVal.value, 10) || 1),
      routineUnit: el.inputRoutineUnit.value,
      routineBasis: basisEl ? basisEl.value : "due",
    };

    if (editingTaskId) {
      const target = tasks.find(t => t.id === editingTaskId);
      if (target) {
        Object.assign(target, payload);
        selectedTaskId = target.id;
        showToast("✏ タスクを更新しました");
      }
    } else {
      const newTask = {
        id: U.generateId(),
        ...payload,
        nextGenerated: false,
        isCompleted: false,
        isArchived: false,
        createdAt: new Date().toISOString(),
        completedAt: "",
        archivedAt: "",
      };
      tasks.push(newTask);
      assignOrderForNewTask(newTask);
      selectedTaskId = newTask.id;
      showToast("✓ タスクを追加しました");
    }

    persistTasks();
    refreshCategoryOptions();
    closeModal();
    render();
    scrollToSelected();
  }

  function moveSelection(delta) {
    const ids = getVisibleTaskIds();
    if (ids.length === 0) return;
    let idx = ids.indexOf(selectedTaskId);
    if (idx === -1) idx = 0;
    else idx = Math.max(0, Math.min(ids.length - 1, idx + delta));
    selectedTaskId = ids[idx];
    render();
    scrollToSelected();
  }

  function scrollToSelected() {
    if (!selectedTaskId) return;
    const container = getActiveViewElement();
    if (!container) return;
    const items = container.querySelectorAll("[data-id]");
    for (const item of items) {
      if (item.dataset.id === selectedTaskId) {
        item.scrollIntoView({ block: "nearest" });
        break;
      }
    }
  }

  // --- 手動バックアップ ---
  function exportBackup() {
    const data = JSON.stringify(tasks, null, 2);
    const blob = new Blob([data], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `todo_backup_${U.formatDate(new Date())}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("💾 バックアップを保存しました");
  }

  function importBackup(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const imported = JSON.parse(e.target.result);
        if (!Array.isArray(imported)) throw new Error("Invalid format");
        if (confirm(`${imported.length} 件のタスクを読み込みますか？（現在のタスクは上書きされます）`)) {
          tasks = imported;
          lastUndoAction = null;
          persistTasks();
          refreshCategoryOptions();
          render();
          showToast(`📂 ${imported.length} 件のタスクを読み込みました`);
        }
      } catch (err) {
        alert("ファイルの形式が正しくありません。");
      }
    };
    reader.readAsText(file);
  }

  function showToast(msg, type = "", options = null) {
    const div = document.createElement("div");
    div.className = `toast ${type}`.trim();

    const textSpan = document.createElement("span");
    textSpan.textContent = msg;
    div.appendChild(textSpan);

    let dismissed = false;
    const dismiss = () => {
      if (dismissed) return;
      dismissed = true;
      div.style.opacity = "0";
      div.style.transition = "opacity 0.3s";
      setTimeout(() => div.remove(), 300);
    };

    if (options && typeof options.onUndo === "function") {
      const undoBtn = document.createElement("button");
      undoBtn.type = "button";
      undoBtn.className = "toast-undo-btn";
      undoBtn.textContent = options.undoLabel || "↩ 元に戻す";
      undoBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        dismiss();
        options.onUndo();
      });
      div.appendChild(undoBtn);
    }

    el.toastContainer.appendChild(div);
    const duration = options && options.duration ? options.duration : 3200;
    setTimeout(dismiss, duration);
  }

  // --- 手動並び替え（D&D・キーボード共通） ---
  function getDropPosition(targetEl, clientY) {
    const rect = targetEl.getBoundingClientRect();
    return clientY < rect.top + rect.height / 2 ? "before" : "after";
  }

  function clearAllDragIndicators() {
    document
      .querySelectorAll(".dragging, .drop-before, .drop-after, .drag-over")
      .forEach(node => {
        node.classList.remove("dragging", "drop-before", "drop-after", "drag-over");
      });
  }

  function resetDragState() {
    draggedTaskId = null;
    dragSourceContext = null;
    dragSourceGroup = null;
    clearAllDragIndicators();
  }

  function reorderTaskRelative(sourceId, targetId, position, visibleList) {
    if (!sourceId || !targetId || sourceId === targetId) {
      return { moved: false, switchedToManual: false };
    }
    const sourceTask = tasks.find(t => t.id === sourceId && !isArchived(t));
    const targetTask = tasks.find(t => t.id === targetId && !isArchived(t));
    if (!sourceTask || !targetTask) {
      return { moved: false, switchedToManual: false };
    }

    const allOrdered = getAllActiveTasksOrdered();
    let allIds = allOrdered.map(t => t.id);
    const visibleIds = Array.isArray(visibleList) ? visibleList.map(t => t.id) : [];

    if (visibleIds.includes(sourceId) && visibleIds.includes(targetId)) {
      const newVisibleIds = visibleIds.filter(id => id !== sourceId);
      const targetIdx = newVisibleIds.indexOf(targetId);
      if (targetIdx === -1) return { moved: false, switchedToManual: false };
      const insertIdx = position === "after" ? targetIdx + 1 : targetIdx;
      newVisibleIds.splice(insertIdx, 0, sourceId);

      const unchanged =
        newVisibleIds.length === visibleIds.length &&
        newVisibleIds.every((id, i) => id === visibleIds[i]);
      if (unchanged) {
        return { moved: false, switchedToManual: false };
      }

      const visibleSet = new Set(visibleIds);
      const slots = [];
      allIds.forEach((id, idx) => {
        if (visibleSet.has(id)) slots.push(idx);
      });
      if (slots.length === newVisibleIds.length) {
        slots.forEach((slotIdx, i) => {
          allIds[slotIdx] = newVisibleIds[i];
        });
      } else {
        allIds = allIds.filter(id => id !== sourceId);
        const fallbackIdx = allIds.indexOf(targetId);
        allIds.splice(position === "after" ? fallbackIdx + 1 : fallbackIdx, 0, sourceId);
      }
    } else {
      // クロスセクション／クロス日付での挿入
      allIds = allIds.filter(id => id !== sourceId);
      if (visibleIds.length > 0) {
        const cleanVisible = visibleIds.filter(id => id !== sourceId);
        const visibleSet = new Set(cleanVisible);
        const slots = [];
        allIds.forEach((id, idx) => {
          if (visibleSet.has(id)) slots.push(idx);
        });
        if (slots.length === cleanVisible.length) {
          slots.forEach((slotIdx, i) => {
            allIds[slotIdx] = cleanVisible[i];
          });
        }
      }
      const targetIdx = allIds.indexOf(targetId);
      if (targetIdx === -1) {
        allIds.push(sourceId);
      } else {
        allIds.splice(position === "after" ? targetIdx + 1 : targetIdx, 0, sourceId);
      }
    }

    const taskMap = new Map(tasks.map(t => [t.id, t]));
    allIds.forEach((id, idx) => {
      const t = taskMap.get(id);
      if (t) t.order = idx;
    });

    const switchedToManual = el.sortBy.value !== "manual";
    if (switchedToManual) {
      el.sortBy.value = "manual";
      saveCurrentSort("manual");
      syncViewTabsUI();
    }

    selectedTaskId = sourceId;
    recentlyArrivedTaskId = sourceId;
    persistTasks();
    render();
    scrollToSelected();
    setTimeout(() => {
      if (recentlyArrivedTaskId === sourceId) recentlyArrivedTaskId = null;
    }, 950);
    focusActiveView();

    return { moved: true, switchedToManual };
  }

  function moveSelectedTaskByKey(delta) {
    if (!selectedTaskId || (delta !== -1 && delta !== 1)) return;

    let groupList = null;
    if (currentView === "list") {
      if (el.filterStatus.value === "archived") return;
      groupList = getFilteredTasks();
    } else if (currentView === "today") {
      const { overdue, dayPending, undated } = getTodayBuckets();
      const candidates = [overdue, dayPending];
      if (todayShowUndated) candidates.push(undated);
      groupList = candidates.find(list => list.some(t => t.id === selectedTaskId)) || null;
    } else if (currentView === "week") {
      const { days, byDate, overdueOutside, undated } = getWeekData();
      const candidates = [...days.map(d => byDate[d.dateStr]), overdueOutside, undated];
      groupList = candidates.find(list => list.some(t => t.id === selectedTaskId)) || null;
    }

    if (!groupList || groupList.length < 2) return;
    const idx = groupList.findIndex(t => t.id === selectedTaskId);
    const neighborIdx = idx + delta;
    if (idx === -1 || neighborIdx < 0 || neighborIdx >= groupList.length) return;

    const neighbor = groupList[neighborIdx];
    const position = delta < 0 ? "before" : "after";
    const result = reorderTaskRelative(selectedTaskId, neighbor.id, position, groupList);
    if (result.switchedToManual) {
      showToast("↕ 並び替えを「手動順」に切り替えました");
    }
  }

  // --- イベントバインド ---
  function bindEvents() {
    // ビュー切替タブ
    el.viewTabs.forEach(tab => {
      tab.addEventListener("click", () => setView(tab.dataset.view));
    });

    // ヘッダーのアーカイブピル
    el.statsArchived.addEventListener("click", openArchiveListView);

    // フィルター変更
    [el.searchInput, el.filterStatus, el.filterCategory, el.filterPriority].forEach(ctrl => {
      ctrl.addEventListener("input", () => {
        if (ctrl === el.filterStatus) syncViewTabsUI();
        render();
      });
      ctrl.addEventListener("change", () => {
        if (ctrl === el.filterStatus) syncViewTabsUI();
        render();
      });
    });

    el.sortBy.addEventListener("change", () => {
      saveCurrentSort(el.sortBy.value);
      syncViewTabsUI();
      render();
    });

    // 検索欄でEscape押下時
    el.searchInput.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        el.searchInput.value = "";
        render();
        focusActiveView();
      }
    });

    // 操作ボタン
    document.getElementById("btnAdd").addEventListener("click", () => openModal());
    document.getElementById("btnToggle").addEventListener("click", () => {
      if (selectedTaskId) toggleTask(selectedTaskId);
      else alert("タスクを選択してください。");
    });
    document.getElementById("btnEdit").addEventListener("click", () => {
      const t = tasks.find(x => x.id === selectedTaskId);
      if (t) openModal(t);
      else alert("編集するタスクを選択してください。");
    });
    document.getElementById("btnDelete").addEventListener("click", () => {
      if (selectedTaskId) deleteTask(selectedTaskId);
      else alert("削除するタスクを選択してください。");
    });

    // 完了整理モーダル
    el.btnCleanup.addEventListener("click", openCleanupModal);
    document.getElementById("btnCleanupClose").addEventListener("click", closeCleanupModal);
    document.getElementById("btnCleanupDone").addEventListener("click", closeCleanupModal);
    el.cleanupModalBackdrop.addEventListener("click", (e) => {
      if (e.target === el.cleanupModalBackdrop) closeCleanupModal();
    });
    document.querySelectorAll('input[name="cleanupScope"]').forEach(radio => {
      radio.addEventListener("change", updateCleanupModalCounts);
    });
    el.cleanupOlderDays.addEventListener("input", () => {
      const olderRadio = document.querySelector('input[name="cleanupScope"][value="older"]');
      if (olderRadio) olderRadio.checked = true;
      updateCleanupModalCounts();
    });
    el.btnBulkArchive.addEventListener("click", handleBulkArchive);
    el.btnBulkDelete.addEventListener("click", handleBulkDelete);
    el.btnViewArchived.addEventListener("click", openArchiveListView);
    el.btnExportArchived.addEventListener("click", handleExportArchived);
    el.btnPurgeArchived.addEventListener("click", handlePurgeArchived);

    // アーカイブバナー内ボタン
    el.btnRestoreSelected.addEventListener("click", () => {
      if (selectedTaskId) restoreTask(selectedTaskId);
    });
    el.btnPurgeArchivedBanner.addEventListener("click", handlePurgeArchived);
    el.btnExitArchive.addEventListener("click", () => {
      el.filterStatus.value = "all";
      syncViewTabsUI();
      render();
      focusActiveView();
    });

    // ファイル連携バー
    el.btnResolveConflict.addEventListener("click", () => openConflictModal());
    el.btnOpenFile.addEventListener("click", handleConnectOpenFile);
    el.btnCreateFile.addEventListener("click", handleConnectCreateFile);
    el.btnCloudSync.addEventListener("click", openCloudModal);
    el.btnReconnect.addEventListener("click", handleReconnectLastFile);
    el.btnReloadFile.addEventListener("click", handleReloadFile);
    el.btnDisconnectFile.addEventListener("click", handleDisconnectFile);

    // クラウド同期設定モーダル
    el.btnCloudClose.addEventListener("click", closeCloudModal);
    el.btnCloudCancel.addEventListener("click", closeCloudModal);
    el.cloudModalBackdrop.addEventListener("click", (e) => {
      if (e.target === el.cloudModalBackdrop) closeCloudModal();
    });
    el.cloudSyncForm.addEventListener("submit", handleCloudConnectSubmit);
    el.btnCloudDisconnectModal.addEventListener("click", handleDisconnectFile);
    el.btnToggleCloudToken.addEventListener("click", () => {
      const showing = el.inputCloudToken.type === "text";
      el.inputCloudToken.type = showing ? "password" : "text";
      el.btnToggleCloudToken.textContent = showing ? "表示" : "隠す";
    });

    // 競合解決モーダル
    el.btnConflictClose.addEventListener("click", closeConflictModal);
    el.btnConflictCancel.addEventListener("click", closeConflictModal);
    el.conflictModalBackdrop.addEventListener("click", (e) => {
      if (e.target === el.conflictModalBackdrop) closeConflictModal();
    });
    el.btnConflictReload.addEventListener("click", handleConflictReload);
    el.btnConflictBackup.addEventListener("click", exportBackup);
    el.btnConflictOverwrite.addEventListener("click", handleConflictOverwrite);

    // タブ復帰・ウィンドウフォーカス時に外部でのファイル更新を自動検知
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") {
        checkAndApplyExternalUpdate(false);
      }
    });
    window.addEventListener("focus", () => {
      checkAndApplyExternalUpdate(false);
    });

    window.addEventListener("beforeunload", (e) => {
      if (S.getSyncState().isWritingFile) {
        e.preventDefault();
        e.returnValue = "";
      }
    });

    // バックアップ
    document.getElementById("btnExport").addEventListener("click", exportBackup);
    document.getElementById("btnImport").addEventListener("click", () => el.importFileInput.click());
    el.importFileInput.addEventListener("change", (e) => {
      importBackup(e.target.files[0]);
      e.target.value = "";
    });

    // 一覧テーブルクリック
    el.tbody.addEventListener("click", (e) => {
      const tr = e.target.closest("tr");
      if (!tr) return;
      const id = tr.dataset.id;
      selectedTaskId = id;

      const actionBtn = e.target.closest("[data-action]");
      if (actionBtn) {
        const action = actionBtn.dataset.action;
        if (action === "toggle") toggleTask(id);
        else if (action === "archive") archiveTask(id);
        else if (action === "restore") restoreTask(id);
        else if (action === "edit") {
          const t = tasks.find(x => x.id === id);
          if (t) openModal(t);
        } else if (action === "delete") deleteTask(id);
        return;
      }
      render();
      focusActiveView();
    });

    el.tbody.addEventListener("dblclick", (e) => {
      const tr = e.target.closest("tr");
      if (!tr || e.target.closest("[data-action]")) return;
      const t = tasks.find(x => x.id === tr.dataset.id);
      if (t) openModal(t);
    });

    // 一覧テーブル ドラッグ＆ドロップ手動並び替え
    el.tbody.addEventListener("dragstart", (e) => {
      if (el.filterStatus.value === "archived") {
        e.preventDefault();
        return;
      }
      if (e.target.closest("button, a, input, select, textarea")) {
        e.preventDefault();
        return;
      }
      const tr = e.target.closest("tr[data-id]");
      if (!tr) return;
      draggedTaskId = tr.dataset.id;
      dragSourceContext = "list";
      dragSourceGroup = "list";
      tr.classList.add("dragging");
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", draggedTaskId);
      }
    });

    el.tbody.addEventListener("dragend", () => {
      resetDragState();
    });

    el.tbody.addEventListener("dragover", (e) => {
      if (dragSourceContext !== "list" || !draggedTaskId) return;
      const tr = e.target.closest("tr[data-id]");
      if (!tr || tr.dataset.id === draggedTaskId) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
      el.tbody.querySelectorAll(".drop-before, .drop-after").forEach(n => {
        n.classList.remove("drop-before", "drop-after");
      });
      const pos = getDropPosition(tr, e.clientY);
      tr.classList.add(pos === "before" ? "drop-before" : "drop-after");
    });

    el.tbody.addEventListener("dragleave", (e) => {
      if (!el.tbody.contains(e.relatedTarget)) {
        el.tbody.querySelectorAll(".drop-before, .drop-after").forEach(n => {
          n.classList.remove("drop-before", "drop-after");
        });
      }
    });

    el.tbody.addEventListener("drop", (e) => {
      if (dragSourceContext !== "list") return;
      const tr = e.target.closest("tr[data-id]");
      if (!tr) {
        resetDragState();
        return;
      }
      e.preventDefault();
      const sourceId = draggedTaskId || (e.dataTransfer ? e.dataTransfer.getData("text/plain") : "");
      const targetId = tr.dataset.id;
      const pos = getDropPosition(tr, e.clientY);
      resetDragState();
      if (!sourceId || !targetId || sourceId === targetId) return;
      const result = reorderTaskRelative(sourceId, targetId, pos, getFilteredTasks());
      if (result.switchedToManual) {
        showToast("↕ 並び替えを「手動順」に切り替えました");
      }
    });

    // 日次ビューイベント委譲
    el.todayWrap.addEventListener("click", (e) => {
      const actionBtn = e.target.closest("[data-action]");
      if (actionBtn) {
        const action = actionBtn.dataset.action;
        if (action === "day-prev") {
          dayOffset--;
          render();
          focusActiveView();
          return;
        }
        if (action === "day-today") {
          dayOffset = 0;
          render();
          focusActiveView();
          return;
        }
        if (action === "day-next") {
          dayOffset++;
          render();
          focusActiveView();
          return;
        }
        if (action === "add-for-date") {
          openModal(null, actionBtn.dataset.date || getDailyTargetDateStr());
          return;
        }
        if (action === "reschedule-all-overdue") {
          rescheduleAllOverdueToDate(actionBtn.dataset.targetDate || U.formatDate(new Date()));
          return;
        }
        if (action === "reschedule-day-pending") {
          rescheduleDatePendingTo(actionBtn.dataset.fromDate, actionBtn.dataset.targetDate);
          return;
        }
      }

      const card = e.target.closest(".today-task-card");
      if (!card) return;
      const id = card.dataset.id;
      selectedTaskId = id;

      if (actionBtn) {
        const action = actionBtn.dataset.action;
        if (action === "toggle") toggleTask(id);
        else if (action === "move-date") rescheduleTask(id, actionBtn.dataset.date || U.formatDate(new Date()));
        else if (action === "move-today") rescheduleTask(id, U.formatDate(new Date()));
        else if (action === "archive") archiveTask(id);
        else if (action === "edit") {
          const t = tasks.find(x => x.id === id);
          if (t) openModal(t);
        } else if (action === "delete") deleteTask(id);
        return;
      }

      render();
      focusActiveView();
    });

    el.todayWrap.addEventListener("dblclick", (e) => {
      const card = e.target.closest(".today-task-card");
      if (!card || e.target.closest("[data-action]")) return;
      const t = tasks.find(x => x.id === card.dataset.id);
      if (t) openModal(t);
    });

    el.todayWrap.addEventListener(
      "toggle",
      (e) => {
        if (e.target && e.target.id === "todayUndatedDetails") {
          todayShowUndated = e.target.open;
          const summarySpan = e.target.querySelector(".today-collapsible-summary span:last-child");
          if (summarySpan) summarySpan.textContent = todayShowUndated ? "▲ 閉じる" : "▼ 開く";
        }
      },
      true
    );

    // 今日ビュー ドラッグ＆ドロップ手動並び替え（＋今日セクションへのドロップ移動）
    el.todayWrap.addEventListener("dragstart", (e) => {
      if (e.target.closest("button, a, input, select, textarea")) {
        e.preventDefault();
        return;
      }
      const card = e.target.closest('.today-task-card[draggable="true"]');
      if (!card) return;
      draggedTaskId = card.dataset.id;
      dragSourceContext = "today";
      dragSourceGroup = card.dataset.group || "";
      card.classList.add("dragging");
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", draggedTaskId);
      }
    });

    el.todayWrap.addEventListener("dragend", () => {
      resetDragState();
    });

    el.todayWrap.addEventListener("dragover", (e) => {
      if (dragSourceContext !== "today" || !draggedTaskId) return;
      const targetCard = e.target.closest('.today-task-card[draggable="true"]');
      const todaySection = e.target.closest('.today-section[data-drop-today="true"]');

      const canMoveToToday = dragSourceGroup === "overdue" || dragSourceGroup === "undated";

      if (targetCard && targetCard.dataset.id !== draggedTaskId) {
        const targetGroup = targetCard.dataset.group || "";
        const sameGroup = targetGroup === dragSourceGroup;
        const crossToToday = targetGroup === "today" && canMoveToToday;
        if (sameGroup || crossToToday) {
          e.preventDefault();
          if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
          el.todayWrap
            .querySelectorAll(".drop-before, .drop-after, .drag-over")
            .forEach(n => n.classList.remove("drop-before", "drop-after", "drag-over"));
          const pos = getDropPosition(targetCard, e.clientY);
          targetCard.classList.add(pos === "before" ? "drop-before" : "drop-after");
          if (crossToToday && todaySection) todaySection.classList.add("drag-over");
          return;
        }
      }

      if (todaySection && canMoveToToday) {
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
        el.todayWrap
          .querySelectorAll(".drop-before, .drop-after, .drag-over")
          .forEach(n => n.classList.remove("drop-before", "drop-after", "drag-over"));
        todaySection.classList.add("drag-over");
      }
    });

    el.todayWrap.addEventListener("dragleave", (e) => {
      if (!el.todayWrap.contains(e.relatedTarget)) {
        el.todayWrap
          .querySelectorAll(".drop-before, .drop-after, .drag-over")
          .forEach(n => n.classList.remove("drop-before", "drop-after", "drag-over"));
      }
    });

    el.todayWrap.addEventListener("drop", (e) => {
      if (dragSourceContext !== "today") return;
      const sourceId = draggedTaskId || (e.dataTransfer ? e.dataTransfer.getData("text/plain") : "");
      const sourceGroup = dragSourceGroup;
      const targetCard = e.target.closest('.today-task-card[draggable="true"]');
      const todaySection = e.target.closest('.today-section[data-drop-today="true"]');
      const pos = targetCard ? getDropPosition(targetCard, e.clientY) : "after";
      resetDragState();

      if (!sourceId) return;
      const { targetDateStr, overdue, dayPending, undated } = getTodayBuckets();
      const groupMap = { overdue, today: dayPending, undated };
      const canMoveToToday = sourceGroup === "overdue" || sourceGroup === "undated";

      if (targetCard && targetCard.dataset.id !== sourceId) {
        const targetGroup = targetCard.dataset.group || "";
        if (targetGroup === sourceGroup) {
          e.preventDefault();
          const result = reorderTaskRelative(
            sourceId,
            targetCard.dataset.id,
            pos,
            groupMap[targetGroup] || []
          );
          if (result.switchedToManual) {
            showToast("↕ 並び替えを「手動順」に切り替えました");
          }
          return;
        }
        if (targetGroup === "today" && canMoveToToday) {
          e.preventDefault();
          const task = tasks.find(t => t.id === sourceId);
          if (!task) return;
          task.dueDate = targetDateStr;
          const result = reorderTaskRelative(sourceId, targetCard.dataset.id, pos, dayPending);
          if (!result.moved) {
            selectedTaskId = task.id;
            persistTasks();
            render();
            focusActiveView();
          }
          showToast(`📅 「${task.title}」の期限を ${U.formatShortDateJP(targetDateStr)} へ移動しました`);
          return;
        }
      }

      if (todaySection && canMoveToToday) {
        e.preventDefault();
        rescheduleTask(sourceId, targetDateStr);
      }
    });

    // 週次カレンダーイベント委譲
    el.weekWrap.addEventListener("click", (e) => {
      const actionBtn = e.target.closest("[data-action]");
      if (actionBtn) {
        const action = actionBtn.dataset.action;
        if (action === "week-prev") {
          weekOffset--;
          render();
          focusActiveView();
          return;
        }
        if (action === "week-today") {
          weekOffset = 0;
          render();
          focusActiveView();
          return;
        }
        if (action === "week-next") {
          weekOffset++;
          render();
          focusActiveView();
          return;
        }
        if (action === "add-for-date") {
          openModal(null, actionBtn.dataset.date || "");
          return;
        }
        if (action === "reschedule-all-overdue") {
          rescheduleAllOverdueToDate(actionBtn.dataset.targetDate || U.formatDate(new Date()));
          return;
        }
      }

      const card = e.target.closest(".week-card");
      if (!card) return;
      const id = card.dataset.id;
      selectedTaskId = id;

      if (actionBtn && actionBtn.dataset.action === "toggle") {
        toggleTask(id);
        return;
      }

      render();
      focusActiveView();
    });

    el.weekWrap.addEventListener("dblclick", (e) => {
      const card = e.target.closest(".week-card");
      if (!card || e.target.closest("[data-action]")) return;
      const t = tasks.find(x => x.id === card.dataset.id);
      if (t) openModal(t);
    });

    el.weekWrap.addEventListener("change", (e) => {
      if (e.target && e.target.id === "weekShowCompletedToggle") {
        weekShowCompleted = e.target.checked;
        render();
        focusActiveView();
      }
    });

    // 週次カレンダー ドラッグ＆ドロップ（期限変更＆同日/シェルフ内の手動並び替え）
    el.weekWrap.addEventListener("dragstart", (e) => {
      if (e.target.closest("button, a, input, select, textarea")) {
        e.preventDefault();
        return;
      }
      const card = e.target.closest(".week-card");
      if (!card) return;
      const col = card.closest(".week-day-col[data-drop-date]");
      const shelf = card.closest(".week-shelf[data-shelf-group]");
      draggedTaskId = card.dataset.id;
      dragSourceContext = "week";
      dragSourceGroup = col
        ? "date:" + col.dataset.dropDate
        : shelf
          ? "shelf:" + shelf.dataset.shelfGroup
          : "";
      card.classList.add("dragging");
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", draggedTaskId);
      }
    });

    el.weekWrap.addEventListener("dragend", () => {
      resetDragState();
    });

    el.weekWrap.addEventListener("dragover", (e) => {
      if (dragSourceContext !== "week" || !draggedTaskId) return;
      const col = e.target.closest(".week-day-col[data-drop-date]");
      const shelf = e.target.closest(".week-shelf[data-shelf-group]");
      const targetCard = e.target.closest(".week-card");

      if (col) {
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
        el.weekWrap
          .querySelectorAll(".drop-before, .drop-after, .drag-over")
          .forEach(n => n.classList.remove("drop-before", "drop-after", "drag-over"));
        col.classList.add("drag-over");
        if (targetCard && col.contains(targetCard) && targetCard.dataset.id !== draggedTaskId) {
          const pos = getDropPosition(targetCard, e.clientY);
          targetCard.classList.add(pos === "before" ? "drop-before" : "drop-after");
        }
        return;
      }

      if (
        shelf &&
        dragSourceGroup === "shelf:" + shelf.dataset.shelfGroup &&
        targetCard &&
        shelf.contains(targetCard) &&
        targetCard.dataset.id !== draggedTaskId
      ) {
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
        el.weekWrap
          .querySelectorAll(".drop-before, .drop-after, .drag-over")
          .forEach(n => n.classList.remove("drop-before", "drop-after", "drag-over"));
        const pos = getDropPosition(targetCard, e.clientY);
        targetCard.classList.add(pos === "before" ? "drop-before" : "drop-after");
      }
    });

    el.weekWrap.addEventListener("dragleave", (e) => {
      if (!el.weekWrap.contains(e.relatedTarget)) {
        el.weekWrap
          .querySelectorAll(".drop-before, .drop-after, .drag-over")
          .forEach(n => n.classList.remove("drop-before", "drop-after", "drag-over"));
      }
    });

    el.weekWrap.addEventListener("drop", (e) => {
      if (dragSourceContext !== "week") return;
      const col = e.target.closest(".week-day-col[data-drop-date]");
      const shelf = e.target.closest(".week-shelf[data-shelf-group]");
      const targetCard = e.target.closest(".week-card");
      const sourceId = draggedTaskId || (e.dataTransfer ? e.dataTransfer.getData("text/plain") : "");
      const sourceGroup = dragSourceGroup;
      const pos = targetCard ? getDropPosition(targetCard, e.clientY) : "after";
      resetDragState();

      if (!sourceId) return;

      if (col) {
        e.preventDefault();
        const targetDate = col.dataset.dropDate;
        if (!targetDate) return;
        const task = tasks.find(t => t.id === sourceId);
        if (!task) return;

        if (targetCard && col.contains(targetCard) && targetCard.dataset.id !== sourceId) {
          const { byDate } = getWeekData();
          const dayTasks = byDate[targetDate] || [];
          const dateChanged = task.dueDate !== targetDate;
          if (dateChanged) {
            task.dueDate = targetDate;
          }
          const result = reorderTaskRelative(sourceId, targetCard.dataset.id, pos, dayTasks);
          if (!result.moved && dateChanged) {
            selectedTaskId = task.id;
            persistTasks();
            render();
            focusActiveView();
          }
          if (dateChanged) {
            showToast(`📅 「${task.title}」の期限を ${U.formatShortDateJP(targetDate)} に変更しました`);
          } else if (result.switchedToManual) {
            showToast("↕ 並び替えを「手動順」に切り替えました");
          }
          return;
        }

        rescheduleTask(sourceId, targetDate);
        return;
      }

      if (
        shelf &&
        sourceGroup === "shelf:" + shelf.dataset.shelfGroup &&
        targetCard &&
        shelf.contains(targetCard) &&
        targetCard.dataset.id !== sourceId
      ) {
        e.preventDefault();
        const { overdueOutside, undated } = getWeekData();
        const shelfList = shelf.dataset.shelfGroup === "overdueOutside" ? overdueOutside : undated;
        const result = reorderTaskRelative(sourceId, targetCard.dataset.id, pos, shelfList);
        if (result.switchedToManual) {
          showToast("↕ 並び替えを「手動順」に切り替えました");
        }
      }
    });

    // 追加・編集モーダル内イベント
    document.getElementById("btnModalClose").addEventListener("click", closeModal);
    document.getElementById("btnCancelModal").addEventListener("click", closeModal);
    el.modalBackdrop.addEventListener("click", (e) => {
      if (e.target === el.modalBackdrop) closeModal();
    });
    el.taskForm.addEventListener("submit", handleSaveForm);
    el.inputIsRoutine.addEventListener("change", updateRoutineVisibility);

    // クイック期限ボタン
    document.querySelectorAll("[data-days]").forEach(btn => {
      btn.addEventListener("click", () => {
        el.inputDueDate.value = U.addDaysStr(U.formatDate(new Date()), parseInt(btn.dataset.days, 10));
      });
    });
    document.getElementById("btnClearDue").addEventListener("click", () => {
      el.inputDueDate.value = "";
    });

    // クイック所要時間ボタン
    document.querySelectorAll("[data-min]").forEach(btn => {
      btn.addEventListener("click", () => {
        const min = parseInt(btn.dataset.min, 10);
        el.inputDuration.value = min > 0 ? min : "";
      });
    });

    // ルーチンプリセット
    document.querySelectorAll(".routine-preset").forEach(btn => {
      btn.addEventListener("click", () => {
        el.inputRoutineVal.value = btn.dataset.val;
        el.inputRoutineUnit.value = btn.dataset.unit;
      });
    });

    // グローバルキーボードショートカット
    document.addEventListener("keydown", (e) => {
      const isTaskModalOpen = el.modalBackdrop.classList.contains("open");
      const isCleanupModalOpen = el.cleanupModalBackdrop.classList.contains("open");
      const isConflictModalOpen = el.conflictModalBackdrop.classList.contains("open");
      const isCloudModalOpen = el.cloudModalBackdrop.classList.contains("open");
      const activeTag = document.activeElement ? document.activeElement.tagName.toLowerCase() : "";
      const isTyping = ["input", "textarea", "select"].includes(activeTag);

      if (isCloudModalOpen) {
        if (e.key === "Escape") {
          e.preventDefault();
          closeCloudModal();
        }
        return;
      }

      if (isConflictModalOpen) {
        if (e.key === "Escape") {
          e.preventDefault();
          closeConflictModal();
        }
        return;
      }

      if (isTaskModalOpen) {
        if (e.key === "Escape") {
          e.preventDefault();
          closeModal();
        } else if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
          e.preventDefault();
          handleSaveForm();
        }
        return;
      }

      if (isCleanupModalOpen) {
        if (e.key === "Escape") {
          e.preventDefault();
          closeCleanupModal();
        }
        return;
      }

      // Alt + N (新規追加)
      if (e.altKey && e.key.toLowerCase() === "n") {
        e.preventDefault();
        openModal();
        return;
      }

      // Alt + F (検索)
      if (e.altKey && e.key.toLowerCase() === "f") {
        e.preventDefault();
        el.searchInput.focus();
        el.searchInput.select();
        return;
      }

      // Alt + 1~6 (状態フィルター、自動的に一覧ビューへ切替)
      if (e.altKey && ["1", "2", "3", "4", "5", "6"].includes(e.key)) {
        e.preventDefault();
        const map = ["all", "pending", "completed", "overdue", "routine", "archived"];
        el.filterStatus.value = map[parseInt(e.key, 10) - 1];
        if (currentView !== "list") {
          currentView = "list";
          saveCurrentView("list");
        }
        syncViewTabsUI();
        render();
        focusActiveView();
        return;
      }

      // 入力中でない場合のキー操作
      if (!isTyping) {
        // Ctrl + Z (直前の完了を元に戻す)
        if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "z") {
          if (lastUndoAction) {
            e.preventDefault();
            undoCompleteAction(lastUndoAction);
          }
          return;
        }

        if (!e.ctrlKey && !e.metaKey && !e.altKey) {
          if (e.key === "1") {
            e.preventDefault();
            setView("list");
            return;
          }
          if (e.key === "2") {
            e.preventDefault();
            setView("today");
            return;
          }
          if (e.key === "3") {
            e.preventDefault();
            setView("week");
            return;
          }
        }

        if (e.altKey && !e.ctrlKey && !e.metaKey && e.key === "ArrowUp") {
          e.preventDefault();
          moveSelectedTaskByKey(-1);
          return;
        }
        if (e.altKey && !e.ctrlKey && !e.metaKey && e.key === "ArrowDown") {
          e.preventDefault();
          moveSelectedTaskByKey(1);
          return;
        }

        if (e.key.toLowerCase() === "t" && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault();
          if (currentView === "week") {
            weekOffset = 0;
            render();
            focusActiveView();
          } else if (currentView === "today") {
            dayOffset = 0;
            render();
            focusActiveView();
          } else {
            dayOffset = 0;
            setView("today");
          }
        } else if (e.key.toLowerCase() === "n" && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault();
          openModal();
        } else if (e.key === "/") {
          e.preventDefault();
          el.searchInput.focus();
          el.searchInput.select();
        } else if (e.key === "ArrowDown") {
          e.preventDefault();
          moveSelection(1);
        } else if (e.key === "ArrowUp") {
          e.preventDefault();
          moveSelection(-1);
        } else if (currentView === "today" && e.key === "ArrowLeft" && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault();
          dayOffset--;
          render();
          focusActiveView();
        } else if (currentView === "today" && e.key === "ArrowRight" && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault();
          dayOffset++;
          render();
          focusActiveView();
        } else if (currentView === "week" && e.key === "ArrowLeft" && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault();
          weekOffset--;
          render();
          focusActiveView();
        } else if (currentView === "week" && e.key === "ArrowRight" && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault();
          weekOffset++;
          render();
          focusActiveView();
        } else if (e.key === " ") {
          if (activeTag === "summary") return;
          e.preventDefault();
          if (selectedTaskId) toggleTask(selectedTaskId);
        } else if (e.key === "Enter" || (e.key.toLowerCase() === "e" && !e.ctrlKey && !e.metaKey && !e.altKey)) {
          if (e.key === "Enter" && activeTag === "summary") return;
          e.preventDefault();
          const t = tasks.find(x => x.id === selectedTaskId);
          if (t) openModal(t);
        } else if (e.key === "Delete") {
          e.preventDefault();
          if (selectedTaskId) deleteTask(selectedTaskId);
        }
      }
    });
  }

  init();
})();
