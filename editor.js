(() => {
  'use strict';
  const store = window.wardrobeStore;
  const edit = $('#edit'), panel = $('#panel'), preview = $('#preview');
  const category = $('#category'), type = $('#type'), fileInput = $('#photo');
  const sizeInput = $('#size'), sizeClear = $('#sizeClear'), sizeQuick = $('#sizeQuick'), sizeHint = $('#sizeHint');
  const noteInput = $('#note'), noteCount = $('#noteCount');
  const measureDetails = $('#measureDetails'), measureSummary = $('#measureSummary');
  const measureFields = $('#measureFields'), moreMeasures = $('#moreMeasures'), moreMeasureFields = $('#moreMeasureFields');
  const fitOptions = $('#fitOptions');
  const careDetails = $('#careDetails'), careSummary = $('#careSummary'), careOptions = $('#careOptions');
  const careNoteInput = $('#careNote'), careNoteCount = $('#careNoteCount');
  const detailSchema = store.itemDetailSchema;
  const submit = $('#form button[type=submit]');
  let draft;
  let moreMeasuresOpen = false;

  function error(dialog, message = '') {
    dialog.querySelector('.error').textContent = message;
  }

  for (const dialog of [edit, panel]) {
    dialog.querySelectorAll('[data-close]').forEach(button => {
      button.onclick = () => dialog.close();
    });
    dialog.oncancel = event => {
      if (dialog.inert) event.preventDefault();
    };
    dialog.onclick = event => {
      if (event.target !== panel || panel.inert) return;
      const box = panel.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right ||
          event.clientY < box.top || event.clientY > box.bottom) panel.close();
    };
  }

  async function commit(dialog, write, message, reveal) {
    if (dialog.inert) return;
    dialog.inert = true;
    error(dialog);
    try {
      await write();
    } catch (e) {
      error(dialog, e.message || '操作失败，请重试');
      return;
    } finally {
      dialog.inert = false;
    }
    dialog.close();
    if (edit.open) edit.close();
    try {
      await refresh(reveal);
      toast(message);
    } catch {
      toast(message + '，请刷新页面查看');
    }
  }

  function options(select, choices, current, allLabel) {
    select.replaceChildren();
    if (allLabel) select.add(new Option(allLabel, ''));
    const list = [...choices];
    // 旧数据里若出现已不存在的分类名，保留为临时选项，避免编辑时静默改变归属。
    if (current && !list.includes(current)) list.push(current);
    for (const name of list) select.add(new Option(name, name));
    if (current && list.includes(current)) select.value = current;
    else if (list.length) select.value = list[0];
  }

  function topNames() {
    return categoryTree.map(top => top.name);
  }

  function childNames(topName) {
    const top = topByName(topName);
    return top ? top.children.map(child => child.name) : [];
  }

  function pressed(button, selected) {
    button.classList.toggle('active', selected);
    button.setAttribute('aria-pressed', String(selected));
  }

  function palette(container, value, change) {
    container.replaceChildren();
    for (const [name, color] of Object.entries(colors)) {
      const button = document.createElement('button');
      button.type = 'button';
      button.style.background = color;
      button.title = name;
      button.setAttribute('aria-label', name);
      pressed(button, name === value);
      button.onclick = () => {
        value = value === name ? '' : name;
        for (const swatch of container.children) pressed(swatch, swatch.title === value);
        change(value);
      };
      container.append(button);
    }
  }

  /* ------------------------------ 尺码 / 详细尺寸 / 备注 ------------------------------ */

  function currentSizeGroup() {
    const top = topByName(category.value);
    return store.detectItemSizeGroup(category.value, type.value, top ? top.id : '');
  }

  function measureMeta(key) {
    return detailSchema.measurementFields.find(field => field.key === key) || { key, label: key };
  }

  function measureValue(key) {
    if (!draft || !draft.measurements) return '';
    const value = draft.measurements[key];
    return value === undefined || value === null ? '' : String(value);
  }

  function ensureDraftExtras() {
    if (!draft) return;
    if (typeof draft.size !== 'string') draft.size = '';
    if (typeof draft.note !== 'string') draft.note = '';
    if (draft.measurements && typeof draft.measurements === 'object' && !Array.isArray(draft.measurements)) {
      draft.measurements = { ...draft.measurements };
    } else {
      draft.measurements = {};
    }
    if (typeof draft.fit !== 'string') draft.fit = '';
    if (typeof draft.cutout !== 'string') draft.cutout = '';
    if (!Array.isArray(draft.care)) draft.care = [];
    draft.care = draft.care.filter(key => detailSchema.careOptions.some(option => option.key === key));
    if (typeof draft.careNote !== 'string') draft.careNote = '';
  }

  function updateNoteCount() {
    if (!noteInput || !noteCount) return;
    const length = noteInput.value.length;
    noteCount.textContent = String(length);
    if (noteCount.parentElement) noteCount.parentElement.classList.toggle('near-limit', length >= 450);
  }

  function updateCareNoteCount() {
    if (!careNoteInput || !careNoteCount) return;
    const length = careNoteInput.value.length;
    careNoteCount.textContent = String(length);
    if (careNoteCount.parentElement) careNoteCount.parentElement.classList.toggle('near-limit', length >= 450);
  }

  function updateCareSummary() {
    if (!draft || !careSummary) return;
    const count = (draft.care || []).length + ((draft.careNote || '').trim() ? 1 : 0);
    careSummary.textContent = count ? '已填写 ' + count + ' 项' : '选填 · 点击展开';
    if (careDetails) careDetails.classList.toggle('has-values', count > 0);
  }

  function renderCareOptions() {
    if (!careOptions || !draft) return;
    careOptions.replaceChildren();
    for (const option of detailSchema.careOptions) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'care-chip';
      chip.dataset.care = option.key;
      chip.textContent = option.label;
      const active = draft.care.includes(option.key);
      chip.classList.toggle('active', active);
      chip.setAttribute('aria-pressed', String(active));
      chip.onclick = () => {
        if (!draft) return;
        const index = draft.care.indexOf(option.key);
        if (index >= 0) draft.care.splice(index, 1);
        else draft.care.push(option.key);
        renderCareOptions();
        updateCareSummary();
      };
      careOptions.append(chip);
    }
  }

  function syncSizeChips() {
    if (!sizeInput || !sizeQuick) return;
    const value = sizeInput.value.trim();
    for (const chip of sizeQuick.children) {
      const active = chip.dataset.size === value;
      chip.classList.toggle('active', active);
      chip.setAttribute('aria-pressed', String(active));
    }
    if (sizeClear) sizeClear.disabled = !sizeInput.value;
  }

  function renderSizeQuick() {
    if (!draft || !sizeQuick) return;
    const group = currentSizeGroup();
    const config = detailSchema.sizeGroups[group] || detailSchema.sizeGroups.generic;
    sizeHint.textContent = '常用尺码 · ' + config.label + '（可点选，也可自定义）';
    sizeQuick.replaceChildren();
    for (const value of config.sizes) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'size-chip';
      chip.dataset.size = value;
      chip.textContent = value;
      chip.onclick = () => {
        sizeInput.value = value;
        draft.size = value;
        syncSizeChips();
      };
      sizeQuick.append(chip);
    }
    syncSizeChips();
  }

  function updateMeasureSummary() {
    if (!draft || !measureSummary) return;
    const count = Object.keys(draft.measurements || {})
      .filter(key => String(draft.measurements[key] || '').trim()).length + (draft.fit ? 1 : 0);
    measureSummary.textContent = count ? '已填写 ' + count + ' 项' : '选填 · 点击展开';
    if (measureDetails) measureDetails.classList.toggle('has-values', count > 0);
  }

  function makeMeasureField(key) {
    const meta = measureMeta(key);
    const label = document.createElement('label');
    label.className = 'measure-field';
    label.dataset.measureField = key;
    const caption = document.createElement('span');
    caption.className = 'measure-label';
    caption.textContent = meta.label;
    const wrap = document.createElement('span');
    wrap.className = 'measure-input-wrap';
    const input = document.createElement('input');
    input.type = 'text';
    input.inputMode = 'decimal';
    input.maxLength = 6;
    input.placeholder = '—';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.setAttribute('aria-label', meta.label + '（cm）');
    input.dataset.measure = key;
    input.value = measureValue(key);
    input.addEventListener('input', () => {
      if (!draft) return;
      if (!draft.measurements) draft.measurements = {};
      if (input.value.trim()) draft.measurements[key] = input.value;
      else delete draft.measurements[key];
      updateMeasureSummary();
    });
    const unit = document.createElement('span');
    unit.className = 'measure-unit';
    unit.textContent = 'cm';
    wrap.append(input, unit);
    label.append(caption, wrap);
    return label;
  }

  function renderMeasureFields() {
    if (!draft) return;
    const config = detailSchema.sizeGroups[currentSizeGroup()] || detailSchema.sizeGroups.generic;
    const primary = [...config.fields];
    const allKeys = detailSchema.measurementFields.map(field => field.key);
    const extras = allKeys.filter(key => !primary.includes(key) && measureValue(key).trim());
    const visible = [...new Set([...primary, ...extras])];
    const leftovers = allKeys.filter(key => !visible.includes(key));
    measureFields.replaceChildren();
    if (extras.length) {
      const note = document.createElement('p');
      note.className = 'measure-subhead';
      note.textContent = '已填写的其他尺寸';
      measureFields.append(note);
    }
    for (const key of visible) measureFields.append(makeMeasureField(key));
    if (leftovers.length) {
      moreMeasures.hidden = false;
      moreMeasures.open = moreMeasuresOpen;
      moreMeasureFields.replaceChildren(...leftovers.map(makeMeasureField));
    } else {
      moreMeasures.hidden = true;
      moreMeasures.open = false;
      moreMeasuresOpen = false;
      moreMeasureFields.replaceChildren();
    }
    updateMeasureSummary();
  }

  function renderFitOptions() {
    if (!fitOptions) return;
    fitOptions.replaceChildren();
    for (const option of detailSchema.fitOptions) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'fit-chip';
      chip.dataset.fit = option.key;
      chip.textContent = option.label;
      const active = Boolean(draft && draft.fit === option.key);
      chip.classList.toggle('active', active);
      chip.setAttribute('aria-pressed', String(active));
      chip.onclick = () => {
        if (!draft) return;
        draft.fit = draft.fit === option.key ? '' : option.key;
        renderFitOptions();
        updateMeasureSummary();
      };
      fitOptions.append(chip);
    }
  }

  function renderDetailUi() {
    if (!draft) return;
    renderSizeQuick();
    renderMeasureFields();
    renderFitOptions();
    updateMeasureSummary();
  }

  function showPhoto() {
    const cutout = typeof draft.cutout === 'string' ? draft.cutout : '';
    if (draft.photo) preview.replaceChildren(picture(cutout || draft.photo));
    else preview.innerHTML = icon('upload') + '<span>选择照片</span>';
    $('#photoNote').textContent = draft.photo
      ? (draft.photo.startsWith('sample:') ? '示例衣物 · 点击更换照片' : (cutout ? '已抠图 · 原图保留，点击更换照片' : '点击更换照片'))
      : (window.YixuNative || (window.__yixuIOS && window.__yixuIOS.ios)
        ? '从相册选择或拍照'
        : '也可以拖入一张衣物照片');
  }

  function updateCutoutUi() {
    if (window.YixuCutout) window.YixuCutout.update();
  }

  function bindCutout() {
    if (!window.YixuCutout) return;
    window.YixuCutout.bind({
      getPhoto: () => (draft ? draft.photo || '' : ''),
      getCutout: () => (draft ? draft.cutout || '' : ''),
      setCutout: value => {
        if (!draft) return;
        draft.cutout = value || '';
        showPhoto();
        updateCutoutUi();
      },
    });
  }

  async function choose(files) {
    if (!files.length || submit.disabled || edit.inert) return;
    if (files.length > 1) return error(edit, '请每次选择一张照片');
    const current = draft;
    error(edit);
    submit.disabled = true;
    $('#photoNote').textContent = '正在处理照片…';
    try {
      current.photo = await store.photo(files[0]);
      current.cutout = '';
    } catch (e) {
      if (draft === current) error(edit, e.message || '无法处理这张图片，请换一张');
    } finally {
      if (draft === current) {
        submit.disabled = false;
        showPhoto();
        updateCutoutUi();
      }
    }
  }
  preview.onclick = () => fileInput.click();
  fileInput.onchange = () => {
    choose(fileInput.files);
    fileInput.value = '';
  };
  edit.ondragover = event => {
    event.preventDefault();
    preview.classList.add('drag');
  };
  edit.ondragleave = event => {
    if (!edit.contains(event.relatedTarget)) preview.classList.remove('drag');
  };
  edit.ondrop = event => {
    event.preventDefault();
    preview.classList.remove('drag');
    choose(event.dataTransfer.files);
  };
  category.onchange = () => {
    options(type, childNames(category.value), '');
    if (draft) {
      draft.category = category.value;
      draft.type = type.value;
      renderDetailUi();
    }
  };
  type.onchange = () => {
    if (draft) {
      draft.type = type.value;
      renderDetailUi();
    }
  };
  sizeInput.addEventListener('input', () => {
    if (!draft) return;
    draft.size = sizeInput.value;
    syncSizeChips();
  });
  sizeClear.onclick = () => {
    sizeInput.value = '';
    if (draft) draft.size = '';
    syncSizeChips();
    sizeInput.focus();
  };
  noteInput.addEventListener('input', () => {
    if (noteInput.value.length > detailSchema.maxNote) {
      noteInput.value = noteInput.value.slice(0, detailSchema.maxNote);
    }
    if (draft) draft.note = noteInput.value;
    updateNoteCount();
  });
  if (careNoteInput) careNoteInput.addEventListener('input', () => {
    if (careNoteInput.value.length > detailSchema.maxCareNote) {
      careNoteInput.value = careNoteInput.value.slice(0, detailSchema.maxCareNote);
    }
    if (draft) draft.careNote = careNoteInput.value;
    updateCareNoteCount();
    updateCareSummary();
  });
  if (moreMeasures) {
    moreMeasures.addEventListener('toggle', () => {
      moreMeasuresOpen = moreMeasures.open;
    });
  }

  window.openEditor = item => {
    if (!categoryTree.length) {
      toast('请先在衣橱设置中创建分类');
      return;
    }
    let defaultCategory = '';
    if (item) defaultCategory = item.category;
    else if (state.page !== PAGE_ALL && state.page !== PAGE_FAVORITES) {
      const top = topById(state.page);
      if (top) defaultCategory = top.name;
    }
    if (!item && (!defaultCategory || !topByName(defaultCategory))) {
      defaultCategory = categoryTree[0].name;
    }
    let defaultType = item ? item.type : '';
    if (!item) {
      const found = state.typeId ? subById(state.typeId) : null;
      if (found && found.top.name === defaultCategory) defaultType = found.sub.name;
    }
    if (item) {
      draft = { ...item };
      if (item.measurements && typeof item.measurements === 'object' && !Array.isArray(item.measurements)) {
        draft.measurements = { ...item.measurements };
      }
      if (Array.isArray(item.care)) draft.care = item.care.slice();
    } else {
      draft = {
        id: crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2,'0')).join(''),
        createdAt: Date.now(), favorite: state.page === PAGE_FAVORITES,
        name: '', photo: '',
        category: defaultCategory, type: defaultType, color: state.color,
        size: '', note: '', measurements: {}, fit: '', cutout: '', care: [], careNote: ''
      };
    }
    if ('season' in draft) delete draft.season;
    if (!draft.category || (!item && !topByName(draft.category))) draft.category = categoryTree[0].name;
    const choices = childNames(draft.category);
    if (!draft.type || (!item && !choices.includes(draft.type))) draft.type = choices[0] || '';
    ensureDraftExtras();
    $('#editTitle').textContent = item ? '编辑衣物' : '添加衣物';
    $('#name').value = draft.name || '';
    sizeInput.value = draft.size || '';
    noteInput.value = draft.note || '';
    updateNoteCount();
    if (careNoteInput) careNoteInput.value = draft.careNote || '';
    updateCareNoteCount();
    renderCareOptions();
    if (careDetails) careDetails.open = Boolean(item && (draft.care.length || draft.careNote.trim()));
    updateCareSummary();
    measureDetails.open = false;
    moreMeasures.open = false;
    moreMeasuresOpen = false;
    $('#delete').hidden = !item;
    submit.disabled = false;
    preview.classList.remove('drag');
    bindCutout();
    showPhoto();
    updateCutoutUi();
    options(category, topNames(), draft.category);
    options(type, childNames(draft.category), draft.type);
    palette($('#color'), draft.color, value => draft.color = value);
    renderDetailUi();
    const editBody = edit.querySelector('.edit-body');
    if (editBody) editBody.scrollTop = 0;
    error(edit);
    edit.showModal();
  };

  $('#form').onsubmit = event => {
    event.preventDefault();
    if (submit.disabled) return;
    if (!draft.photo) {
      preview.focus();
      return error(edit, '请选择一张衣物照片');
    }
    const cat = category.value, kind = type.value;
    const top = topByName(cat);
    if (!top || !top.children.some(child => child.name === kind)) {
      return error(edit, '请选择有效的分类和小类');
    }
    const item = {
      ...draft, name: $('#name').value.trim() || kind,
      category: cat, type: kind,
      size: sizeInput.value,
      note: noteInput.value,
      measurements: { ...(draft.measurements || {}) },
      fit: draft.fit || '',
      cutout: draft.cutout || '',
      care: Array.isArray(draft.care) ? draft.care.slice() : [],
      careNote: careNoteInput ? careNoteInput.value : ''
    };
    commit(edit, () => store.save(item), '衣物已保存', item);
  };

  function showPanel(title, html, label, action, danger = false) {
    error(panel);
    $('#panelTitle').textContent = title;
    $('#content').innerHTML = html;
    $('#back').textContent = label ? '取消' : '关闭';
    const confirm = $('#confirm');
    confirm.hidden = !label;
    confirm.textContent = label;
    confirm.classList.toggle('danger', danger);
    confirm.onclick = action;
    if (!panel.open) panel.showModal();
    if (danger) $('#back').focus();
  }

  $('#delete').onclick = () => {
    showPanel('删除衣物？', '<p></p>', '删除', () => {
      commit(panel, () => store.remove(draft.id), '衣物已删除');
    }, true);
    $('#content p').textContent = '将删除「' + draft.name + '」及照片，删除后无法恢复。';
  };

  window.openFilter = () => {
    let color = state.color;
    showPanel('筛选衣物', `<div class="fields">
      <label>大类<select id="filterCategory"></select></label>
      <label>小类<select id="filterType"></select></label>
      <fieldset><legend>颜色</legend><div class="palette" id="filterColor"></div></fieldset>
      <label class="filter-size-label">尺码
        <input id="filterSize" list="filterSizeList" maxlength="24" placeholder="全部尺码（可输入自定义值）" autocomplete="off" spellcheck="false">
        <datalist id="filterSizeList"></datalist>
      </label>
      <div id="filterSizeQuick" class="size-quick filter-size-quick" aria-label="衣橱已有尺码"></div>
      <button id="resetFilter">重置筛选</button>
    </div>`, '应用筛选', () => {
      applyFilter(group.value, kind.value, color, sizeField.value);
      panel.close();
    });
    const group = $('#filterCategory'), kind = $('#filterType');
    const sizeField = $('#filterSize'), sizeList = $('#filterSizeList'), sizeQuick = $('#filterSizeQuick');
    group.replaceChildren();
    group.add(new Option('全部衣物', PAGE_ALL));
    group.add(new Option('我的收藏', PAGE_FAVORITES));
    for (const top of categoryTree) group.add(new Option(top.name, top.id));
    group.value = [...group.options].some(option => option.value === state.page) ? state.page : PAGE_ALL;
    function updateTypes(current) {
      kind.replaceChildren();
      kind.add(new Option('全部小类', ''));
      const key = group.value;
      if (key !== PAGE_ALL && key !== PAGE_FAVORITES) {
        const top = topById(key);
        if (top) for (const child of top.children) kind.add(new Option(child.name, child.id));
      } else {
        for (const top of categoryTree) {
          if (!top.children.length) continue;
          const optgroup = document.createElement('optgroup');
          optgroup.label = top.name;
          for (const child of top.children) optgroup.append(new Option(child.name, child.id));
          kind.append(optgroup);
        }
      }
      const valid = [...kind.options].some(option => option.value === current);
      kind.value = valid ? current : '';
    }
    group.onchange = () => updateTypes('');
    updateTypes(state.typeId);
    const renderColors = () => palette($('#filterColor'), color, value => color = value);
    renderColors();
    const sizes = [...new Set(state.items
      .map(item => typeof item.size === 'string' ? item.size.trim() : '')
      .filter(Boolean))]
      .sort((a, b) => a.localeCompare(b, 'zh'));
    for (const size of sizes) {
      const option = document.createElement('option');
      option.value = size;
      sizeList.append(option);
    }
    sizeQuick.replaceChildren(...sizes.map(size => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'size-chip';
      chip.dataset.size = size;
      chip.textContent = size;
      chip.onclick = () => {
        sizeField.value = size;
        syncFilterSize();
      };
      return chip;
    }));
    if (!sizes.length) sizeQuick.hidden = true;
    sizeField.value = state.size || '';
    function syncFilterSize() {
      const current = sizeField.value.trim();
      for (const chip of sizeQuick.children) {
        const active = chip.dataset.size === current;
        chip.classList.toggle('active', active);
        chip.setAttribute('aria-pressed', String(active));
      }
    }
    sizeField.oninput = syncFilterSize;
    syncFilterSize();
    $('#resetFilter').onclick = () => {
      group.value = PAGE_ALL;
      updateTypes('');
      color = '';
      renderColors();
      sizeField.value = '';
      syncFilterSize();
    };
  };

  window.renderBackupMeta = () => {
    const el = document.getElementById('backupLast');
    if (!el) return;
    let record = null;
    try {
      record = JSON.parse(localStorage.getItem('yixu-last-backup') || 'null');
    } catch {
      record = null;
    }
    if (!record || !Number.isFinite(record.at)) {
      el.textContent = '尚未导出过备份。建议定期导出，并保存到「文件」、iCloud 等安全位置。';
      return;
    }
    const date = new Date(record.at);
    const pad = n => String(n).padStart(2, '0');
    const dateText = date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
    const days = Math.max(0, Math.floor((Date.now() - record.at) / 86400000));
    el.textContent = days >= 30
      ? '上次导出备份：' + dateText + '（已超过 30 天，建议再次导出）'
      : '上次导出备份：' + dateText + '（建议每月或大量更新后再次导出）';
  };

  function renderSettingsPage() {
    const box = document.getElementById('settingsPage');
    if (!box) return;
    const ids = state.items.filter(item => item.photo.startsWith('sample:')).map(item => item.id);
    const isIOS = Boolean(window.__yixuIOS && window.__yixuIOS.ios);
    const backupIntro = isIOS
      ? '衣物、分类、搭配与封面只保存在这台设备的这个应用里，不会自动同步。换手机、卸载或清除网站数据前，请先导出备份保存到「文件」或 iCloud。'
      : '照片只保存在本机，不会自动同步。换手机、卸载或清除浏览器数据前，请先导出备份并妥善保管。';
    box.innerHTML = `<section id="installInfo"></section>
      <h3>外观</h3>
      <button type="button" id="themeEntry" class="theme-entry">
        <span class="theme-entry-swatch" id="themeEntrySwatch" aria-hidden="true"></span>
        <span class="theme-entry-text"><strong>主题颜色</strong><small id="themeEntryName">奶杏松绿</small></span>
        <span class="theme-entry-arrow" aria-hidden="true">›</span>
      </button>
      <h3>分类管理</h3>
      <p>自定义大类与小类的名称、顺序和图标；改名后已有衣物关联自动保留。</p>
      <div class="backup-tools"><button id="manageCategories">管理分类与图标</button></div>
      <h3>本机备份</h3>
      <p>${backupIntro}</p>
      <div class="backup-tools" id="backupTools"><button id="exportData">导出备份</button><button id="importData">导入备份</button>
      <input id="backupFile" type="file" accept=".json,application/json,text/plain" hidden></div>
      <p id="backupStatus" role="status"></p>
      <p id="backupLast" class="note backup-meta"></p>
      <p class="note backup-reminder">建议定期备份：每次大量更新衣物或搭配后，或至少每月导出一次，并保存到「文件」、iCloud 等安全位置。</p>
      <p>当前有 ${ids.length} 件示例衣物。</p>`;
    window.installInfo();
    window.renderBackupMeta();
    if (window.updateThemeEntry) window.updateThemeEntry();
    if (window.YixuNative) {
      const tools = $('#backupTools');
      if (tools && tools.previousElementSibling) tools.previousElementSibling.textContent = '换机或清除应用数据前，导出包含照片的备份文件，保存在手机的「下载」目录。';
    }
    window.setupBackup(showPanel, commit);
    const themeEntry = $('#themeEntry');
    if (themeEntry) themeEntry.onclick = () => {
      if (window.openThemeDialog) window.openThemeDialog();
    };
    const manageCategories = $('#manageCategories');
    if (manageCategories) manageCategories.onclick = () => {
      if (panel.open) panel.close();
      window.openCategoryManager();
    };
    if (!ids.length) return;
    const clear = document.createElement('button');
    clear.className = 'danger';
    clear.textContent = '清空示例衣物';
    clear.onclick = () => {
      showPanel('清空示例衣物？', `<p>将永久删除仍使用示例照片的 ${ids.length} 件衣物。你添加的衣物和换过照片的示例都会保留。</p>`,
        '确认清空', () => commit(panel, () => store.removeMany(ids), '示例衣物已清空'), true);
    };
    box.append(clear);
  }

  window.openSettings = options => {
    const fromRender = Boolean(options && options.fromRender);
    if (!fromRender && typeof state !== 'undefined' && state.page !== 'settings') {
      if (typeof window.switchMainPage === 'function') {
        window.switchMainPage('settings');
        return;
      }
    }
    renderSettingsPage();
  };
})();
