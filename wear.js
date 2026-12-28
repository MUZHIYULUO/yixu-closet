/*
 * 衣序 · 穿搭日历与闲置提醒（wear.js）
 * 本地日期补记单件/整套穿搭，可修改/删除；记录衣物 ID 与名称快照；同件每天只记一次。
 * 闲置天数默认 30 天可调；从未记录过的衣物在「闲置」页单独列出。全部离线运行。
 */
(() => {
  'use strict';
  const store = window.wardrobeStore;
  const IDLE_KEY = 'yixu-idle-days';
  const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];
  let dialog = null;
  let pickerDialog = null;
  let editDialog = null;
  let activeTab = 'calendar';
  let records = [];
  let dataItems = [];
  let dataOutfits = [];
  let selectedDate = '';
  let viewYear = 0;
  let viewMonth = 0;
  let editingId = null;
  let editingRecord = null;
  let pickerMode = 'item';
  let busy = false;

  function pad(n) { return String(n).padStart(2, '0'); }
  function formatDate(year, month, day) { return year + '-' + pad(month) + '-' + pad(day); }
  function dateFromParts(year, month, day) { return new Date(year, month - 1, day); }
  function todayParts() {
    const d = new Date();
    return { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate() };
  }
  function todayString() { const t = todayParts(); return formatDate(t.year, t.month, t.day); }
  function parseDateString(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
    if (!match) return null;
    const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
    const d = dateFromParts(year, month, day);
    if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) return null;
    return { year, month, day };
  }
  function daysBetween(dateText) {
    const parts = parseDateString(dateText);
    if (!parts) return null;
    const today = todayParts();
    const a = dateFromParts(today.year, today.month, today.day).getTime();
    const b = dateFromParts(parts.year, parts.month, parts.day).getTime();
    return Math.round((a - b) / 86400000);
  }
  function readIdleDays() {
    try {
      const n = Number(localStorage.getItem(IDLE_KEY));
      if (Number.isFinite(n) && n >= 1 && n <= 3650) return Math.round(n);
    } catch { /* ignore */ }
    return 30;
  }
  let idleDays = readIdleDays();
  function saveIdleDays(value) {
    const n = Number(value);
    if (!Number.isFinite(n) || n < 1 || n > 3650) return false;
    idleDays = Math.round(n);
    try { localStorage.setItem(IDLE_KEY, String(idleDays)); } catch { /* ignore */ }
    syncIdleInputs();
    return true;
  }
  function syncIdleInputs() {
    const a = document.getElementById('wearIdleDays');
    if (a && document.activeElement !== a) a.value = String(idleDays);
    const b = document.getElementById('settingsIdleDays');
    if (b && document.activeElement !== b) b.value = String(idleDays);
  }
  function newWearId() {
    let id;
    do {
      const tail = crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
      id = ('wear-' + tail).slice(0, 64);
    } while (records.some(record => record.id === id));
    return id;
  }
  function itemImage(item) {
    return store.itemImage ? store.itemImage(item) : (item && (item.cutout || item.photo) || '');
  }
  function makeThumb(item) {
    const box = document.createElement('span');
    box.className = 'wear-pick-pic';
    const src = itemImage(item);
    if (src && typeof window.picture === 'function') {
      box.append(window.picture(src));
    } else if (src) {
      const img = new Image();
      img.alt = '';
      img.src = src;
      box.append(img);
    } else {
      const img = new Image();
      img.alt = '';
      img.src = src || '';
      box.append(img);
    }
    return box;
  }
  function setError(el, text) { if (el) el.textContent = text || ''; }
  function setStatus(text) {
    const el = document.getElementById('wearStatus');
    if (el) el.textContent = text || '';
  }
  function closeDialog(dlg) { if (dlg && dlg.open) dlg.close(); }

  /* -------------------------------- 主对话框 -------------------------------- */

  function ensureDialog() {
    if (dialog) return dialog;
    dialog = document.createElement('dialog');
    dialog.id = 'wearDialog';
    dialog.className = 'wear-dialog';
    dialog.setAttribute('aria-labelledby', 'wearDialogTitle');
    dialog.innerHTML = `
      <div class="dialog-head"><h2 id="wearDialogTitle">穿搭日历</h2><button type="button" class="icon-btn" data-close aria-label="关闭">×</button></div>
      <div class="wear-tabs" role="tablist" aria-label="穿搭日历视图">
        <button type="button" id="wearTabCalendar" class="wear-tab active" role="tab" aria-selected="true">日历</button>
        <button type="button" id="wearTabIdle" class="wear-tab" role="tab" aria-selected="false">闲置</button>
      </div>
      <div id="wearCalendarPane" class="wear-calendar-pane">
        <div class="wear-month-bar">
          <button type="button" id="wearPrevMonth" class="icon-btn" aria-label="上个月">‹</button>
          <strong id="wearMonthLabel"></strong>
          <button type="button" id="wearNextMonth" class="icon-btn" aria-label="下个月">›</button>
          <button type="button" id="wearToday" class="pale-btn">本月</button>
        </div>
        <div class="wear-weekdays" aria-hidden="true">${WEEKDAYS.map(day => '<span>' + day + '</span>').join('')}</div>
        <div id="wearGrid" class="wear-grid" aria-label="穿搭日历月份"></div>
        <div class="wear-day-head">
          <strong id="wearDayTitle"></strong>
          <input type="date" id="wearDateInput" aria-label="选择日期">
          <span id="wearDayCount" class="note"></span>
        </div>
        <div id="wearDayList" class="wear-day-list"></div>
        <div class="wear-day-actions">
          <button type="button" id="wearAddItem" class="primary">补记单件</button>
          <button type="button" id="wearAddOutfit">补记整套</button>
        </div>
        <p id="wearStatus" class="note" role="status"></p>
      </div>
      <div id="wearIdlePane" class="wear-idle-pane" hidden>
        <label class="wear-idle-setting">闲置提醒天数
          <input type="number" id="wearIdleDays" min="1" max="3650" step="1" inputmode="numeric" aria-label="闲置天数">
          <span>天</span>
        </label>
        <p class="note">超过设定天数未记录穿着的衣物列入闲置；从未记录过的衣物单独列出。</p>
        <h3 id="wearIdleTitle">闲置超过 30 天</h3>
        <div id="wearIdleList" class="wear-item-grid"></div>
        <h3>未记录穿着</h3>
        <div id="wearUnloggedList" class="wear-item-grid"></div>
      </div>
      <p id="wearError" class="error" role="alert"></p>
      <div class="actions"><button type="button" data-close>关闭</button></div>`;
    document.body.appendChild(dialog);
    dialog.querySelectorAll('[data-close]').forEach(btn => { btn.onclick = () => dialog.close(); });
    dialog.querySelector('#wearTabCalendar').onclick = () => { activeTab = 'calendar'; render(); };
    dialog.querySelector('#wearTabIdle').onclick = () => { activeTab = 'idle'; render(); };
    dialog.querySelector('#wearPrevMonth').onclick = () => { shiftMonth(-1); };
    dialog.querySelector('#wearNextMonth').onclick = () => { shiftMonth(1); };
    dialog.querySelector('#wearToday').onclick = () => {
      const t = todayParts();
      viewYear = t.year; viewMonth = t.month;
      selectedDate = todayString();
      render();
    };
    dialog.querySelector('#wearDateInput').onchange = event => {
      const text = event.target.value;
      const parts = parseDateString(text);
      if (!parts) { event.target.value = selectedDate; return; }
      selectedDate = text;
      viewYear = parts.year; viewMonth = parts.month;
      render();
    };
    dialog.querySelector('#wearAddItem').onclick = () => openWearPicker('item');
    dialog.querySelector('#wearAddOutfit').onclick = () => openWearPicker('outfit');
    const idleInput = dialog.querySelector('#wearIdleDays');
    const onIdleChange = () => {
      if (saveIdleDays(idleInput.value)) renderIdle();
    };
    idleInput.onchange = onIdleChange;
    idleInput.oninput = () => { if (saveIdleDays(idleInput.value)) renderIdle(); };
    return dialog;
  }

  function shiftMonth(delta) {
    let year = viewYear, month = viewMonth + delta;
    if (month < 1) { month = 12; year -= 1; }
    if (month > 12) { month = 1; year += 1; }
    viewYear = year; viewMonth = month;
    render();
  }

  function renderTabs() {
    const calTab = dialog.querySelector('#wearTabCalendar');
    const idleTab = dialog.querySelector('#wearTabIdle');
    const calendar = activeTab === 'calendar';
    calTab.classList.toggle('active', calendar);
    idleTab.classList.toggle('active', !calendar);
    calTab.setAttribute('aria-selected', String(calendar));
    idleTab.setAttribute('aria-selected', String(!calendar));
    dialog.querySelector('#wearCalendarPane').hidden = !calendar;
    dialog.querySelector('#wearIdlePane').hidden = calendar;
  }

  function recordsForDate(date) {
    return records.filter(record => record && record.date === date).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  }

  function renderCalendar() {
    const label = dialog.querySelector('#wearMonthLabel');
    label.textContent = viewYear + ' 年 ' + viewMonth + ' 月';
    const grid = dialog.querySelector('#wearGrid');
    grid.replaceChildren();
    const firstWeekday = dateFromParts(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth, 0).getDate();
    const today = todayString();
    for (let i = 0; i < firstWeekday; i++) {
      const blank = document.createElement('span');
      blank.className = 'wear-day-blank';
      grid.append(blank);
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const dateText = formatDate(viewYear, viewMonth, day);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'wear-day';
      btn.dataset.date = dateText;
      btn.setAttribute('aria-label', dateText);
      const dayRecords = recordsForDate(dateText);
      if (dateText === selectedDate) btn.classList.add('selected');
      if (dateText === today) btn.classList.add('today');
      if (dayRecords.length) btn.classList.add('has-records');
      const num = document.createElement('span');
      num.className = 'wear-day-number';
      num.textContent = String(day);
      btn.append(num);
      if (dayRecords.length) {
        const dot = document.createElement('span');
        dot.className = 'wear-day-dot';
        dot.textContent = dayRecords.length > 9 ? '9+' : String(dayRecords.length);
        btn.append(dot);
      }
      btn.onclick = () => {
        selectedDate = dateText;
        render();
      };
      grid.append(btn);
    }
    const dateInput = dialog.querySelector('#wearDateInput');
    if (dateInput.value !== selectedDate) dateInput.value = selectedDate;
  }

  function renderDay() {
    const list = dialog.querySelector('#wearDayList');
    list.replaceChildren();
    const parts = parseDateString(selectedDate) || todayParts();
    document.getElementById('wearDayTitle').textContent = selectedDate + '（周' + WEEKDAYS[dateFromParts(parts.year, parts.month, parts.day).getDay()] + '）';
    const dayRecords = recordsForDate(selectedDate);
    document.getElementById('wearDayCount').textContent = dayRecords.length ? '已记录 ' + dayRecords.length + ' 条' : '当天还没有记录';
    if (!dayRecords.length) {
      const empty = document.createElement('p');
      empty.className = 'note wear-day-empty';
      empty.textContent = '可在这一天补记单件衣物或一整套搭配。';
      list.append(empty);
      return;
    }
    for (const record of dayRecords) {
      const card = document.createElement('div');
      card.className = 'wear-entry';
      card.dataset.wearId = record.id;
      const head = document.createElement('div');
      head.className = 'wear-entry-head';
      const badge = document.createElement('span');
      badge.className = 'wear-entry-kind';
      badge.textContent = record.kind === 'outfit' ? '整套' : '单件';
      const title = document.createElement('strong');
      title.className = 'wear-entry-title';
      const names = (record.items || []).map(entry => entry.name).filter(Boolean).join('、');
      title.textContent = record.kind === 'outfit' ? (record.outfitName ? record.outfitName + ' · ' + names : names) : names;
      head.append(badge, title);
      card.append(head);
      if (record.note) {
        const note = document.createElement('p');
        note.className = 'wear-entry-note';
        note.textContent = record.note;
        card.append(note);
      }
      const actions = document.createElement('div');
      actions.className = 'wear-entry-actions';
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'pale-btn wear-entry-edit';
      edit.textContent = '修改';
      edit.onclick = event => { event.stopPropagation(); openEditDialog(record); };
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'pale-btn danger wear-entry-delete';
      del.textContent = '删除';
      del.onclick = async event => {
        event.stopPropagation();
        if (busy) return;
        busy = true;
        try {
          await store.removeWear(record.id);
          await reloadData();
          render();
          setStatus('已删除这条穿搭记录');
        } catch (error) {
          setError(dialog.querySelector('#wearError'), error && error.message ? error.message : '删除记录失败，请重试。');
        } finally { busy = false; }
      };
      actions.append(edit, del);
      card.append(actions);
      card.onclick = () => openEditDialog(record);
      list.append(card);
    }
  }

  function makeIdleItem(item, extra) {
    const card = document.createElement('div');
    card.className = 'wear-idle-item';
    card.dataset.itemId = item.id;
    card.append(makeThumb(item));
    const info = document.createElement('div');
    info.className = 'wear-idle-info';
    const name = document.createElement('strong');
    name.textContent = item.name;
    const meta = document.createElement('small');
    meta.textContent = extra;
    info.append(name, meta);
    card.append(info);
    card.onclick = () => {
      if (dialog && dialog.open) dialog.close();
      if (window.openItemDetail) window.openItemDetail(item.id);
    };
    return card;
  }

  function renderIdle() {
    const idleInput = dialog.querySelector('#wearIdleDays');
    if (idleInput && document.activeElement !== idleInput) idleInput.value = String(idleDays);
    document.getElementById('wearIdleTitle').textContent = '闲置超过 ' + idleDays + ' 天';
    const idleBox = document.getElementById('wearIdleList');
    const unloggedBox = document.getElementById('wearUnloggedList');
    idleBox.replaceChildren();
    unloggedBox.replaceChildren();
    const lastWorn = new Map();
    for (const record of records) {
      if (!record || typeof record.date !== 'string') continue;
      for (const entry of record.items || []) {
        if (!entry || !entry.itemId) continue;
        const prev = lastWorn.get(entry.itemId);
        if (!prev || record.date > prev) lastWorn.set(entry.itemId, record.date);
      }
    }
    const idle = [];
    const unlogged = [];
    for (const item of dataItems) {
      if (!lastWorn.has(item.id)) {
        unlogged.push(item);
        continue;
      }
      const date = lastWorn.get(item.id);
      const diff = daysBetween(date);
      if (diff !== null && diff >= idleDays) idle.push({ item, date, diff });
    }
    idle.sort((a, b) => b.diff - a.diff);
    if (idle.length) {
      for (const entry of idle) idleBox.append(makeIdleItem(entry.item, '上次穿着 ' + entry.date + ' · 已 ' + Math.max(0, entry.diff) + ' 天'));
    } else {
      const empty = document.createElement('p');
      empty.className = 'note wear-empty';
      empty.textContent = '暂无超过 ' + idleDays + ' 天未穿的已记录衣物。';
      idleBox.append(empty);
    }
    if (unlogged.length) {
      for (const item of unlogged) unloggedBox.append(makeIdleItem(item, '还没有穿着记录'));
    } else {
      const empty = document.createElement('p');
      empty.className = 'note wear-empty';
      empty.textContent = '所有衣物都有穿着记录了。';
      unloggedBox.append(empty);
    }
  }

  function render() {
    if (!dialog) return;
    renderTabs();
    if (activeTab === 'calendar') {
      renderCalendar();
      renderDay();
    } else {
      renderIdle();
    }
  }

  async function reloadData() {
    const [items, outfits, list] = await Promise.all([
      store.list(),
      store.listOutfits ? store.listOutfits() : Promise.resolve([]),
      store.listWears ? store.listWears() : Promise.resolve([]),
    ]);
    dataItems = Array.isArray(items) ? items : [];
    dataOutfits = Array.isArray(outfits) ? outfits : [];
    records = (Array.isArray(list) ? list : []).filter(record => record && typeof record.date === 'string' && parseDateString(record.date));
  }

  async function openWear(tab) {
    const t = todayParts();
    if (!dialog) {
      viewYear = t.year; viewMonth = t.month; selectedDate = todayString();
    }
    activeTab = tab === 'idle' ? 'idle' : 'calendar';
    const dlg = ensureDialog();
    setError(dlg.querySelector('#wearError'), '');
    setStatus('');
    try {
      await reloadData();
    } catch (error) {
      setError(dlg.querySelector('#wearError'), error && error.message ? error.message : '读取穿搭日历失败，请重试。');
    }
    render();
    if (!dlg.open) dlg.showModal();
  }

  /* -------------------------------- 补记选择 -------------------------------- */

  function ensurePickerDialog() {
    if (pickerDialog) return pickerDialog;
    pickerDialog = document.createElement('dialog');
    pickerDialog.id = 'wearPickerDialog';
    pickerDialog.className = 'wear-picker-dialog';
    pickerDialog.setAttribute('aria-labelledby', 'wearPickerTitle');
    pickerDialog.innerHTML = `
      <div class="dialog-head"><h2 id="wearPickerTitle">选择衣物</h2><button type="button" class="icon-btn" data-close aria-label="关闭">×</button></div>
      <p id="wearPickerTip" class="note"></p>
      <div id="wearPickerList" class="wear-pick-list"></div>
      <p id="wearPickerError" class="error" role="alert"></p>
      <div class="actions"><button type="button" data-close>取消</button></div>`;
    document.body.appendChild(pickerDialog);
    pickerDialog.querySelectorAll('[data-close]').forEach(btn => { btn.onclick = () => pickerDialog.close(); });
    return pickerDialog;
  }

  function pickerItemsFor(mode, outfit) {
    if (mode === 'item') return dataItems.map(item => ({ item, snapshot: { itemId: item.id, name: item.name } }));
  }
  function outfitSnapshot(outfit) {
    const entries = [];
    for (const piece of outfit.items || []) {
      const item = dataItems.find(row => row.id === piece.itemId);
      if (item) entries.push({ itemId: item.id, name: item.name });
    }
    return entries;
  }

  async function addWearRecord(record, pickerErrorEl) {
    if (busy) return;
    busy = true;
    try {
      await store.saveWear(record);
      await reloadData();
      render();
      setError(pickerErrorEl, '');
      closeDialog(pickerDialog);
      setStatus('已记录 ' + record.date + ' 的' + (record.kind === 'outfit' ? '整套穿搭' : '单件衣物'));
    } catch (error) {
      setError(pickerErrorEl, error && error.message ? error.message : '保存穿搭记录失败，请重试。');
    } finally { busy = false; }
  }

  function openWearPicker(mode) {
    const dlg = ensurePickerDialog();
    pickerMode = mode;
    const list = dlg.querySelector('#wearPickerList');
    const error = dlg.querySelector('#wearPickerError');
    setError(error, '');
    list.replaceChildren();
    dlg.querySelector('#wearPickerTitle').textContent = mode === 'outfit' ? '选择整套搭配' : '选择单件衣物';
    dlg.querySelector('#wearPickerTip').textContent = '记录在 ' + selectedDate + '；同件衣物每天只能记录一次。';
    if (mode === 'item') {
      const items = [...dataItems].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      if (!items.length) {
        const empty = document.createElement('p');
        empty.className = 'note';
        empty.textContent = '衣橱里还没有衣物。';
        list.append(empty);
      }
      for (const item of items) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'wear-pick-item';
        btn.dataset.itemId = item.id;
        btn.append(makeThumb(item));
        const name = document.createElement('strong');
        name.textContent = item.name;
        const meta = document.createElement('small');
        meta.textContent = item.category + ' · ' + item.type;
        btn.append(name, meta);
        btn.onclick = () => {
          addWearRecord({
            id: newWearId(), date: selectedDate, kind: 'item',
            items: [{ itemId: item.id, name: item.name }],
            createdAt: Date.now(), updatedAt: Date.now(),
          }, error);
        };
        list.append(btn);
      }
    } else {
      const outfits = [...dataOutfits].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      if (!outfits.length) {
        const empty = document.createElement('p');
        empty.className = 'note';
        empty.textContent = '还没有搭配，可先在「搭配」页创建。';
        list.append(empty);
      }
      for (const outfit of outfits) {
        const entries = outfitSnapshot(outfit);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'wear-pick-outfit';
        btn.dataset.outfitId = outfit.id;
        const name = document.createElement('strong');
        name.textContent = outfit.name;
        const meta = document.createElement('small');
        meta.textContent = entries.length ? entries.map(entry => entry.name).join('、') : '暂无可记录衣物';
        btn.append(name, meta);
        btn.disabled = !entries.length;
        btn.onclick = () => {
          addWearRecord({
            id: newWearId(), date: selectedDate, kind: 'outfit',
            outfitId: outfit.id, outfitName: outfit.name,
            items: entries,
            createdAt: Date.now(), updatedAt: Date.now(),
          }, error);
        };
        list.append(btn);
      }
    }
    if (!dlg.open) dlg.showModal();
  }

  /* -------------------------------- 修改/删除 -------------------------------- */

  function ensureEditDialog() {
    if (editDialog) return editDialog;
    editDialog = document.createElement('dialog');
    editDialog.id = 'wearEditDialog';
    editDialog.className = 'wear-edit-dialog';
    editDialog.setAttribute('aria-labelledby', 'wearEditTitle');
    editDialog.innerHTML = `
      <div class="dialog-head"><h2 id="wearEditTitle">修改穿搭记录</h2><button type="button" class="icon-btn" data-close aria-label="关闭">×</button></div>
      <div class="fields">
        <label>日期<input type="date" id="wearEditDate"></label>
        <div class="wear-edit-items">
          <span class="wear-edit-label">衣物（可移除）</span>
          <div id="wearEditItems" class="wear-edit-item-list"></div>
        </div>
        <label class="note-field">穿搭备注 <span class="optional">选填</span>
          <textarea id="wearEditNote" rows="3" maxlength="300" placeholder="例如 通勤、天气、搭配想法…" autocomplete="off" spellcheck="false"></textarea>
          <span class="note-count"><span id="wearEditNoteCount">0</span>/300</span>
        </label>
      </div>
      <p id="wearEditError" class="error" role="alert"></p>
      <div class="actions">
        <button type="button" id="wearEntryDelete" class="danger">删除记录</button>
        <button type="button" data-close>取消</button>
        <button type="button" id="wearEditSave" class="primary">保存修改</button>
      </div>`;
    document.body.appendChild(editDialog);
    editDialog.querySelectorAll('[data-close]').forEach(btn => { btn.onclick = () => editDialog.close(); });
    const note = editDialog.querySelector('#wearEditNote');
    const count = editDialog.querySelector('#wearEditNoteCount');
    note.oninput = () => {
      if (note.value.length > 300) note.value = note.value.slice(0, 300);
      count.textContent = String(note.value.length);
      if (editingRecord) editingRecord.note = note.value;
    };
    editDialog.querySelector('#wearEditSave').onclick = async () => {
      if (busy || !editingRecord) return;
      const error = editDialog.querySelector('#wearEditError');
      setError(error, '');
      const dateText = editDialog.querySelector('#wearEditDate').value;
      if (!parseDateString(dateText)) { setError(error, '请选择有效日期。'); return; }
      if (!editingRecord.items.length) { setError(error, '至少保留一件衣物；不需要可删除整条记录。'); return; }
      const updated = {
        id: editingRecord.id,
        date: dateText,
        kind: editingRecord.kind,
        items: editingRecord.items.map(entry => ({ ...entry })),
        outfitId: editingRecord.outfitId,
        outfitName: editingRecord.outfitName,
        note: editDialog.querySelector('#wearEditNote').value,
        createdAt: editingRecord.createdAt,
        updatedAt: Date.now(),
      };
      busy = true;
      try {
        await store.saveWear(updated);
        await reloadData();
        if (editDialog.open) editDialog.close();
        render();
        setStatus('已保存穿搭记录');
      } catch (err) {
        setError(error, err && err.message ? err.message : '保存修改失败，请重试。');
      } finally { busy = false; }
    };
    editDialog.querySelector('#wearEntryDelete').onclick = async () => {
      if (busy || !editingRecord) return;
      busy = true;
      try {
        await store.removeWear(editingRecord.id);
        await reloadData();
        if (editDialog.open) editDialog.close();
        render();
        setStatus('已删除这条穿搭记录');
      } catch (err) {
        setError(editDialog.querySelector('#wearEditError'), err && err.message ? err.message : '删除失败，请重试。');
      } finally { busy = false; }
    };
    return editDialog;
  }

  function renderEditItems() {
    const box = editDialog.querySelector('#wearEditItems');
    box.replaceChildren();
    if (!editingRecord || !editingRecord.items.length) {
      const note = document.createElement('span');
      note.className = 'note';
      note.textContent = '没有衣物了，请删除整条记录。';
      box.append(note);
      return;
    }
    editingRecord.items.forEach((entry, index) => {
      const chip = document.createElement('span');
      chip.className = 'wear-edit-item';
      chip.dataset.itemId = entry.itemId;
      const label = document.createElement('span');
      label.textContent = entry.name;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'wear-edit-remove';
      remove.setAttribute('aria-label', '移除 ' + entry.name);
      remove.textContent = '×';
      remove.onclick = () => {
        if (!editingRecord) return;
        editingRecord.items.splice(index, 1);
        renderEditItems();
      };
      chip.append(label, remove);
      box.append(chip);
    });
  }

  function openEditDialog(record) {
    const dlg = ensureEditDialog();
    editingId = record.id;
    editingRecord = { ...record, items: (record.items || []).map(entry => ({ ...entry })) };
    const dateInput = dlg.querySelector('#wearEditDate');
    dateInput.value = record.date;
    const note = dlg.querySelector('#wearEditNote');
    note.value = record.note || '';
    dlg.querySelector('#wearEditNoteCount').textContent = String(note.value.length);
    setError(dlg.querySelector('#wearEditError'), '');
    renderEditItems();
    if (!dlg.open) dlg.showModal();
  }

  /* -------------------------------- 入口与设置 -------------------------------- */

  function addNavEntries() {
    if (!document.getElementById('wearNav')) {
      const settings = document.getElementById('settings');
      if (settings && settings.parentNode) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'nav-btn';
        btn.id = 'wearNav';
        btn.textContent = '穿搭日历';
        btn.onclick = () => { if (document.body.classList.contains('nav-open')) document.body.classList.remove('nav-open'); openWear('calendar'); };
        settings.parentNode.insertBefore(btn, settings);
      }
    }
    if (!document.getElementById('bottomWear')) {
      const bottom = document.getElementById('bottomNav');
      const settingsBtn = document.getElementById('bottomSettings');
      if (bottom && settingsBtn) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'bnav-btn';
        btn.id = 'bottomWear';
        btn.setAttribute('aria-label', '穿搭日历');
        btn.innerHTML = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4m8-4v4M3 10h18m-13 4h3m4 0h2m-9 3h2"/></svg><span>日历</span>';
        btn.onclick = () => openWear('calendar');
        bottom.insertBefore(btn, settingsBtn);
      }
    }
  }

  function wrapSettings() {
    if (typeof window.openSettings !== 'function' || window.openSettings.__yixuWearWrapped) return;
    const original = window.openSettings;
    const wrapped = function () {
      const result = original.apply(this, arguments);
      injectSettingsIdle();
      return result;
    };
    wrapped.__yixuWearWrapped = true;
    window.openSettings = wrapped;
  }

  function injectSettingsIdle() {
    const content = document.getElementById('content');
    const panel = document.getElementById('panel');
    if (!content || !panel || !panel.open || document.getElementById('settingsIdleDays')) return;
    const box = document.createElement('div');
    box.className = 'wear-settings-row';
    const title = document.createElement('h3');
    title.textContent = '穿搭与闲置';
    const label = document.createElement('label');
    label.className = 'wear-setting-label';
    const text = document.createElement('span');
    text.textContent = '闲置判定天数';
    const input = document.createElement('input');
    input.type = 'number'; input.id = 'settingsIdleDays'; input.min = '1'; input.max = '3650'; input.step = '1'; input.inputMode = 'numeric';
    input.value = String(idleDays);
    const unit = document.createElement('span');
    unit.textContent = '天';
    const apply = () => { if (saveIdleDays(input.value)) { if (dialog && dialog.open) renderIdle(); } };
    input.onchange = apply;
    input.oninput = apply;
    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.id = 'settingsOpenWear';
    openBtn.className = 'pale-btn';
    openBtn.textContent = '打开穿搭日历';
    openBtn.onclick = () => { if (panel.open) panel.close(); openWear('calendar'); };
    const tip = document.createElement('p');
    tip.className = 'note';
    tip.textContent = '默认 30 天；超过设定天数未穿列入闲置，未记录过的衣物单独列出。';
    label.append(text, input, unit);
    box.append(title, label, tip, openBtn);
    content.appendChild(box);
  }

  function init() {
    addNavEntries();
    wrapSettings();
    document.addEventListener('yixu:data-changed', () => { if (dialog && dialog.open) reloadData().then(render).catch(() => {}); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  window.YixuWear = { open: openWear, refresh: () => reloadData().then(() => { if (dialog && dialog.open) render(); }) };
})();
