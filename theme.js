(() => {
  'use strict';

  const STORAGE_KEY = 'yixu-theme';
  const DEFAULT_THEME = 'milk-green';
  const THEMES = [
    { id: 'milk-green', name: '奶杏松绿', accent: '#205947', bg: '#faf7f0', soft: '#e1eee6', ink: '#212e29', muted: '#58665f', line: '#e8e0d3' },
    { id: 'oat-coffee', name: '燕麦咖啡', accent: '#78472c', bg: '#faf5ee', soft: '#f3e5d7', ink: '#35281f', muted: '#725e51', line: '#eaded2' },
    { id: 'sky-blue', name: '晴空雾蓝', accent: '#2d5689', bg: '#f2f6fc', soft: '#dfebfa', ink: '#162945', muted: '#51637a', line: '#dce5f1' },
    { id: 'rose-mist', name: '柔雾玫瑰', accent: '#98425d', bg: '#fff4f5', soft: '#f8e1e9', ink: '#3a222b', muted: '#775663', line: '#f1dce2' },
    { id: 'violet-mist', name: '淡雅藤紫', accent: '#64458b', bg: '#f7f4fd', soft: '#ece4f9', ink: '#2b203f', muted: '#655570', line: '#e5def3' },
    { id: 'rock-gray', name: '极简岩灰', accent: '#36424b', bg: '#f3f5f6', soft: '#e4e9ec', ink: '#192330', muted: '#53606c', line: '#dde3e7' }
  ];

  let currentId = DEFAULT_THEME;
  let previewId = DEFAULT_THEME;
  let closingCommitted = false;
  let dialog = null;
  let grid = null;

  function themeById(id) {
    return THEMES.find(theme => theme.id === id) || null;
  }

  function readStored() {
    try {
      const value = window.localStorage.getItem(STORAGE_KEY);
      return themeById(value) ? value : null;
    } catch {
      return null;
    }
  }

  function writeStored(id) {
    try {
      window.localStorage.setItem(STORAGE_KEY, id);
      return true;
    } catch {
      return false;
    }
  }

  function updateEntry() {
    const theme = themeById(currentId) || THEMES[0];
    const swatch = document.getElementById('themeEntrySwatch');
    if (swatch) swatch.style.background = theme.accent;
    const name = document.getElementById('themeEntryName');
    if (name) name.textContent = theme.name;
    const entry = document.getElementById('themeEntry');
    if (entry) entry.setAttribute('aria-label', '主题颜色：' + theme.name);
  }

  function syncNativeTheme(theme) {
    try {
      const bridge = window.YixuNative;
      if (bridge && typeof bridge.applyThemeColors === 'function') {
        bridge.applyThemeColors(theme.bg, theme.accent);
      }
    } catch {
      // 非安卓壳或原生桥不可用时忽略，仅使用网页主题。
    }
  }

  function applyTheme(id) {
    const theme = themeById(id) || THEMES[0];
    document.documentElement.dataset.theme = theme.id;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme.accent);
    syncNativeTheme(theme);
    updateEntry();
    return theme;
  }

  function updatePressed() {
    if (!grid) return;
    for (const button of grid.querySelectorAll('.theme-option')) {
      const pressed = button.dataset.theme === previewId;
      button.setAttribute('aria-pressed', String(pressed));
      button.setAttribute('aria-checked', String(pressed));
    }
  }

  function buildGrid() {
    if (grid) return;
    grid = document.getElementById('themeGrid');
    if (!grid) return;
    grid.replaceChildren();
    for (const theme of THEMES) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'theme-option';
      button.dataset.theme = theme.id;
      button.setAttribute('role', 'radio');
      button.setAttribute('aria-checked', 'false');
      button.setAttribute('aria-pressed', 'false');
      const swatch = document.createElement('i');
      swatch.className = 'theme-swatch';
      swatch.style.background = theme.accent;
      swatch.style.setProperty('--tint', theme.soft);
      swatch.innerHTML = typeof window.icon === 'function' ? window.icon('check') : '';
      const label = document.createElement('span');
      label.className = 'theme-option-name';
      label.textContent = theme.name;
      button.append(swatch, label);
      button.addEventListener('click', () => {
        previewId = theme.id;
        applyTheme(previewId);
        updatePressed();
      });
      grid.append(button);
    }
  }

  function finishTheme(save) {
    if (!dialog || !dialog.open) return;
    if (save) {
      currentId = themeById(previewId) ? previewId : currentId;
      writeStored(currentId);
    }
    previewId = currentId;
    applyTheme(currentId);
    updatePressed();
    closingCommitted = true;
    dialog.close();
  }

  function openThemeDialog() {
    buildGrid();
    if (!dialog) return;
    const stored = readStored();
    if (stored) currentId = stored;
    previewId = currentId;
    applyTheme(currentId);
    updatePressed();
    closingCommitted = false;
    if (!dialog.open) dialog.showModal();
    const selected = grid ? grid.querySelector('[aria-pressed="true"]') : null;
    if (selected) {
      try {
        selected.focus({ preventScroll: true });
      } catch {
        selected.focus();
      }
    }
  }

  function init() {
    dialog = document.getElementById('themeDialog');
    buildGrid();
    const stored = readStored();
    const initial = themeById(document.documentElement.dataset.theme);
    currentId = stored || (initial ? initial.id : DEFAULT_THEME);
    previewId = currentId;
    applyTheme(currentId);
    if (!dialog) return;
    const cancel = document.getElementById('themeCancel');
    const done = document.getElementById('themeDone');
    if (cancel) cancel.addEventListener('click', () => finishTheme(false));
    if (done) done.addEventListener('click', () => finishTheme(true));
    dialog.addEventListener('cancel', event => {
      event.preventDefault();
      finishTheme(false);
    });
    dialog.addEventListener('click', event => {
      if (event.target === dialog) finishTheme(false);
    });
    dialog.addEventListener('close', () => {
      if (closingCommitted) {
        closingCommitted = false;
      } else {
        previewId = currentId;
        applyTheme(currentId);
        updatePressed();
      }
      updateEntry();
    });
  }

  window.yixuTheme = {
    THEMES,
    DEFAULT_THEME,
    STORAGE_KEY,
    current: () => currentId,
    themeById,
    applyTheme,
  };
  window.openThemeDialog = openThemeDialog;
  window.updateThemeEntry = updateEntry;

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
