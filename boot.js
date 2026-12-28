(function () {
  'use strict';
  try {
    var saved = localStorage.getItem('yixu-theme');
    var known = ['milk-green', 'oat-coffee', 'sky-blue', 'rose-mist', 'violet-mist', 'rock-gray'];
    if (saved && known.indexOf(saved) >= 0) document.documentElement.dataset.theme = saved;
  } catch (e) {}

  var ua = navigator.userAgent || '';
  var nav = navigator;
  var ios = /iPhone|iPad|iPod/i.test(ua) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
  var standalone = nav.standalone === true;
  try {
    standalone = standalone ||
      (window.matchMedia && (matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches));
  } catch (e) {}
  var safari = ios && /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo|GSA|YaBrowser/i.test(ua);
  var gate = Boolean(ios && !standalone);
  window.__yixuIOS = {
    ios: ios,
    standalone: standalone,
    safari: safari,
    localFile: location.protocol === 'file:',
    gate: gate
  };
  document.documentElement.dataset.iosMode = !ios ? 'browser' : standalone ? 'standalone' : (safari ? 'safari' : 'other');
  if (gate) document.documentElement.dataset.iosGate = 'on';
})();
