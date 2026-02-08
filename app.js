(function () {
  'use strict';

  // --- ストレージ ---
  const STORAGE_KEYS = {
    TASKS: 'daily_tasks',
    CHECKS: 'daily_checks',
  };

  function loadTasks() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEYS.TASKS)) || [];
    } catch {
      return [];
    }
  }

  function saveTasks(tasks) {
    localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(tasks));
  }

  function loadChecks() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEYS.CHECKS)) || {};
    } catch {
      return {};
    }
  }

  function saveChecks(checks) {
    localStorage.setItem(STORAGE_KEYS.CHECKS, JSON.stringify(checks));
  }

  // --- ユーティリティ ---
  function generateId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function getTodayKey() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function formatDate(date) {
    const y = date.getFullYear();
    const m = date.getMonth() + 1;
    const d = date.getDate();
    const days = ['日', '月', '火', '水', '木', '金', '土'];
    const day = days[date.getDay()];
    return `${y}年${m}月${d}日（${day}）`;
  }

  // --- DOM要素 ---
  const $ = (sel) => document.querySelector(sel);
  const headerTitle = $('#header-title');
  const headerDate = $('#header-date');
  const viewChecklist = $('#view-checklist');
  const viewManage = $('#view-manage');
  const viewSettings = $('#view-settings');
  const checklistEl = $('#checklist');
  const taskListEl = $('#task-list');
  const progressBar = $('#progress-bar');
  const progressText = $('#progress-text');
  const emptyChecklist = $('#empty-checklist');
  const emptyManage = $('#empty-manage');
  const modalOverlay = $('#modal-overlay');
  const modalTitle = $('#modal-title');
  const taskForm = $('#task-form');
  const taskNameInput = $('#task-name');
  const taskNotificationTimeInput = $('#task-notification-time');
  const btnAddTask = $('#btn-add-task');
  const btnCancel = $('#btn-cancel');
  const btnNotificationPermission = $('#btn-notification-permission');
  const notificationStatus = $('#notification-status');
  const btnTestNotification = $('#btn-test-notification');
  const testNotificationStatus = $('#test-notification-status');
  const btnResetHistory = $('#btn-reset-history');
  const tabBar = $('#tab-bar');

  // --- 状態 ---
  let tasks = loadTasks();
  let checks = loadChecks();
  let editingTaskId = null;
  let notificationTimers = [];
  let notifiedToday = new Set(); // 今日すでに通知済みのタスクIDを追跡

  // --- タブ切り替え ---
  const views = { checklist: viewChecklist, manage: viewManage, settings: viewSettings };
  const titles = { checklist: '今日のタスク', manage: 'タスク管理', settings: '設定' };

  tabBar.addEventListener('click', (e) => {
    const tab = e.target.closest('.tab');
    if (!tab) return;
    const viewName = tab.dataset.view;
    switchView(viewName);
  });

  function switchView(viewName) {
    Object.values(views).forEach((v) => v.classList.remove('active'));
    views[viewName].classList.add('active');
    tabBar.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
    tabBar.querySelector(`[data-view="${viewName}"]`).classList.add('active');
    headerTitle.textContent = titles[viewName];
  }

  // --- 日付表示 ---
  function updateDate() {
    headerDate.textContent = formatDate(new Date());
  }

  // --- チェックリスト描画 ---
  function renderChecklist() {
    const today = getTodayKey();
    const todayChecks = checks[today] || {};

    checklistEl.innerHTML = '';

    if (tasks.length === 0) {
      emptyChecklist.style.display = '';
      progressBar.parentElement.style.display = 'none';
      return;
    }

    emptyChecklist.style.display = 'none';
    progressBar.parentElement.style.display = '';

    let checkedCount = 0;

    tasks.forEach((task) => {
      const isChecked = !!todayChecks[task.id];
      if (isChecked) checkedCount++;

      const li = document.createElement('li');
      li.className = isChecked ? 'checked' : '';
      li.innerHTML = `
        <div class="checkbox" data-id="${task.id}">
          <svg viewBox="0 0 24 24"><path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41L9 16.17z"/></svg>
        </div>
        <div class="task-info">
          <div class="task-name">${escapeHtml(task.name)}</div>
          ${task.notificationTime ? `<div class="task-time">通知: ${task.notificationTime}</div>` : ''}
        </div>
      `;

      li.querySelector('.checkbox').addEventListener('click', () => toggleCheck(task.id));
      checklistEl.appendChild(li);
    });

    const progress = tasks.length > 0 ? (checkedCount / tasks.length) * 100 : 0;
    progressBar.style.setProperty('--progress', progress + '%');
    progressText.textContent = `${checkedCount} / ${tasks.length} 完了`;
  }

  function toggleCheck(taskId) {
    const today = getTodayKey();
    if (!checks[today]) checks[today] = {};
    checks[today][taskId] = !checks[today][taskId];
    if (!checks[today][taskId]) delete checks[today][taskId];
    saveChecks(checks);
    renderChecklist();
    syncNotificationDataToSW();
  }

  // --- タスク管理描画 ---
  function renderTaskList() {
    taskListEl.innerHTML = '';

    if (tasks.length === 0) {
      emptyManage.style.display = '';
      return;
    }

    emptyManage.style.display = 'none';

    tasks.forEach((task) => {
      const li = document.createElement('li');
      li.innerHTML = `
        <div class="task-info">
          <div class="task-name">${escapeHtml(task.name)}</div>
          ${task.notificationTime ? `<div class="task-time">通知: ${task.notificationTime}</div>` : ''}
        </div>
        <div class="task-actions">
          <button class="btn-edit" data-id="${task.id}" aria-label="編集">
            <svg viewBox="0 0 24 24"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04a1 1 0 000-1.41l-2.34-2.34a1 1 0 00-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg>
          </button>
          <button class="btn-delete" data-id="${task.id}" aria-label="削除">
            <svg viewBox="0 0 24 24"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg>
          </button>
        </div>
      `;

      li.querySelector('.btn-edit').addEventListener('click', () => openEditModal(task.id));
      li.querySelector('.btn-delete').addEventListener('click', () => deleteTask(task.id));
      taskListEl.appendChild(li);
    });
  }

  // --- CRUD ---
  function addTask(name, notificationTime) {
    const task = {
      id: generateId(),
      name: name.trim(),
      notificationTime: notificationTime || null,
      createdAt: new Date().toISOString(),
    };
    tasks.push(task);
    saveTasks(tasks);
    renderAll();
    scheduleNotifications();
  }

  function updateTask(id, name, notificationTime) {
    const task = tasks.find((t) => t.id === id);
    if (!task) return;
    task.name = name.trim();
    task.notificationTime = notificationTime || null;
    saveTasks(tasks);
    renderAll();
    scheduleNotifications();
  }

  function deleteTask(id) {
    if (!confirm('このタスクを削除しますか？')) return;
    tasks = tasks.filter((t) => t.id !== id);
    saveTasks(tasks);
    // チェック履歴からも削除
    Object.keys(checks).forEach((date) => {
      delete checks[date][id];
    });
    saveChecks(checks);
    renderAll();
    scheduleNotifications();
  }

  // --- モーダル ---
  function openAddModal() {
    editingTaskId = null;
    modalTitle.textContent = 'タスクを追加';
    taskNameInput.value = '';
    taskNotificationTimeInput.value = '';
    modalOverlay.classList.remove('hidden');
    setTimeout(() => taskNameInput.focus(), 100);
  }

  function openEditModal(id) {
    const task = tasks.find((t) => t.id === id);
    if (!task) return;
    editingTaskId = id;
    modalTitle.textContent = 'タスクを編集';
    taskNameInput.value = task.name;
    taskNotificationTimeInput.value = task.notificationTime || '';
    modalOverlay.classList.remove('hidden');
    setTimeout(() => taskNameInput.focus(), 100);
  }

  function closeModal() {
    modalOverlay.classList.add('hidden');
    editingTaskId = null;
    taskForm.reset();
  }

  btnAddTask.addEventListener('click', openAddModal);
  btnCancel.addEventListener('click', closeModal);

  modalOverlay.addEventListener('click', (e) => {
    if (e.target === modalOverlay) closeModal();
  });

  taskForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = taskNameInput.value.trim();
    if (!name) return;
    const notificationTime = taskNotificationTimeInput.value || null;

    if (editingTaskId) {
      updateTask(editingTaskId, name, notificationTime);
    } else {
      addTask(name, notificationTime);
    }
    closeModal();
  });

  // --- 通知 ---
  function updateNotificationUI() {
    if (!('Notification' in window)) {
      btnNotificationPermission.textContent = '非対応';
      btnNotificationPermission.disabled = true;
      btnTestNotification.disabled = true;
      notificationStatus.textContent = 'このブラウザは通知に対応していません。iPhoneの場合はホーム画面に追加してからお試しください。';
      return;
    }

    const perm = Notification.permission;
    if (perm === 'granted') {
      btnNotificationPermission.textContent = '許可済み';
      btnNotificationPermission.disabled = true;
      btnTestNotification.disabled = false;
      notificationStatus.textContent = '通知は有効です。各タスクに通知時間を設定してください。';
    } else if (perm === 'denied') {
      btnNotificationPermission.textContent = 'ブロック中';
      btnNotificationPermission.disabled = true;
      btnTestNotification.disabled = true;
      notificationStatus.textContent = 'ブラウザの設定から通知を許可してください。';
    } else {
      btnNotificationPermission.textContent = '許可する';
      btnNotificationPermission.disabled = false;
      btnTestNotification.disabled = true;
      notificationStatus.textContent = 'タスクの時間に通知を受け取るには許可が必要です。';
    }
  }

  btnNotificationPermission.addEventListener('click', async () => {
    if (!('Notification' in window)) return;
    const result = await Notification.requestPermission();
    updateNotificationUI();
    if (result === 'granted') {
      scheduleNotifications();
    }
  });

  // テスト通知
  btnTestNotification.addEventListener('click', async () => {
    testNotificationStatus.textContent = '通知を送信中...';
    try {
      await showNotification('デイリータスク', 'テスト通知です。通知は正常に動作しています！');
      testNotificationStatus.textContent = '通知を送信しました。表示されない場合はiOSの設定 > 通知を確認してください。';
    } catch (e) {
      testNotificationStatus.textContent = 'エラー: ' + e.message;
    }
  });

  // 通知表示の共通関数（Service Worker経由を優先、フォールバックあり）
  async function showNotification(title, body, tag) {
    if (!('Notification' in window) || Notification.permission !== 'granted') {
      throw new Error('通知が許可されていません');
    }

    const notificationTag = tag || 'daily-task-' + Date.now();

    // Service Worker経由での通知を試みる（バックグラウンドでも表示可能）
    if ('serviceWorker' in navigator) {
      try {
        const reg = await navigator.serviceWorker.ready;
        await reg.showNotification(title, {
          body: body,
          icon: 'icon-192.png',
          badge: 'icon-192.png',
          tag: notificationTag,
        });
        return;
      } catch (e) {
        console.log('SW notification failed, falling back:', e);
      }
    }

    // フォールバック: 直接Notification APIを使用
    new Notification(title, {
      body: body,
      icon: 'icon-192.png',
      tag: notificationTag,
    });
  }

  function scheduleNotifications() {
    // 既存タイマーをクリア
    notificationTimers.forEach((t) => clearTimeout(t));
    notificationTimers = [];

    if (!('Notification' in window) || Notification.permission !== 'granted') return;

    const now = new Date();
    const today = getTodayKey();
    const todayChecks = checks[today] || {};

    tasks.forEach((task) => {
      if (!task.notificationTime) return;
      if (todayChecks[task.id]) return; // 既にチェック済み

      const [h, m] = task.notificationTime.split(':').map(Number);
      const target = new Date();
      target.setHours(h, m, 0, 0);

      const diff = target.getTime() - now.getTime();

      if (diff > 0) {
        // 未来の通知: setTimeoutでスケジュール
        const timer = setTimeout(() => {
          fireNotificationIfNeeded(task);
        }, diff);
        notificationTimers.push(timer);
      }
    });

    // SWにデータを同期（バックグラウンド通知用）
    syncNotificationDataToSW();
  }

  // 通知を発火（重複チェック付き）
  function fireNotificationIfNeeded(task) {
    // アプリがフォアグラウンドの場合は通知しない（利用中は不要）
    if (document.visibilityState === 'visible') return;

    const currentChecks = loadChecks();
    const todayChecks = currentChecks[getTodayKey()] || {};
    if (todayChecks[task.id]) return; // チェック済みならスキップ
    if (notifiedToday.has(task.id)) return; // 今日すでに通知済み

    notifiedToday.add(task.id);
    showNotification('デイリータスク', `「${task.name}」をまだ完了していません`, 'daily-task-' + task.id);
  }

  // 1分ごとに通知時間をチェック（setTimeoutのバックアップ）
  function checkNotifications() {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;

    const now = new Date();
    const nowH = now.getHours();
    const nowM = now.getMinutes();
    const today = getTodayKey();
    const todayChecks = checks[today] || {};

    tasks.forEach((task) => {
      if (!task.notificationTime) return;
      if (todayChecks[task.id]) return;

      const [h, m] = task.notificationTime.split(':').map(Number);

      // 通知時間を過ぎている（現在時刻が通知時間以降、かつ通知時間から30分以内）
      const taskMinutes = h * 60 + m;
      const nowMinutes = nowH * 60 + nowM;
      if (nowMinutes >= taskMinutes && nowMinutes <= taskMinutes + 30) {
        fireNotificationIfNeeded(task);
      }
    });
  }

  // Service Workerにタスク・チェックデータを同期（バックグラウンド通知用）
  async function syncNotificationDataToSW() {
    if (!('caches' in window)) return;
    try {
      const cache = await caches.open('notification-data');
      const data = {
        tasks: tasks,
        checks: checks,
        notifiedToday: Array.from(notifiedToday),
      };
      await cache.put('/notification-schedule', new Response(JSON.stringify(data)));
    } catch (e) {
      console.log('Failed to sync notification data:', e);
    }
  }

  // Periodic Background Sync を登録（バックグラウンド通知用）
  async function registerPeriodicSync() {
    if (!('serviceWorker' in navigator)) return;
    try {
      const reg = await navigator.serviceWorker.ready;
      if ('periodicSync' in reg) {
        await reg.periodicSync.register('check-notifications', {
          minInterval: 60 * 1000,
        });
      }
    } catch (e) {
      console.log('Periodic sync registration failed:', e);
    }
  }

  // visibilitychange: バックグラウンド移行時にSWへデータ同期、フォアグラウンド復帰時に再スケジュール
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      // 日付が変わっていたらnotifiedTodayをリセット
      const current = getTodayKey();
      if (current !== lastDateKey) {
        notifiedToday.clear();
      }
      scheduleNotifications();
    } else {
      // バックグラウンドに移行: SWにデータを同期
      syncNotificationDataToSW();
    }
  });

  // --- 履歴リセット ---
  btnResetHistory.addEventListener('click', () => {
    if (!confirm('すべてのチェック履歴をリセットしますか？\nタスク自体は削除されません。')) return;
    checks = {};
    saveChecks(checks);
    renderChecklist();
  });

  // --- XSS対策 ---
  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  // --- 全体描画 ---
  function renderAll() {
    renderChecklist();
    renderTaskList();
  }

  // --- 日付変更チェック ---
  let lastDateKey = getTodayKey();

  function checkDateChange() {
    const current = getTodayKey();
    if (current !== lastDateKey) {
      lastDateKey = current;
      notifiedToday.clear(); // 日付変更時に通知済みセットをリセット
      updateDate();
      renderChecklist();
      scheduleNotifications();
    }
  }

  // --- Service Worker登録 ---
  async function registerSW() {
    if ('serviceWorker' in navigator) {
      try {
        await navigator.serviceWorker.register('sw.js');
      } catch (e) {
        console.log('SW registration failed:', e);
      }
    }
  }

  // --- 初期化 ---
  function init() {
    updateDate();
    renderAll();
    updateNotificationUI();
    registerSW();

    // SW登録完了後に通知をスケジュール（SWの準備を待つ）
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.ready.then(() => {
        scheduleNotifications();
        registerPeriodicSync();
      });
    } else {
      scheduleNotifications();
    }

    // 1分ごとに日付変更と通知チェック
    setInterval(() => {
      checkDateChange();
      checkNotifications();
    }, 60000);
  }

  init();
})();
