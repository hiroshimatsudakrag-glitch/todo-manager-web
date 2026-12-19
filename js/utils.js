(() => {
  "use strict";

  function generateId() {
    return "t_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 7);
  }

  function formatDate(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function addDaysStr(dateStr, days) {
    const base = dateStr ? new Date(dateStr + "T00:00:00") : new Date();
    base.setDate(base.getDate() + days);
    return formatDate(base);
  }

  /**
   * 次のルーチン期限を計算
   * @param {Object} task
   * @returns {string} YYYY-MM-DD
   */
  function calculateNextDueDate(task) {
    const todayStr = formatDate(new Date());
    let baseStr = todayStr;
    if (task.routineBasis === "due" && task.dueDate) {
      baseStr = task.dueDate;
    }
    const d = new Date(baseStr + "T00:00:00");
    const val = Math.max(1, parseInt(task.routineVal, 10) || 1);
    const unit = task.routineUnit || "days";

    if (unit === "days") {
      d.setDate(d.getDate() + val);
    } else if (unit === "weeks") {
      d.setDate(d.getDate() + val * 7);
    } else if (unit === "months") {
      const targetDay = d.getDate();
      d.setMonth(d.getMonth() + val);
      // 月末補正（例: 1/31 + 1ヶ月 -> 2/28）
      if (d.getDate() !== targetDay) {
        d.setDate(0);
      }
    } else if (unit === "weekdays") {
      let added = 0;
      while (added < val) {
        d.setDate(d.getDate() + 1);
        const day = d.getDay();
        if (day !== 0 && day !== 6) {
          added++;
        }
      }
    }
    return formatDate(d);
  }

  function formatRoutineLabel(task) {
    if (!task.isRoutine) return "";
    const val = task.routineVal || 1;
    const unitMap = {
      days: val === 1 ? "毎日" : `${val}日ごと`,
      weeks: val === 1 ? "毎週" : `${val}週間ごと`,
      months: val === 1 ? "毎月" : `${val}ヶ月ごと`,
      weekdays: val === 1 ? "毎営業日" : `${val}営業日ごと`,
    };
    return unitMap[task.routineUnit] || "繰り返し";
  }

  function formatDuration(minutes) {
    const m = parseInt(minutes, 10) || 0;
    if (m <= 0) return "";
    const h = Math.floor(m / 60);
    const rem = m % 60;
    if (h > 0 && rem > 0) return `${h}時間${rem}分`;
    if (h > 0) return `${h}時間`;
    return `${rem}分`;
  }

  const WEEKDAYS_JA = ["日", "月", "火", "水", "木", "金", "土"];

  function parseDateStr(dateStr) {
    if (!dateStr || typeof dateStr !== "string") return null;
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
    if (!match) return null;
    const d = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    return Number.isNaN(d.getTime()) ? null : d;
  }

  function formatDateJP(dateStr) {
    const d = parseDateStr(dateStr);
    if (!d) return "";
    return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 (${WEEKDAYS_JA[d.getDay()]})`;
  }

  function formatShortDateJP(dateStr) {
    const d = parseDateStr(dateStr);
    if (!d) return "";
    return `${d.getMonth() + 1}/${d.getDate()} (${WEEKDAYS_JA[d.getDay()]})`;
  }

  function getWeekStart(baseDate) {
    const d = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate());
    const day = d.getDay(); // 0=Sun, 1=Mon, ...
    const diff = day === 0 ? -6 : 1 - day; // 月曜始まり
    d.setDate(d.getDate() + diff);
    return d;
  }

  function getWeekDates(weekOffset = 0) {
    const today = new Date();
    const todayStr = formatDate(today);
    const start = getWeekStart(today);
    start.setDate(start.getDate() + weekOffset * 7);
    const days = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      const dateStr = formatDate(d);
      const dow = d.getDay();
      days.push({
        dateStr,
        date: d,
        dayOfWeek: dow,
        weekdayLabel: WEEKDAYS_JA[dow],
        shortLabel: `${d.getMonth() + 1}/${d.getDate()}`,
        isToday: dateStr === todayStr,
        isSat: dow === 6,
        isSun: dow === 0,
      });
    }
    return days;
  }

  function isSameLocalDate(isoStr, targetDateStr) {
    if (!isoStr || !targetDateStr) return false;
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return false;
    return formatDate(d) === targetDateStr;
  }

  function getElapsedDays(isoOrDateStr) {
    if (!isoOrDateStr) return Infinity;
    let d = parseDateStr(isoOrDateStr);
    if (!d) {
      d = new Date(isoOrDateStr);
    }
    if (Number.isNaN(d.getTime())) return Infinity;
    const now = new Date();
    const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const targetMidnight = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    return Math.floor((todayMidnight - targetMidnight) / 86400000);
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  window.TodoUtils = {
    generateId,
    formatDate,
    addDaysStr,
    parseDateStr,
    formatDateJP,
    formatShortDateJP,
    getWeekStart,
    getWeekDates,
    isSameLocalDate,
    getElapsedDays,
    calculateNextDueDate,
    formatRoutineLabel,
    formatDuration,
    escapeHtml,
  };
})();
