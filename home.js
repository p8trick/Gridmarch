/* 方寸战线 / Gridmarch · 主页逻辑 */
(function () {
  'use strict';

  /* ===== 配置：增删菜单只改这里 ===== */
  var VER = window.GM_VERSION || 'dev';       // 版本号在 index.html 里（唯一位置）；跳转时带上 ?v=，各页面据此给所有文件加版本号
  var PARAMS = new URLSearchParams(location.search);   // 开发用：index.html?go=battle&seed=N&debug=1 直接进战场
  var LANG_KEY = 'gridmarch.lang';
  var SFX_KEY = 'gridmarch.sfx';              // 界面音效开关（src/battle/sfx.js 读同一个键；'0' = 关）

  // 2.37：主页分层菜单。单人 = 固定对电脑；多人 → 同屏（两边都是玩家）/ 联机（未开放）。两种模式各存一份档。
  var SLOTS = { single: 'gridmarch.save', hot: 'gridmarch.save.hot' };
  function readSave(mode) { try { var d = JSON.parse(load(SLOTS[mode])); return d && d.game ? d : null; } catch (e) { return null; } }
  function latest() { var a = readSave('single'), b = readSave('hot'); return b && (!a || (b.savedAt || 0) > (a.savedAt || 0)) ? 'hot' : a ? 'single' : null; }
  function item(id, zh, en, go, off) { return { id: id, zh: zh, en: en, go: go, off: off }; }
  function cont(mode, tag) {
    var d = mode && readSave(mode), day = d ? d.game.day : 0;
    var zhTag = tag ? (mode === 'hot' ? '同屏 ' : '单人 ') : '', enTag = tag ? (mode === 'hot' ? 'Hot-seat ' : 'Solo ') : '';
    return item('continue', d ? '继续 · ' + zhTag + '第' + day + '天' : '继续', d ? 'Continue · ' + enTag + 'Day ' + day : 'Continue', { resume: mode }, !d);
  }
  var BACK = function (to) { return item('back', '返回', 'Back', { page: to }); };
  function start(mode) { var has = !!readSave(mode); return item('new', '新开一局', 'New Game', has ? { page: 'over-' + mode } : mode === 'hot' ? { page: 'setup' } : { battle: mode }); }
  var setup = { red: 0, blue: 0, wx: 0, money: 0 }, MONEY = [0, 5000, 10000, 20000], WHO = [['玩家', 'Player'], ['电脑', 'CPU']];
  function opt(k, zh, en, v) { return item(k, zh + '：' + v[0], en + ': ' + v[1], { cycle: k, n: k === 'money' ? MONEY.length : 2 }); }
  function setupOpts() { return { ai: [setup.blue ? 0 : -1, setup.red ? 1 : -1].filter(function (x) { return x >= 0; }), weather: !setup.wx, bonus: MONEY[setup.money] }; }
  var PAGES = {
    root: function () { return [cont(latest(), true), item('single', '单人对战', 'Single Player', { page: 'single' }), item('multi', '多人对战', 'Multiplayer', { page: 'multi' }),
      item('editor', '编辑器', 'Editor', { toast: 'soon' }), item('settings', '设置', 'Settings', { settings: true })]; },
    single: function () { return [cont('single'), start('single'), BACK('root')]; },
    multi: function () { return [item('hot', '同屏对战', 'Hot-seat', { page: 'hot' }), item('lan', '联机对战', 'Online', { toast: 'soon' }), BACK('root')]; },
    hot: function () { return [cont('hot'), start('hot'), BACK('multi')]; },
    setup: function () { var m = '+' + MONEY[setup.money]; return [opt('blue', '蓝方', 'Blue', WHO[setup.blue]), opt('red', '红方', 'Red', WHO[setup.red]), opt('wx', '天气', 'Weather', setup.wx ? ['关', 'Off'] : ['开', 'On']),
      opt('money', '资金加成', 'Bonus', [m, m]), item('go', '开始', 'Start', { battle: 'hot', wipe: true }), BACK('hot')]; },
    'over-single': function () { return [item('yes', '覆盖旧存档并开局', 'Overwrite save & start', { battle: 'single', wipe: true }), BACK('single')]; },
    'over-hot': function () { return [item('yes', '覆盖旧存档并开局', 'Overwrite save & start', { page: 'setup' }), BACK('hot')]; }
  };
  var page = 'root', MENU = [];

  var TITLE = {
    zh: { src: 'assets/title/title-zh.webp', alt: '方寸战线' },
    en: { src: 'assets/title/title-en.webp', alt: 'Gridmarch' }
  };
  var STR = {
    zh: { settings: '设置', language: '语言', quality: '画质', volume: '音效', on: '开', off: '关', soon: '即将开放', close: '关闭', doc: '方寸战线 · Gridmarch' },
    en: { settings: 'Settings', language: 'Language', quality: 'Graphics', volume: 'Sound', on: 'On', off: 'Off', soon: 'Coming soon', close: 'Close', doc: 'Gridmarch' }
  };

  /* ===== 工具 ===== */
  var $ = function (s) { return document.querySelector(s); };
  function load(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function store(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

  var menuEl = $('#menu'), titleEl = $('#title'), toastEl = $('#toast'), sheet = $('#settings');
  var lang = load(LANG_KEY) === 'en' ? 'en' : 'zh';
  var items = [], sel = -1, toastTimer = 0;
  /* 界面音效（0.94）：合成音，没有音频文件；主页 + 战场所有按钮的点击声都在 sfx.js 里统一挂（document 捕获阶段），这里只负责设置里的开关 */
  var sfxP = import('./src/battle/sfx.js').then(function (m) { m.sfx.install(); return m.sfx; });
  sfxP.catch(function () { /* 音效加载失败：静音继续，不影响游戏 */ });

  /* ===== 菜单 ===== */
  function build() {
    MENU = PAGES[page](); menuEl.innerHTML = ''; menuEl.classList.toggle('compact', page === 'setup'); items = []; sel = -1;
    MENU.forEach(function (m, i) {
      var li = document.createElement('li');
      li.style.setProperty('--i', i);
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'item';
      b.dataset.id = m.id;
      if (m.off) b.setAttribute('aria-disabled', 'true');
      b.innerHTML = '<span class="txt"><span class="main"></span></span>';
      li.appendChild(b);
      menuEl.appendChild(li);
      items.push(b);
    });
  }
  function show(p) { page = p; build(); applyLang(); for (var i = 0; i < items.length; i++) if (!isDisabled(i)) { select(i); break; } }
  function isDisabled(i) { return items[i].getAttribute('aria-disabled') === 'true'; }
  function select(i, focus) {
    if (i < 0 || i >= items.length || isDisabled(i)) return;
    if (sel >= 0) items[sel].classList.remove('is-sel');
    sel = i;
    items[i].classList.add('is-sel');
    if (focus) items[i].focus({ preventScroll: true });
  }
  function move(d) {
    var n = items.length, i = sel;
    for (var k = 0; k < n; k++) {
      i = (i + d + n) % n;
      if (!isDisabled(i)) return select(i, true);
    }
  }
  function toast(key) {
    toastEl.textContent = STR[lang][key] || key;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, 1600);
  }
  function activate(i) {
    if (isDisabled(i)) return;
    var g = MENU[i].go;
    if (g.battle) { if (g.wipe) { try { localStorage.removeItem(SLOTS[g.battle]); } catch (e) {} } setTimeout(function () { enterBattle(null, false, g.battle); }, 120); }
    else if (g.resume) { setTimeout(function () { enterBattle(null, true, g.resume); }, 120); }   // 0.99 继续：读存档回到战场
    else if (g.page) { show(g.page); }
    else if (g.cycle) { setup[g.cycle] = (setup[g.cycle] + 1) % g.n; show(page); select(i); }
    else if (g.settings) { openSettings(); }
    else if (g.toast) { toast(g.toast); }
  }

  menuEl.addEventListener('pointerdown', function (e) {
    var b = e.target.closest('.item');
    if (b) select(items.indexOf(b));
  });
  menuEl.addEventListener('click', function (e) {
    var b = e.target.closest('.item');
    if (b) { select(items.indexOf(b)); activate(items.indexOf(b)); }
  });
  document.addEventListener('keydown', function (e) {
    if (battleOn) return;
    if (!sheet.hidden) { if (e.key === 'Escape') closeSettings(); return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
    else if (e.key === 'Enter' && document.activeElement.tagName !== 'BUTTON' && sel >= 0) activate(sel);
  });

  /* ===== 设置 ===== */
  function openSettings() { sheet.hidden = false; $('#closeSettings').focus({ preventScroll: true }); }
  function closeSettings() { sheet.hidden = true; if (sel >= 0) items[sel].focus({ preventScroll: true }); }
  $('#closeSettings').addEventListener('click', closeSettings);
  sheet.addEventListener('click', function (e) { if (e.target === sheet) closeSettings(); });
  sheet.addEventListener('click', function (e) {
    var b = e.target.closest('[data-lang]');
    if (b) { lang = b.dataset.lang === 'en' ? 'en' : 'zh'; store(LANG_KEY, lang); applyLang(); try { window.dispatchEvent(new Event('gm-lang')); } catch (e) {} }
    var s = e.target.closest('[data-sfx]');
    if (s) { var v = s.dataset.sfx === '1'; store(SFX_KEY, v ? '1' : '0'); renderSfx(); sfxP.then(function (x) { x.setEnabled(v); }).catch(function () {}); }
  });
  function renderSfx() {
    var on = load(SFX_KEY) !== '0';
    Array.prototype.forEach.call(document.querySelectorAll('[data-sfx]'), function (el) { el.setAttribute('aria-pressed', (el.dataset.sfx === '1') === on ? 'true' : 'false'); });
  }

  /* ===== 语言：标题图与文字一起切换，中英文不同时出现 ===== */
  function applyLang() {
    var s = STR[lang];
    document.documentElement.lang = lang === 'en' ? 'en' : 'zh-CN';
    document.title = s.doc;
    titleEl.src = TITLE[lang].src;
    titleEl.alt = TITLE[lang].alt;
    $('.title').dataset.lang = lang;
    items.forEach(function (b, i) {
      var m = MENU[i];
      b.querySelector('.main').textContent = lang === 'en' ? m.en : m.zh;
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-i18n]'), function (el) {
      el.textContent = s[el.dataset.i18n];
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-lang]'), function (el) {
      el.setAttribute('aria-pressed', el.dataset.lang === lang ? 'true' : 'false');
    });
    $('#closeSettings').setAttribute('aria-label', s.close);
    renderSfx();
  }


  /* ===== 虚拟横屏舞台：iPhone 竖屏锁定时整页转 90°（src/battle/stage.js，主页和战场共用这一个舞台）。主页没有换边按钮：在战场里换，选择存在本机，主页自动跟着 ===== */
  var stageEl = $('#stage'), bgEl = $('#bg');
  var BG_WIDE = 'assets/home/home-bg.webp', BG_TALL = 'assets/home/home-bg-ipad.webp';
  function layout(st) {
    var tall = st.w / st.h <= 16 / 9;                   // 舞台比例 ≤ 16:9（iPad）用专属背景，其余（iPhone）用宽图
    stageEl.classList.toggle('tall', tall);
    stageEl.classList.toggle('vrot', st.rot !== 0);   // 0.96：舞台转过 90°（竖握 + 竖屏锁定的虚拟横屏）= 顶部毛玻璃在左边，主页左边距用 80px；真横屏没有毛玻璃，用 56px
    var src = tall ? BG_TALL : BG_WIDE;
    if (bgEl.getAttribute('src') !== src) bgEl.src = src;
  }
  var stageP = import('./src/battle/stage.js').then(function (m) {   // 经 index.html 的 importmap 自动带版本号
    var st = new m.Stage(stageEl);
    st.onChange(layout); layout(st);
    stageEl.classList.add('ready');
    return st;
  });
  stageP.catch(function () { bgEl.src = BG_WIDE; stageEl.classList.add('ready'); });   // 舞台加载失败：按原样显示

  /* ===== 视图切换：主页 ↔ 战场都在这一个文档里（不跳转页面，系统边缘滑动手势就没有历史可翻）=====
     战场是 src/battle/main.js 里的模块，第一次进入时才载入；退出时它自己释放显存。 */
  var homeEl = $('#homeView'), battleEl = $('#battle'), battleOn = false;
  /* 存档（0.99）：战场里暂停菜单「返回主页」写 gridmarch.save（src/battle/main.js saveGame）；「继续」读它，没有存档时灰着 */
  function enterBattle(seed, resume, mode) {
    if (battleOn) return;
    var save = null;
    if (resume) {
      try { save = JSON.parse(load(SLOTS[mode])); } catch (e) { save = null; }
      if (!save || !save.game) { try { localStorage.removeItem(SLOTS[mode]); } catch (e) {} show(page); toast(lang === 'en' ? 'Save data is damaged' : '存档已损坏，无法继续'); return; }
    }
    battleOn = true;
    homeEl.hidden = true; battleEl.hidden = false;
    battleEl.innerHTML = '';
    // 0.63：进度条。先把战场用到的模块文件逐个预载（按已下载个数推进前 40%），再 import（命中缓存）；生成战场那段由 mountBattle 接着走
    var ldP = import('./src/battle/loading.js').then(function (L) {
      var ld = L.createLoading().attach(battleEl); ld.to(4, 300);
      var urls = [];
      try { var im = JSON.parse(document.querySelector('script[type="importmap"]').textContent).imports; for (var k in im) if (/\.js(\?|$)/.test(im[k])) urls.push(im[k]); } catch (e) { /* 读不到清单就不预载，直接 import */ }
      return L.preload(urls, function (p) { ld.to(4 + p * 36, 150); }).then(function () { return ld; });
    }).catch(function () { return null; });   // 进度条本身出问题：不影响进入战场，mountBattle 会自己建一个
    ldP.then(function (ld) { return Promise.all([stageP, import('./src/battle/main.js')]).then(function (r) { return [r[0], r[1], ld]; }); }).then(function (r) {
      return r[1].mountBattle(battleEl, r[0], { mode: mode, setup: mode === 'hot' && !resume && !PARAMS.has('go') ? setupOpts() : null, seed: seed, army: PARAMS.has('units'), resume: save, debug: PARAMS.has('debug'), onExit: exitBattle, loading: r[2] });
    }).catch(function (e) {
      exitBattle(); toast('载入战场失败：' + (e && e.message || e));
    });
  }
  function exitBattle() {
    battleOn = false;
    battleEl.hidden = true; battleEl.innerHTML = '';
    homeEl.hidden = false; show('root');
  }

  /* ===== 启动 ===== */
  $('#ver').textContent = 'v' + VER;   // 右下角版本号
  // 1.01：点版本号 = 去「毛玻璃提示页」（blur-tip.html）：iOS 27 顶部毛玻璃用系统返回手势回到主页可暂时消除
  $('#ver').onclick = function () { location.href = 'blur-tip.html?v=' + VER; };
  build();
  applyLang();
  for (var i = 0; i < items.length; i++) { if (!isDisabled(i)) { select(i); break; } }
  if (PARAMS.get('go') === 'battle') enterBattle(PARAMS.get('seed'), false, PARAMS.has('ai') ? 'single' : 'hot');   // 开发直达
  // 预载另一种语言的标题，切换时无延迟
  setTimeout(function () { new Image().src = TITLE[lang === 'zh' ? 'en' : 'zh'].src; }, 800);
})();
