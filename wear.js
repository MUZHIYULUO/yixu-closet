/*
 * 衣序 · 穿搭日历与闲置统计（wear.js）
 * 本地日期记录单件/整套穿搭，可修改/删除；记录衣物 ID 与名称快照；允许同日重复/重叠记录，统计与闲置按同件同日一次计算。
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
  let viewMode = 'week';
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
  function dateToText(d) { return formatDate(d.getFullYear(), d.getMonth() + 1, d.getDate()); }
  function addDays(dateText, offset) {
    const p = parseDateString(dateText) || todayParts();
    const d = dateFromParts(p.year, p.month, p.day);
    d.setDate(d.getDate() + offset);
    return dateToText(d);
  }
  function weekStartOf(dateText) {
    const p = parseDateString(dateText) || todayParts();
    const d = dateFromParts(p.year, p.month, p.day);
    d.setDate(d.getDate() - d.getDay());
    return dateToText(d);
  }
  function shortDateLabel(dateText, withYear) {
    const p = parseDateString(dateText) || todayParts();
    return (withYear ? p.year + '年' : '') + p.month + '月' + p.day + '日';
  }
  function weekRangeLabel(startText) {
    const endText = addDays(startText, 6);
    const a = parseDateString(startText);
    const b = parseDateString(endText);
    if (a && b && a.year === b.year) {
      return a.year + '年' + a.month + '月' + a.day + '日–' + b.month + '月' + b.day + '日';
    }
    return shortDateLabel(startText, true) + '–' + shortDateLabel(endText, true);
  }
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
  if (window.itemDisplaySrc) return window.itemDisplaySrc(item);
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

  /* -------------------------------- 主页面 -------------------------------- */

  function ensureDialog() {
    if (dialog) return dialog;
    dialog = document.getElementById('calendarPage');
    if (!dialog) {
      dialog = document.createElement('section');
      dialog.id = 'calendarPage';
      dialog.className = 'main-page calendar-page';
      dialog.setAttribute('aria-label', '穿搭日历');
      const main = document.querySelector('main');
      if (main) main.insertBefore(dialog, document.getElementById('empty') || null);
    }
    dialog.innerHTML = `
      <div class="wear-tabs" role="tablist" aria-label="穿搭日历视图">
        <button type="button" id="wearTabCalendar" class="wear-tab active" role="tab" aria-selected="true">日历</button>
        <button type="button" id="wearTabIdle" class="wear-tab" role="tab" aria-selected="false">闲置</button>
      </div>
      <div id="wearCalendarPane" class="wear-calendar-pane">
        <div class="wear-month-bar">
          <button type="button" id="wearPrevMonth" class="icon-btn" aria-label="上一周">‹</button>
          <strong id="wearMonthLabel"></strong>
          <button type="button" id="wearNextMonth" class="icon-btn" aria-label="下一周">›</button>
        </div>
        <div class="wear-cal-tools">
          <button type="button" id="wearToday" class="pale-btn">回今天</button>
          <button type="button" id="wearViewToggle" class="pale-btn" aria-expanded="false">展开整月</button>
        </div>
        <div class="wear-weekdays" aria-hidden="true">${WEEKDAYS.map(day => '<span>' + day + '</span>').join('')}</div>
        <div id="wearGrid" class="wear-grid week-view" aria-label="穿搭日历"></div>
        <div class="wear-day-head">
          <strong id="wearDayTitle"></strong>
          <input type="date" id="wearDateInput" aria-label="选择日期">
          <span id="wearDayCount" class="note"></span>
        </div>
        <div id="wearDayList" class="wear-day-list"></div>
        <div class="wear-day-actions">
          <button type="button" id="wearAddItem" class="wear-record-btn">${typeof window.icon === 'function' ? window.icon('hanger') : ''}<span>记录单件</span></button>
          <button type="button" id="wearAddOutfit" class="wear-record-btn">${typeof window.icon === 'function' ? window.icon('outfit') : ''}<span>记录整套</span></button>
        </div>
        <p id="wearStatus" class="note" role="status"></p>
      </div>
      <div id="wearIdlePane" class="wear-idle-pane" hidden>
        <label class="wear-idle-setting">闲置统计阈值
          <input type="number" id="wearIdleDays" min="1" max="3650" step="1" inputmode="numeric" aria-label="闲置天数">
          <span>天</span>
        </label>
        <p class="note">达到设定天数未记录穿着的衣物列入闲置统计；从未记录过的衣物单独列出；仅本机展示，不会推送。</p>
        <h3 id="wearIdleTitle">闲置达到 30 天</h3>
        <div id="wearIdleList" class="wear-item-grid"></div>
        <h3>未记录穿着</h3>
        <div id="wearUnloggedList" class="wear-item-grid"></div>
      </div>
      <p id="wearError" class="error" role="alert"></p>`;
    dialog.querySelector('#wearTabCalendar').onclick = () => { activeTab = 'calendar'; render(); };
    dialog.querySelector('#wearTabIdle').onclick = () => { activeTab = 'idle'; render(); };
    dialog.querySelector('#wearPrevMonth').onclick = () => { shiftPeriod(-1); };
    dialog.querySelector('#wearNextMonth').onclick = () => { shiftPeriod(1); };
    dialog.querySelector('#wearToday').onclick = () => {
      selectedDate = todayString();
      render();
    };
    dialog.querySelector('#wearViewToggle').onclick = () => {
      viewMode = viewMode === 'week' ? 'month' : 'week';
      render();
      const pane = dialog.querySelector('#wearCalendarPane');
      if (pane) pane.scrollTop = 0;
    };
    dialog.querySelector('#wearDateInput').onchange = event => {
      const text = event.target.value;
      const parts = parseDateString(text);
      if (!parts) { event.target.value = selectedDate; return; }
      selectedDate = text;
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
  function isCalendarActive() {
    return Boolean(dialog && !dialog.hidden && typeof state !== 'undefined' && state.page === 'calendar');
  }

  function shiftPeriod(delta) {
    const p = parseDateString(selectedDate) || todayParts();
    let d;
    if (viewMode === 'week') {
      d = dateFromParts(p.year, p.month, p.day);
      d.setDate(d.getDate() + delta * 7);
    } else {
      const monthIndex = p.month - 1 + delta;
      const lastDay = new Date(p.year, monthIndex + 1, 0).getDate();
      d = new Date(p.year, monthIndex, Math.min(p.day, lastDay));
    }
    selectedDate = dateToText(d);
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

  function addDayCell(grid, dateText, today, dayNumber, parts) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'wear-day';
    btn.dataset.date = dateText;
    btn.setAttribute('aria-label', dateText);
    const dayRecords = recordsForDate(dateText);
    if (dateText === selectedDate) btn.classList.add('selected');
    if (dateText === today) btn.classList.add('today');
    if (dayRecords.length) btn.classList.add('has-records');
    const p = parseDateString(dateText);
    if (viewMode === 'week' && p && parts && p.month !== parts.month) btn.classList.add('other-month');
    const num = document.createElement('span');
    num.className = 'wear-day-number';
    num.textContent = String(dayNumber);
    btn.append(num);
    if (viewMode === 'week' && p && p.day === 1 && dayNumber === 1) {
      const month = document.createElement('span');
      month.className = 'wear-day-sub';
      month.textContent = p.month + '月';
      btn.append(month);
    }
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

  function renderCalendar() {
    const parts = parseDateString(selectedDate) || todayParts();
    const label = dialog.querySelector('#wearMonthLabel');
    const grid = dialog.querySelector('#wearGrid');
    const prev = dialog.querySelector('#wearPrevMonth');
    const next = dialog.querySelector('#wearNextMonth');
    const toggle = dialog.querySelector('#wearViewToggle');
    const today = todayString();
    grid.replaceChildren();
    if (viewMode === 'week') {
      const start = weekStartOf(selectedDate);
      label.textContent = weekRangeLabel(start);
      grid.className = 'wear-grid week-view';
      grid.setAttribute('aria-label', '穿搭日历周视图');
      prev.setAttribute('aria-label', '上一周');
      next.setAttribute('aria-label', '下一周');
      toggle.textContent = '展开整月';
      toggle.setAttribute('aria-expanded', 'false');
      for (let i = 0; i < 7; i++) {
        const dateText = addDays(start, i);
        const p = parseDateString(dateText);
        addDayCell(grid, dateText, today, p ? p.day : 1, parts);
      }
    } else {
      const firstWeekday = dateFromParts(parts.year, parts.month, 1).getDay();
      const daysInMonth = new Date(parts.year, parts.month, 0).getDate();
      label.textContent = parts.year + ' 年 ' + parts.month + ' 月';
      grid.className = 'wear-grid month-view';
      grid.setAttribute('aria-label', '穿搭日历月视图');
      prev.setAttribute('aria-label', '上个月');
      next.setAttribute('aria-label', '下个月');
      toggle.textContent = '收起整月';
      toggle.setAttribute('aria-expanded', 'true');
      for (let i = 0; i < firstWeekday; i++) {
        const blank = document.createElement('span');
        blank.className = 'wear-day-blank';
        grid.append(blank);
      }
      for (let day = 1; day <= daysInMonth; day++) {
        addDayCell(grid, formatDate(parts.year, parts.month, day), today, day, parts);
      }
    }
    const dateInput = dialog.querySelector('#wearDateInput');
    if (dateInput && dateInput.value !== selectedDate) dateInput.value = selectedDate;
  }

  function findDataItem(id) {
    return dataItems.find(item => item.id === id) || null;
  }
  function findDataOutfit(id) {
    return dataOutfits.find(outfit => outfit.id === id) || null;
  }
  function makeHeroMedia(src, item, onError) {
    if (!src) return null;
    const box = document.createElement('div');
    box.className = 'wear-day-hero-media';
    if (src.startsWith('sample:') && typeof window.picture === 'function') {
      box.classList.add('is-sample');
      box.append(window.picture(src));
      return box;
    }
    const img = new Image();
    img.alt = item ? item.name : '';
    img.loading = 'lazy';
    img.onerror = () => {
      box.classList.add('is-error');
      if (typeof onError === 'function') onError();
    };
    img.src = src;
    box.append(img);
    return box;
  }
  function buildRecordHero(record) {
    const hero = document.createElement('div');
    hero.className = 'wear-day-hero';
    let fallbackUsed = false;
    const fallback = () => {
      if (fallbackUsed) return;
      fallbackUsed = true;
      hero.replaceChildren();
      hero.classList.add('is-empty');
      const empty = document.createElement('span');
      empty.className = 'wear-day-hero-empty';
      if (typeof window.icon === 'function') {
        const ic = document.createElement('span');
        ic.className = 'wear-day-hero-icon';
        ic.innerHTML = window.icon('hanger');
        empty.append(ic);
      }
      const label = document.createElement('span');
      label.className = 'wear-day-hero-empty-text';
      const names = (record.items || []).map(entry => entry.name).filter(Boolean).join('、');
      label.textContent = record.kind === 'outfit'
        ? ((record.outfitName || '整套搭配') + ' · 图片暂不可用')
        : ((names || '衣物') + ' · 图片暂不可用');
      empty.append(label);
      hero.append(empty);
    };
    if (record.kind === 'outfit') {
      const outfit = findDataOutfit(record.outfitId);
      if (outfit) {
        const map = new Map(dataItems.map(item => [item.id, item]));
        let thumb = null;
        if (typeof window.yixuOutfitThumbnail === 'function') {
          thumb = window.yixuOutfitThumbnail(outfit, id => map.get(id) || null);
        }
        if (thumb) {
          const img = thumb.querySelector('img');
          const board = thumb.querySelector('.outfit-board');
          if (img || board) {
            thumb.classList.add('wear-day-hero-outfit');
            if (img) {
              img.loading = 'lazy';
              img.alt = outfit.name || '';
              img.onerror = () => fallback();
            }
            hero.append(thumb);
            return hero;
          }
        }
      }
      const visuals = [];
      for (const entry of record.items || []) {
        const item = findDataItem(entry.itemId);
        const src = item ? itemImage(item) : '';
        if (src) visuals.push({ src, item });
      }
      if (visuals.length === 1) {
        const media = makeHeroMedia(visuals[0].src, visuals[0].item, fallback);
        if (media) {
          media.classList.add('is-item-photo');
          hero.append(media);
          return hero;
        }
      }
      if (visuals.length > 1) {
        const collage = document.createElement('div');
        collage.className = 'wear-day-hero-collage';
        for (const visual of visuals.slice(0, 4)) {
          const cell = document.createElement('div');
          cell.className = 'wear-day-hero-collage-cell';
          const media = makeHeroMedia(visual.src, visual.item, () => {
            cell.remove();
            if (!collage.children.length) fallback();
          });
          if (media) {
            cell.append(media);
            collage.append(cell);
          }
        }
        if (collage.children.length) {
          hero.append(collage);
          return hero;
        }
      }
      fallback();
      return hero;
    }
    const entry = (record.items || [])[0] || null;
    const item = entry ? findDataItem(entry.itemId) : null;
    const src = item ? itemImage(item) : '';
    if (src) {
      const media = makeHeroMedia(src, item, fallback);
      if (media) {
        media.classList.add('is-item-photo');
        hero.append(media);
        return hero;
      }
    }
    fallback();
    return hero;
  }
  function openRecordTarget(record) {
    if (record.kind === 'outfit') {
      const outfit = findDataOutfit(record.outfitId);
      if (outfit && typeof window.openOutfitView === 'function') {
        window.openOutfitView(outfit.id);
        return;
      }
    } else {
      const entry = (record.items || [])[0];
      const item = entry ? findDataItem(entry.itemId) : null;
      if (item && typeof window.openItemDetail === 'function') {
        window.openItemDetail(item.id);
        return;
      }
    }
    for (const entry of record.items || []) {
      const item = findDataItem(entry.itemId);
      if (item && typeof window.openItemDetail === 'function') {
        window.openItemDetail(item.id);
        return;
      }
    }
    if (typeof window.toast === 'function') window.toast('对应的搭配或衣物已不存在，可点「修改」调整记录');
  }

  function renderDay() {
    const list = dialog.querySelector('#wearDayList');
    list.replaceChildren();
    const parts = parseDateString(selectedDate) || todayParts();
    const today = todayParts();
    const yearPrefix = parts.year !== today.year ? parts.year + '年' : '';
    document.getElementById('wearDayTitle').textContent = yearPrefix + parts.month + '月' + parts.day + '日 周' + WEEKDAYS[dateFromParts(parts.year, parts.month, parts.day).getDay()];
    const dayRecords = recordsForDate(selectedDate);
    document.getElementById('wearDayCount').textContent = dayRecords.length ? dayRecords.length + ' 条' : '未记录';
    if (!dayRecords.length) {
      const empty = document.createElement('p');
      empty.className = 'note wear-day-empty';
      empty.textContent = '可在这一天记录单件衣物或一整套搭配。';
      list.append(empty);
      return;
    }
    for (const record of dayRecords) {
      const card = document.createElement('div');
      card.className = 'wear-entry';
      card.dataset.wearId = record.id;
      card.title = '点击查看' + (record.kind === 'outfit' ? '整套搭配' : '衣物详情');
      card.append(buildRecordHero(record));
      const head = document.createElement('div');
      head.className = 'wear-entry-head';
      const badge = document.createElement('span');
      badge.className = 'wear-entry-kind';
      badge.textContent = record.kind === 'outfit' ? '整套' : '单件';
      const title = document.createElement('strong');
      title.className = 'wear-entry-title';
      const names = (record.items || []).map(entry => entry.name).filter(Boolean).join('、');
      title.textContent = record.kind === 'outfit'
        ? [record.outfitName || '整套搭配', names].filter(Boolean).join(' · ')
        : names;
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
      card.onclick = () => openRecordTarget(record);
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
      if (window.openItemDetail) window.openItemDetail(item.id);
    };
    return card;
  }

  function renderIdle() {
    const idleInput = dialog.querySelector('#wearIdleDays');
    if (idleInput && document.activeElement !== idleInput) idleInput.value = String(idleDays);
    document.getElementById('wearIdleTitle').textContent = '闲置达到 ' + idleDays + ' 天';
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
      empty.textContent = '暂无达到 ' + idleDays + ' 天未穿的已记录衣物。';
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
    if (!dialog || !isCalendarActive()) return;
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

  async function showPage(tab) {
    if (tab === 'calendar' || tab === 'idle') activeTab = tab;
    if (!dialog) {
      selectedDate = todayString();
      viewMode = 'week';
    }
    const page = ensureDialog();
    setError(page.querySelector('#wearError'), '');
    setStatus('');
    try {
      await reloadData();
    } catch (error) {
      setError(page.querySelector('#wearError'), error && error.message ? error.message : '读取穿搭日历失败，请重试。');
    }
    render();
  }

  async function openWear(tab) {
    activeTab = tab === 'idle' ? 'idle' : 'calendar';
    if (typeof state !== 'undefined' && state.page !== 'calendar') {
      if (typeof window.switchMainPage === 'function') {
        window.switchMainPage('calendar');
        return;
      }
    }
    return showPage(activeTab);
  }

  /* -------------------------------- 记录选择 -------------------------------- */

  function ensurePickerDialog() {
    if (pickerDialog) return pickerDialog;
    pickerDialog = document.createElement('dialog');
    pickerDialog.id = 'wearPickerDialog';
    pickerDialog.className = 'wear-picker-dialog';
    pickerDialog.setAttribute('aria-labelledby', 'wearPickerTitle');
    pickerDialog.innerHTML = `
      <div class="dialog-head"><h2 id="wearPickerTitle">选择衣物</h2><button type="button" class="icon-btn" data-close aria-label="关闭">×</button></div>
      <p id="wearPickerTip" class="note wear-picker-tip"></p>
      <div id="wearPickerList" class="wear-pick-list"></div>
      <p id="wearPickerError" class="error" role="alert"></p>
      <div class="actions"><button type="button" data-close>取消</button></div>`;
    document.body.appendChild(pickerDialog);
    pickerDialog.querySelectorAll('[data-close]').forEach(btn => { btn.onclick = () => pickerDialog.close(); });
    return pickerDialog;
  }

  function outfitSnapshot(outfit) {
    const entries = [];
    for (const piece of outfit.items || []) {
      const item = dataItems.find(row => row.id === piece.itemId);
      if (item) entries.push({ itemId: item.id, name: item.name });
    }
    return entries;
  }

  function makeOutfitPickThumb(outfit) {
    const wrap = document.createElement('div');
    wrap.className = 'wear-pick-outfit-thumb-wrap';
    const isCover = Boolean(outfit.cover && outfit.cover.kind === 'photo' && outfit.cover.src);
    let thumb = null;
    if (typeof window.yixuOutfitThumbnail === 'function') {
      const map = new Map(dataItems.map(item => [item.id, item]));
      thumb = window.yixuOutfitThumbnail(outfit, id => map.get(id) || null);
    }
    if (!thumb) {
      thumb = document.createElement('div');
      thumb.className = 'outfit-thumb';
      if (isCover) {
        const img = new Image(); img.alt = ''; img.src = outfit.cover.src; thumb.append(img);
      } else {
        const empty = document.createElement('span');
        empty.className = 'outfit-thumb-empty';
        empty.textContent = '搭配布局';
        thumb.append(empty);
      }
    }
    thumb.classList.add('wear-pick-outfit-thumb');
    wrap.append(thumb);
    const badge = document.createElement('span');
    badge.className = 'wear-pick-badge';
    badge.textContent = isCover ? '相册封面' : '完整布局';
    wrap.append(badge);
    return wrap;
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
    list.classList.toggle('wear-outfit-list', mode === 'outfit');
    dlg.querySelector('#wearPickerTitle').textContent = mode === 'outfit' ? '选择整套搭配' : '选择单件衣物';
    dlg.querySelector('#wearPickerTip').textContent = '记录在 ' + selectedDate + '；可重复记录，统计与闲置按同件同日一次计算。';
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
        btn.title = outfit.name;
        btn.setAttribute('aria-label', '选择整套搭配：' + outfit.name);
        btn.append(makeOutfitPickThumb(outfit));
        const name = document.createElement('strong');
        name.className = 'wear-pick-outfit-name';
        name.textContent = outfit.name;
        const meta = document.createElement('small');
        meta.className = 'wear-pick-outfit-meta';
        const imageCount = (outfit.items || []).filter(piece => piece && !piece.itemId && piece.image).length;
        meta.textContent = entries.length
          ? entries.map(entry => entry.name).join('、') + (imageCount ? ' · 另含 ' + imageCount + ' 张图片图层' : '')
          : (imageCount ? '纯图片搭配（' + imageCount + ' 张图片图层）' : (outfit.cover && outfit.cover.kind === 'photo' ? '相册封面搭配' : '整套搭配'));
        btn.append(name, meta);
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
      if (!editingRecord.items.length && !(editingRecord.kind === 'outfit' && (editingRecord.outfitId || editingRecord.outfitName))) {
        setError(error, '至少保留一件衣物；不需要可删除整条记录。');
        return;
      }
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
      note.textContent = editingRecord && editingRecord.kind === 'outfit'
        ? '纯图片搭配没有关联衣物；仍可修改日期/备注或删除整条记录。'
        : '没有衣物了，请删除整条记录。';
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
        btn.onclick = () => {
          if (document.body.classList.contains('nav-open')) document.body.classList.remove('nav-open');
          if (window.switchMainPage) window.switchMainPage('calendar');
          else openWear('calendar');
        };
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
        btn.dataset.page = 'calendar';
        btn.onclick = () => {
          if (window.switchMainPage) window.switchMainPage('calendar');
          else openWear('calendar');
        };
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
    const content = document.getElementById('settingsPage');
    if (!content || content.hidden || !content.childElementCount || document.getElementById('settingsIdleDays')) return;
    const box = document.createElement('div');
    box.className = 'wear-settings-row';
    const title = document.createElement('h3');
    title.textContent = '穿搭与闲置';
    const label = document.createElement('label');
    label.className = 'wear-setting-label';
    const text = document.createElement('span');
    text.textContent = '闲置统计阈值';
    const input = document.createElement('input');
    input.type = 'number'; input.id = 'settingsIdleDays'; input.min = '1'; input.max = '3650'; input.step = '1'; input.inputMode = 'numeric';
    input.value = String(idleDays);
    const unit = document.createElement('span');
    unit.textContent = '天';
    const apply = () => { if (saveIdleDays(input.value)) { if (isCalendarActive()) renderIdle(); } };
    input.onchange = apply;
    input.oninput = apply;
    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.id = 'settingsOpenWear';
    openBtn.className = 'pale-btn';
    openBtn.textContent = '打开穿搭日历';
    openBtn.onclick = () => {
      const panel = document.getElementById('panel');
      if (panel && panel.open) panel.close();
      if (window.switchMainPage) window.switchMainPage('calendar');
      else openWear('calendar');
    };
    const tip = document.createElement('p');
    tip.className = 'note';
    tip.textContent = '默认 30 天；达到设定天数未穿列入闲置统计，未记录过的衣物单独列出；仅本机展示，不会推送。';
    label.append(text, input, unit);
    box.append(title, label, tip, openBtn);
    content.appendChild(box);
  }

  function init() {
    addNavEntries();
    wrapSettings();
    document.addEventListener('yixu:data-changed', () => { if (isCalendarActive()) reloadData().then(render).catch(() => {}); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  window.YixuWear = {
    open: openWear,
    showPage,
    refresh: () => isCalendarActive() ? reloadData().then(() => { if (isCalendarActive()) render(); }) : Promise.resolve(),
  };
})();
