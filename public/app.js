/*
 * Todo アプリ本体（ビルド不要のプレーンな JavaScript）
 *
 * - データはブラウザの localStorage に保存し、同じブラウザの別タブとも同期する
 * - 一覧は差分更新する（要素を作り直さないので、操作中のフォーカスが失われない）
 * - ユーザーの入力は必ず textContent / value で扱い、HTML として解釈させない
 */
(() => {
  'use strict';

  const STORAGE_KEY = 'tod.todos.v1';
  const MAX_TITLE_LENGTH = 200;
  const UNDO_TIMEOUT_MS = 6000;
  const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];

  const FILTERS = {
    all: () => true,
    active: (todo) => !todo.completed,
    completed: (todo) => todo.completed,
  };

  const EMPTY_MESSAGES = {
    all: 'タスクはまだありません。上の入力欄から追加しましょう。',
    active: '未完了のタスクはありません。おつかれさまでした！',
    completed: '完了済みのタスクはまだありません。',
  };

  // 固定の SVG 文字列のみ（ユーザー入力は含めない）
  const SVG_ATTRS =
    'viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"';
  const ICONS = {
    edit: `<svg ${SVG_ATTRS}><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>`,
    delete: `<svg ${SVG_ATTRS}><path d="M3 6h18"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>`,
  };

  const headerDateFormat = new Intl.DateTimeFormat('ja-JP', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    weekday: 'short',
  });

  const $ = (selector) => document.querySelector(selector);
  const els = {
    today: $('#today'),
    form: $('#new-todo-form'),
    title: $('#new-todo-title'),
    due: $('#new-todo-due'),
    toolbar: $('#toolbar'),
    toggleAll: $('#toggle-all'),
    progress: $('#progress'),
    progressFill: $('#progress-fill'),
    progressText: $('#progress-text'),
    list: $('#todo-list'),
    empty: $('#empty-message'),
    footer: $('#footer'),
    count: $('#todo-count'),
    filterLinks: document.querySelectorAll('[data-filter]'),
    clearCompleted: $('#clear-completed'),
    hint: $('#hint'),
    toast: $('#toast'),
    toastMessage: $('#toast-message'),
    toastUndo: $('#toast-undo'),
  };

  /** @typedef {{ id: string, title: string, completed: boolean, due: string | null, createdAt: number }} Todo */

  /** @type {Todo[]} */
  let todos = loadTodos();
  /** @type {'all' | 'active' | 'completed'} */
  let filter = filterFromHash();
  /** 編集中のタスク ID（編集していなければ null） */
  let editingId = null;
  /** 直前の削除を取り消すための情報 */
  let undo = null;
  /** タスク ID → 表示中の <li>（差分更新用） */
  const itemEls = new Map();

  // ---------------------------------------------------------------------------
  // 保存と読み込み
  // ---------------------------------------------------------------------------

  function loadTodos() {
    let data;
    try {
      data = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    } catch {
      return []; // 壊れたデータやストレージ無効時は空で始める
    }
    if (!Array.isArray(data)) return [];

    const seen = new Set();
    const result = [];
    for (const item of data) {
      if (!item || typeof item !== 'object' || typeof item.title !== 'string') continue;
      const title = normalizeTitle(item.title);
      if (!title) continue;
      let id = typeof item.id === 'string' && /^[\w-]{1,64}$/.test(item.id) ? item.id : createId();
      if (seen.has(id)) id = createId();
      seen.add(id);
      result.push({
        id,
        title,
        completed: item.completed === true,
        due: isDateKey(item.due) ? item.due : null,
        createdAt: Number.isFinite(item.createdAt) ? item.createdAt : Date.now(),
      });
    }
    return result;
  }

  function saveTodos() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(todos));
    } catch (error) {
      console.warn('タスクを保存できませんでした', error);
    }
  }

  // ---------------------------------------------------------------------------
  // 小さなユーティリティ
  // ---------------------------------------------------------------------------

  function createId() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }

  /** 前後の空白（全角スペースを含む）を除き、長さを制限する */
  function normalizeTitle(value) {
    return String(value).trim().slice(0, MAX_TITLE_LENGTH);
  }

  function findTodo(id) {
    return todos.find((todo) => todo.id === id);
  }

  function idOf(element) {
    return element.closest('.todo-item')?.dataset.id ?? null;
  }

  function filterFromHash() {
    const name = location.hash.replace(/^#\/?/, '');
    return Object.prototype.hasOwnProperty.call(FILTERS, name) ? name : 'all';
  }

  // 日付は "YYYY-MM-DD"（ローカル時刻）の文字列で扱う。文字列比較で前後関係が分かる。
  function toDateKey(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function dateKeyFromToday(offsetDays) {
    const date = new Date();
    date.setDate(date.getDate() + offsetDays);
    return toDateKey(date);
  }

  function parseDateKey(key) {
    const [y, m, d] = key.split('-').map(Number);
    return new Date(y, m - 1, d);
  }

  function isDateKey(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    return toDateKey(parseDateKey(value)) === value; // 2月31日のような存在しない日付を弾く
  }

  function formatShortDate(date) {
    const year = date.getFullYear() === new Date().getFullYear() ? '' : `${date.getFullYear()}/`;
    return `${year}${date.getMonth() + 1}/${date.getDate()}(${WEEKDAYS[date.getDay()]})`;
  }

  function describeDue(due, completed) {
    const today = dateKeyFromToday(0);
    let label;
    if (due === today) label = '今日';
    else if (due === dateKeyFromToday(1)) label = '明日';
    else if (due === dateKeyFromToday(-1)) label = '昨日';
    else label = formatShortDate(parseDateKey(due));

    const overdue = !completed && due < today;
    const dueToday = !completed && due === today;
    return {
      text: overdue ? `期限切れ ${label}` : `期限 ${label}`,
      state: overdue ? 'overdue' : dueToday ? 'due-today' : '',
    };
  }

  // ---------------------------------------------------------------------------
  // データの変更（変更したら必ず commit で保存・再描画する）
  // ---------------------------------------------------------------------------

  function commit() {
    saveTodos();
    render();
  }

  function addTodo(title, due) {
    todos.push({ id: createId(), title, completed: false, due, createdAt: Date.now() });
    commit();
  }

  function setCompleted(id, completed) {
    const todo = findTodo(id);
    if (!todo || todo.completed === completed) return;
    todo.completed = completed;
    commit();
  }

  function setAllCompleted(completed) {
    for (const todo of todos) todo.completed = completed;
    commit();
  }

  function removeTodos(ids, message) {
    const targets = new Set(ids);
    const removed = [];
    todos = todos.filter((todo, index) => {
      if (!targets.has(todo.id)) return true;
      removed.push({ todo, index });
      return false;
    });
    if (removed.length === 0) return;
    if (targets.has(editingId)) editingId = null;
    commit();
    showUndo(message, removed);
  }

  function restoreTodos(removed) {
    // 元の位置が小さい順に差し戻すと、元の並び順が再現される
    for (const { todo, index } of [...removed].sort((a, b) => a.index - b.index)) {
      if (findTodo(todo.id)) continue;
      todos.splice(Math.min(index, todos.length), 0, todo);
    }
    commit();
  }

  // ---------------------------------------------------------------------------
  // 編集
  // ---------------------------------------------------------------------------

  function startEdit(id) {
    if (!findTodo(id)) return;
    if (editingId !== null && editingId !== id) finishEdit(true);
    editingId = id;
    render();
    const input = itemEls.get(id)?.querySelector('.edit-title');
    if (input) {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }
  }

  function finishEdit(save) {
    const id = editingId;
    if (id === null) return;
    const todo = findTodo(id);
    const form = itemEls.get(id)?.querySelector('.edit-form');
    editingId = null;

    if (!save || !todo || !form) {
      render();
      return;
    }

    const title = normalizeTitle(form.querySelector('.edit-title').value);
    const due = form.querySelector('.edit-due').value;
    if (!title) {
      // 名前を空にして保存したら削除扱い（トーストから元に戻せる）
      removeTodos([id], `「${todo.title}」を削除しました`);
      return;
    }
    todo.title = title;
    todo.due = isDateKey(due) ? due : null;
    commit();
  }

  // ---------------------------------------------------------------------------
  // 元に戻す（トースト）
  // ---------------------------------------------------------------------------

  function showUndo(message, removed) {
    if (undo) clearTimeout(undo.timer);
    undo = { removed, timer: 0 };
    els.toastMessage.textContent = message;
    els.toast.classList.add('is-visible');
    scheduleUndoExpiry();
  }

  function scheduleUndoExpiry() {
    if (!undo) return;
    clearTimeout(undo.timer);
    undo.timer = setTimeout(hideUndo, UNDO_TIMEOUT_MS);
  }

  function pauseUndoExpiry() {
    if (undo) clearTimeout(undo.timer);
  }

  function hideUndo() {
    if (undo) clearTimeout(undo.timer);
    undo = null;
    els.toast.classList.remove('is-visible');
  }

  // ---------------------------------------------------------------------------
  // 描画
  // ---------------------------------------------------------------------------

  function render() {
    const savedFocus = captureFocus();
    const hadFocus = hasUsableFocus();

    const visible = todos.filter(FILTERS[filter]);
    const completedCount = todos.filter((todo) => todo.completed).length;
    const activeCount = todos.length - completedCount;
    const hasTodos = todos.length > 0;

    renderList(visible);

    els.empty.hidden = visible.length > 0;
    els.empty.textContent = hasTodos ? EMPTY_MESSAGES[filter] : EMPTY_MESSAGES.all;

    els.toolbar.hidden = !hasTodos;
    els.toggleAll.checked = hasTodos && activeCount === 0;
    els.toggleAll.indeterminate = completedCount > 0 && activeCount > 0;

    const percent = hasTodos ? Math.round((completedCount / todos.length) * 100) : 0;
    els.progress.setAttribute('aria-valuenow', String(percent));
    els.progressFill.style.width = `${percent}%`;
    els.progressText.textContent = `${completedCount} / ${todos.length} 完了`;

    els.footer.hidden = !hasTodos;
    els.hint.hidden = !hasTodos;
    els.count.textContent = `残り ${activeCount} 件`;
    els.clearCompleted.hidden = completedCount === 0;
    for (const link of els.filterLinks) {
      if (link.dataset.filter === filter) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }

    document.title = activeCount > 0 ? `(${activeCount}) Todo` : 'Todo';

    // 操作していた要素が消えた（削除・絞り込み・非表示）ときは近くの要素へフォーカスを移す
    if (hadFocus && !hasUsableFocus()) {
      if (savedFocus) restoreFocus(savedFocus);
      else els.title.focus();
    }
  }

  function renderList(visible) {
    const visibleIds = new Set(visible.map((todo) => todo.id));
    for (const [id, li] of itemEls) {
      if (!visibleIds.has(id)) {
        li.remove();
        itemEls.delete(id);
      }
    }

    visible.forEach((todo, index) => {
      let li = itemEls.get(todo.id);
      if (!li) {
        li = document.createElement('li');
        li.className = 'todo-item';
        li.dataset.id = todo.id;
        li.dataset.testid = 'todo-item';
        itemEls.set(todo.id, li);
      }
      updateItem(li, todo);
      const current = els.list.children[index];
      if (current !== li) els.list.insertBefore(li, current ?? null);
    });
  }

  function updateItem(li, todo) {
    const editing = todo.id === editingId;
    const wasEditing = li.classList.contains('editing');
    li.classList.toggle('completed', todo.completed);
    li.classList.toggle('editing', editing);

    if (editing) {
      if (!wasEditing) li.replaceChildren(createEditForm(todo));
      return;
    }
    if (wasEditing || !li.firstElementChild) li.replaceChildren(...createView(todo.id));
    fillView(li, todo);
  }

  function createView(id) {
    const titleId = `todo-title-${id}`;

    const toggle = document.createElement('input');
    toggle.type = 'checkbox';
    toggle.className = 'check todo-toggle';
    toggle.dataset.focusKey = 'toggle';
    toggle.setAttribute('aria-labelledby', titleId);

    const title = document.createElement('span');
    title.className = 'todo-title';
    title.id = titleId;

    const due = document.createElement('time');
    due.className = 'todo-due';

    const body = document.createElement('div');
    body.className = 'todo-body';
    body.append(title, due);

    return [toggle, body, createIconButton('edit', '編集'), createIconButton('delete', '削除')];
  }

  function createIconButton(kind, tooltip) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `icon-btn ${kind}`;
    button.title = tooltip;
    button.dataset.focusKey = kind;
    button.innerHTML = ICONS[kind];
    return button;
  }

  function fillView(li, todo) {
    const toggle = li.querySelector('.todo-toggle');
    const title = li.querySelector('.todo-title');
    const due = li.querySelector('.todo-due');

    toggle.checked = todo.completed;
    if (title.textContent !== todo.title) title.textContent = todo.title;

    if (todo.due) {
      const { text, state } = describeDue(todo.due, todo.completed);
      due.hidden = false;
      due.dateTime = todo.due;
      due.textContent = text;
      due.className = state ? `todo-due ${state}` : 'todo-due';
    } else {
      due.hidden = true;
      due.textContent = '';
      due.removeAttribute('datetime');
      due.className = 'todo-due';
    }

    li.querySelector('.icon-btn.edit').setAttribute('aria-label', `「${todo.title}」を編集`);
    li.querySelector('.icon-btn.delete').setAttribute('aria-label', `「${todo.title}」を削除`);
  }

  function createEditForm(todo) {
    const form = document.createElement('form');
    form.className = 'edit-form';
    form.noValidate = true;

    const title = document.createElement('input');
    title.type = 'text';
    title.className = 'field edit-title';
    title.value = todo.title;
    title.maxLength = MAX_TITLE_LENGTH;
    title.autocomplete = 'off';
    title.setAttribute('aria-label', 'タスク名');

    const due = document.createElement('input');
    due.type = 'date';
    due.className = 'field edit-due';
    due.value = todo.due ?? '';
    due.setAttribute('aria-label', '期限');

    const save = document.createElement('button');
    save.type = 'submit';
    save.className = 'btn btn-primary btn-small';
    save.textContent = '保存';

    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'btn btn-ghost btn-small';
    cancel.dataset.action = 'cancel-edit';
    cancel.textContent = 'キャンセル';

    // 編集が終わったら、このタスクの「編集」ボタンにフォーカスを戻す
    for (const control of [title, due, save, cancel]) control.dataset.focusKey = 'edit';

    form.append(title, due, save, cancel);
    return form;
  }

  function renderToday() {
    const now = new Date();
    els.today.textContent = headerDateFormat.format(now);
    els.today.dateTime = toDateKey(now);
  }

  // ---------------------------------------------------------------------------
  // フォーカス管理（キーボード操作のため）
  // ---------------------------------------------------------------------------

  function hasUsableFocus() {
    const active = document.activeElement;
    if (!active || active === document.body || active === document.documentElement) return false;
    return active.isConnected && active.getClientRects().length > 0;
  }

  function captureFocus() {
    const active = document.activeElement;
    const key = active?.dataset?.focusKey;
    const li = key ? active.closest('.todo-item') : null;
    if (!li || li.parentElement !== els.list) return null;
    return { id: li.dataset.id, key, index: Array.prototype.indexOf.call(els.list.children, li) };
  }

  function restoreFocus({ id, key, index }) {
    const items = els.list.children;
    const li = itemEls.get(id) ?? items[Math.min(index, items.length - 1)];
    const target = li?.querySelector(`[data-focus-key="${key}"]`) ?? li?.querySelector('[data-focus-key]');
    (target ?? els.title).focus();
  }

  // ---------------------------------------------------------------------------
  // イベント
  // ---------------------------------------------------------------------------

  els.form.addEventListener('submit', (event) => {
    event.preventDefault();
    const title = normalizeTitle(els.title.value);
    if (!title) {
      els.title.value = '';
      els.title.focus();
      return;
    }
    addTodo(title, isDateKey(els.due.value) ? els.due.value : null);
    els.form.reset();
    els.title.focus();
    // 「完了済み」表示のままだと追加したタスクが見えないので「すべて」に切り替える
    if (filter === 'completed') location.hash = '#/';
  });

  els.toggleAll.addEventListener('change', () => setAllCompleted(els.toggleAll.checked));

  els.clearCompleted.addEventListener('click', () => {
    const ids = todos.filter((todo) => todo.completed).map((todo) => todo.id);
    removeTodos(ids, `完了済みのタスクを ${ids.length} 件削除しました`);
  });

  els.list.addEventListener('change', (event) => {
    if (event.target.matches('.todo-toggle')) setCompleted(idOf(event.target), event.target.checked);
  });

  els.list.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    const id = idOf(button);
    if (button.matches('.icon-btn.edit')) {
      startEdit(id);
    } else if (button.matches('.icon-btn.delete')) {
      const todo = findTodo(id);
      if (todo) removeTodos([id], `「${todo.title}」を削除しました`);
    } else if (button.dataset.action === 'cancel-edit') {
      finishEdit(false);
    }
  });

  els.list.addEventListener('dblclick', (event) => {
    const title = event.target.closest('.todo-title');
    if (title) startEdit(idOf(title));
  });

  // 編集フォームの Enter（保存ボタン含む）
  els.list.addEventListener('submit', (event) => {
    event.preventDefault();
    finishEdit(true);
  });

  els.list.addEventListener('keydown', (event) => {
    // IME の変換中の Esc は変換の取り消しなので無視する
    if (event.key === 'Escape' && !event.isComposing && event.target.closest('.edit-form')) {
      event.preventDefault();
      finishEdit(false);
    }
  });

  // 編集フォームの外へフォーカスが移ったら保存する
  els.list.addEventListener('focusout', (event) => {
    const form = event.target.closest('.edit-form');
    if (!form || form.contains(event.relatedTarget) || idOf(form) !== editingId) return;
    finishEdit(true);
  });

  // 保存/キャンセルボタンを押した瞬間に入力欄のフォーカスが外れないようにする（Safari 対策）
  els.list.addEventListener('mousedown', (event) => {
    if (event.target.closest('.edit-form button')) event.preventDefault();
  });

  els.toastUndo.addEventListener('click', () => {
    if (!undo) return;
    const { removed } = undo;
    hideUndo();
    restoreTodos(removed);
    const first = [...removed].sort((a, b) => a.index - b.index)[0];
    const toggle = itemEls.get(first.todo.id)?.querySelector('.todo-toggle');
    (toggle ?? els.title).focus();
  });

  // トーストにマウスやフォーカスがある間は消さない
  els.toast.addEventListener('mouseenter', pauseUndoExpiry);
  els.toast.addEventListener('focusin', pauseUndoExpiry);
  els.toast.addEventListener('mouseleave', () => {
    if (!els.toast.contains(document.activeElement)) scheduleUndoExpiry();
  });
  els.toast.addEventListener('focusout', (event) => {
    if (!els.toast.contains(event.relatedTarget) && !els.toast.matches(':hover')) scheduleUndoExpiry();
  });

  window.addEventListener('hashchange', () => {
    if (editingId !== null) finishEdit(true);
    filter = filterFromHash();
    render();
  });

  // 別タブでの変更を反映する
  window.addEventListener('storage', (event) => {
    if (event.key !== null && event.key !== STORAGE_KEY) return;
    todos = loadTodos();
    if (editingId !== null && !findTodo(editingId)) editingId = null;
    if (editingId === null) render(); // 編集中は入力内容を守るため、編集終了時に描画する
  });

  // 日付をまたいで開きっぱなしでも「今日」「期限切れ」の表示を更新する
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    renderToday();
    if (editingId === null) render();
  });

  renderToday();
  render();
})();
