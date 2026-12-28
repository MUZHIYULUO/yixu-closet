(() => {
  'use strict';

  const EXPECTED_SW_VERSION = 'ios-4';
  const IOS = window.__yixuIOS || { ios: false, standalone: false, safari: false, localFile: location.protocol === 'file:', gate: false };
  const bar = $('#installBar');
  const guide = $('#iosGuide');
  const offlineBanner = $('#iosOfflineBanner');
  const standalone = Boolean(IOS.standalone);
  const isIOS = Boolean(IOS.ios);
  const gated = Boolean(IOS.gate);
  const localFile = Boolean(IOS.localFile);

  let promptEvent = null;
  let dismissed = false;
  let swRegistration = null;
  let preparingPromise = null;
  let controllerListenerBound = false;
  const state = {
    phase: localFile ? 'local' : ('serviceWorker' in navigator ? 'preparing' : 'unsupported'),
    ready: false,
    failed: false,
    version: '',
    missingCount: null,
    error: '',
  };

  function offlineStatusText() {
    if (localFile) return '本地文件预览不启用离线缓存';
    if (state.ready) return '离线已准备好，可断网使用';
    if (state.phase === 'unsupported') return '当前浏览器不支持离线缓存，请使用 Safari 打开并添加到主屏幕';
    if (state.phase === 'failed') return '离线准备失败，请保持联网后重试';
    if (!navigator.onLine) return '当前离线，尚未完成离线准备；请联网打开一次后再试';
    return '正在准备离线缓存，请保持联网…';
  }

  function applyStatusToUI() {
    const text = offlineStatusText();
    const guideStatus = $('#iosOfflineStatus');
    if (guideStatus) guideStatus.textContent = text;
    if (guide) guide.dataset.phase = state.phase;
    const showGuide = gated || Boolean(IOS.gate);
    if (guide) {
      guide.hidden = !showGuide;
      if (showGuide && IOS.ios && !IOS.safari) {
        const other = $('#iosOtherBrowserNote');
        if (other) other.hidden = false;
      }
    }
    document.documentElement.dataset.gate = showGuide ? 'on' : 'off';
    document.documentElement.classList.toggle('ios-gated', showGuide);
    if (gated && document.documentElement.dataset.iosGate !== 'on') {
      document.documentElement.dataset.iosGate = 'on';
    }
    const retryGuide = $('#iosRetryOffline');
    if (retryGuide) retryGuide.hidden = state.phase !== 'failed';
    const retryBanner = $('#iosOfflineRetry');
    if (retryBanner) retryBanner.hidden = state.phase !== 'failed';
    if (offlineBanner) {
      const showBanner = isIOS && standalone && state.phase !== 'ready' && state.phase !== 'local';
      offlineBanner.hidden = !showBanner;
      const bannerText = $('#iosOfflineBannerText');
      if (bannerText) bannerText.textContent = text;
      offlineBanner.dataset.phase = state.phase;
    }
    if (bar) {
      if (isIOS) bar.hidden = true;
      else if (window.YixuNative) bar.hidden = true;
    }
    if ($('#installInfo')) window.installInfo();
  }

  function setPhase(phase, error = '') {
    state.phase = phase;
    state.error = error;
    state.failed = phase === 'failed';
    if (phase !== 'ready') state.ready = false;
    applyStatusToUI();
  }

  function setReady(version) {
    const wasReady = state.ready;
    state.ready = true;
    state.failed = false;
    state.phase = 'ready';
    state.error = '';
    if (version) state.version = version;
    applyStatusToUI();
    if (!wasReady && isIOS && standalone && !gated && !localFile) {
      try {
        if (!sessionStorage.getItem('yixu-ios-ready-toast')) {
          sessionStorage.setItem('yixu-ios-ready-toast', '1');
          setTimeout(() => {
            if (typeof window.toast === 'function') window.toast('离线已就绪，可断网使用');
          }, 350);
        }
      } catch {
        // 隐私模式或存储受限时忽略一次性提示标记。
      }
    }
  }

  function showStandaloneWelcome() {
    if (!isIOS || !standalone || gated) return;
    try {
      if (localStorage.getItem('yixu-ios-standalone-seen')) return;
      localStorage.setItem('yixu-ios-standalone-seen', '1');
    } catch {
      return;
    }
    const welcome = $('#iosOfflineBannerText');
    if (welcome && offlineBanner && !offlineBanner.hidden && state.phase === 'preparing') {
      // 准备中的横幅优先显示离线状态；欢迎提示用一次性 toast，不打断准备信息。
    }
    setTimeout(() => {
      if (typeof window.toast === 'function') window.toast('已从主屏幕打开，可以开始录入。');
    }, 500);
  }

  function queryWorker(worker) {
    return new Promise(resolve => {
      if (!worker || typeof MessageChannel !== 'function') {
        resolve(null);
        return;
      }
      let settled = false;
      const channel = new MessageChannel();
      const finish = value => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try {
          channel.port1.close();
        } catch {
          // 忽略。
        }
        resolve(value);
      };
      const timer = setTimeout(() => finish(null), 2500);
      channel.port1.onmessage = event => finish(event.data || null);
      try {
        worker.postMessage({ type: 'YIXU_OFFLINE_STATUS' }, [channel.port2]);
      } catch {
        finish(null);
      }
    });
  }

  function isExpectedReadyReply(reply) {
    return Boolean(
      reply &&
      reply.type === 'YIXU_OFFLINE_STATUS' &&
      reply.version === EXPECTED_SW_VERSION &&
      reply.ready === true
    );
  }

  async function checkController() {
    const controller = navigator.serviceWorker && navigator.serviceWorker.controller;
    if (!controller) return false;
    const reply = await queryWorker(controller);
    if (isExpectedReadyReply(reply)) {
      state.missingCount = reply.missingCount;
      state.version = reply.version;
      setReady(reply.version);
      return true;
    }
    return false;
  }

  function wait(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  async function prepareOffline() {
    if (preparingPromise) return preparingPromise;
    preparingPromise = (async () => {
      if (localFile) {
        setPhase('local');
        return false;
      }
      if (!('serviceWorker' in navigator)) {
        setPhase('unsupported');
        return false;
      }
      if (state.ready && state.version === EXPECTED_SW_VERSION) {
        return true;
      }
      try {
        if (await checkController()) return true;
      } catch {
        // 继续走注册流程。
      }
      setPhase('preparing');
      try {
        const registration = await navigator.serviceWorker.register('./sw.js', { scope: './' });
        swRegistration = registration;
        try {
          // 安装失败后点“重试”或首次注册未自动启动安装时，主动触发一次更新检查。
          if (registration.update) registration.update().catch(() => {});
        } catch {
          // 离线或浏览器限制时忽略，由后续等待与状态提示处理。
        }
        if (!controllerListenerBound) {
          controllerListenerBound = true;
          navigator.serviceWorker.addEventListener('controllerchange', () => {
            checkController().catch(() => {});
          });
        }
        const deadline = Date.now() + 25000;
        let sawRedundant = false;
        let lastUpdateCheck = 0;
        let sawWorker = false;
        const startedAt = Date.now();
        while (Date.now() < deadline) {
          const active = registration.active;
          if (active) sawWorker = true;
          if (active && active.state === 'activated') {
            const reply = await queryWorker(active);
            if (reply && reply.type === 'YIXU_OFFLINE_STATUS' && reply.version === EXPECTED_SW_VERSION) {
              state.missingCount = reply.missingCount;
              state.version = reply.version;
              if (reply.ready) {
                setReady(reply.version);
                return true;
              }
            }
          }
          const installing = registration.installing || registration.waiting;
          if (installing) {
            sawWorker = true;
            if (installing.state === 'redundant') sawRedundant = true;
            if (installing.state === 'waiting') {
              try {
                installing.postMessage({ type: 'YIXU_SKIP_WAITING' });
              } catch {
                // 忽略。
              }
            }
          }
          if (sawRedundant && !registration.active) {
            throw new Error('离线缓存安装失败');
          }
          if (!installing && !registration.active) {
            if (sawWorker) throw new Error('离线缓存安装失败');
            if (Date.now() - startedAt > 2500) throw new Error('离线缓存安装失败');
          }
          if (!installing && registration.active && registration.active.state === 'activated' &&
              sawWorker && !sawRedundant && Date.now() - startedAt > 8000 &&
              state.version !== EXPECTED_SW_VERSION) {
            throw new Error('离线缓存更新未完成');
          }
          if (!registration.installing && !registration.waiting && registration.active && registration.active.state === 'activated' && state.version !== EXPECTED_SW_VERSION) {
            // 旧版本可能尚未更新到新 sw.js，主动触发一次更新检查后继续等待。
            if (Date.now() - lastUpdateCheck > 2000) {
              lastUpdateCheck = Date.now();
              try {
                await registration.update();
              } catch {
                // 离线或网络受限时继续轮询，超时后给出失败状态。
              }
            }
          }
          await wait(150);
        }
        throw new Error('离线缓存准备超时');
      } catch (error) {
        setPhase('failed', error && error.message ? error.message : '离线缓存准备失败');
        return false;
      } finally {
        preparingPromise = null;
      }
    })();
    return preparingPromise;
  }

  window.yixuPWA = {
    EXPECTED_SW_VERSION,
    state: () => ({ ...state }),
    statusText: offlineStatusText,
    prepare: () => prepareOffline(),
    retry: () => prepareOffline(),
    checkController: () => checkController(),
  };

  /* ----------------------- 设置面板中的安装 / 离线信息 ---------------------- */

  if (window.YixuNative) {
    window.installInfo = () => {
      const box = $('#installInfo');
      if (!box) return;
      box.innerHTML = '<h3>衣序 · 安卓离线版</h3><p>衣物仅存于这台手机。应用无需联网，卸载前请导出备份。</p>';
    };
  } else {
    window.installInfo = () => {
      const box = $('#installInfo');
      if (!box) return;
      box.replaceChildren();
      const title = document.createElement('h3');
      const note = document.createElement('p');
      const status = document.createElement('p');
      status.className = 'note pwa-status';
      status.textContent = offlineStatusText();
      if (isIOS) {
        if (standalone) {
          title.textContent = '衣序 · 主屏幕应用';
          note.textContent = '已从主屏幕独立打开。衣物、分类、搭配与备份只保存在这台设备的主屏幕应用里，不会上传。Safari 标签页与主屏幕应用的数据互不相通，请始终从主屏幕图标打开。';
        } else {
          title.textContent = '添加到主屏幕';
          note.textContent = IOS.safari
            ? '请点 Safari 的分享按钮，选择「添加到主屏幕」，再从主屏幕图标打开后开始录入。'
            : '请先在 Safari 中打开本页，再分享并选择「添加到主屏幕」。';
        }
        box.append(title, note, status);
        if (state.phase === 'failed') {
          const retry = document.createElement('button');
          retry.type = 'button';
          retry.className = 'primary';
          retry.textContent = '重试离线准备';
          retry.onclick = () => prepareOffline();
          box.append(retry);
        }
        return;
      }
      title.textContent = standalone ? '衣序已安装' : '安装到手机桌面';
      if (localFile) note.textContent = '本地文件版可直接使用。手机安装请用浏览器打开正式网址。';
      else if (state.failed) note.textContent = '离线准备失败，请保持联网后重试，或刷新页面。';
      else if (!state.ready) note.textContent = '正在准备离线使用，请保持联网…';
      else if (standalone) note.textContent = '离线已就绪，可以断网使用。';
      else note.textContent = '离线已就绪。可用浏览器菜单中的「安装应用」或「添加到主屏幕」安装。';
      box.append(title, note);
      if (promptEvent && state.ready && !standalone) {
        const btn = document.createElement('button');
        btn.textContent = '安装衣序';
        btn.className = 'primary';
        btn.onclick = install;
        box.append(btn);
      }
    };
  }

  async function install() {
    if (!promptEvent) return;
    const event = promptEvent;
    promptEvent = null;
    try {
      await event.prompt();
      if ((await event.userChoice).outcome === 'accepted') dismissed = true;
    } catch {
      if (typeof window.toast === 'function') window.toast('请从浏览器菜单选择安装应用');
    }
    applyStatusToUI();
  }

  if (bar) {
    const installNow = $('#installNow');
    const dismiss = $('#dismissInstall');
    if (installNow) installNow.onclick = install;
    if (dismiss) dismiss.onclick = () => { dismissed = true; if (bar) bar.hidden = true; };
  }
  window.addEventListener('beforeinstallprompt', event => {
    if (isIOS) return;
    event.preventDefault();
    promptEvent = event;
    if (bar && state.ready && !standalone && !dismissed) bar.hidden = false;
  });
  window.addEventListener('appinstalled', () => {
    dismissed = true;
    promptEvent = null;
    if (bar) bar.hidden = true;
    applyStatusToUI();
  });

  const retryGuide = $('#iosRetryOffline');
  if (retryGuide) retryGuide.onclick = () => prepareOffline();
  const retryBanner = $('#iosOfflineRetry');
  if (retryBanner) retryBanner.onclick = () => prepareOffline();

  window.addEventListener('online', () => {
    applyStatusToUI();
    if (!state.ready && state.phase !== 'preparing' && state.phase !== 'local' && state.phase !== 'unsupported') {
      prepareOffline();
    }
  });
  window.addEventListener('offline', () => applyStatusToUI());

  /* ------------------- 软键盘 / 视觉视口 / 安全区辅助 ------------------ */
  (function initViewportSupport() {
    const root = document.documentElement;
    function syncViewport() {
      const vv = window.visualViewport;
      const height = vv ? vv.height : window.innerHeight;
      const width = vv ? vv.width : window.innerWidth;
      const keyboard = vv ? Math.max(0, window.innerHeight - vv.height - (vv.offsetTop || 0)) : 0;
      root.style.setProperty('--vvh', Math.max(120, Math.round(height)) + 'px');
      root.style.setProperty('--vvw', Math.max(120, Math.round(width)) + 'px');
      root.style.setProperty('--keyboard-inset', Math.round(keyboard) + 'px');
      root.classList.toggle('keyboard-open', keyboard > 120);
      root.dataset.keyboard = keyboard > 120 ? 'on' : 'off';
    }
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', syncViewport);
      window.visualViewport.addEventListener('scroll', syncViewport);
    }
    window.addEventListener('resize', syncViewport);
    window.addEventListener('orientationchange', () => setTimeout(syncViewport, 120));
    syncViewport();

    document.addEventListener('focusin', event => {
      const target = event.target;
      if (!target || !target.matches || !target.matches('input:not([type="range"]):not([type="file"]), select, textarea')) return;
      if (!target.closest('dialog')) return;
      setTimeout(() => {
        if (document.activeElement !== target) return;
        try {
          target.scrollIntoView({ block: 'center', inline: 'nearest' });
        } catch {
          // 忽略滚动失败。
        }
      }, 260);
    });
  })();

  /* ------------------------------- 启动流程 ------------------------------ */

  applyStatusToUI();
  showStandaloneWelcome();
  prepareOffline().then(ready => {
    if (ready && standalone && !gated) applyStatusToUI();
  });
})();
