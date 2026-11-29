/* =====================================================================
   합동 비서실 · 대시보드 스크립트
   - Firebase Realtime Database(office/…, dashboard/…)를 실시간으로 읽는다.
   - 매물 모니터·할 일은 dashboard/ 아래에 저장하며, 처음 열 때만 기본 항목을 넣는다.
   - 공개 페이지이므로 개인정보는 다루지 않는다.
   ===================================================================== */
(function () {
  'use strict';

  var SDK = 'https://www.gstatic.com/firebasejs/10.12.5/';
  var $ = function (id) { return document.getElementById(id); };

  /* 처음 열었을 때 넣어 둘 기본 항목 (이미 dashboard/meta 가 있으면 넣지 않는다) */
  var SEED_MONITORS = {
    hp8710: {
      name: 'HP 오피스젯 프로 8710',
      target: 150000,
      status: '대기 중 (현재 시세 27~33만원대 · 부품 5~12만원대)',
      url: 'https://www.daangn.com/kr/buy-sell/s/?search=hp8710',
      ts: 1795860000000
    }
  };
  var SEED_TODOS = {
    t1: { text: '합동 비서실 안드로이드 홈 화면에 앱 설치', done: false, ts: 1795860000100 },
    t2: { text: 'HP 8710 당근 매물 동네/택배 조건 정하기', done: false, ts: 1795860000200 },
    t3: { text: '대시보드에 추가할 위젯 아이디어 정하기', done: false, ts: 1795860000300 }
  };

  var state = {
    members: 0,
    chat: 0,
    board: 0,
    monitors: [],
    todos: [],
    feed: []
  };

  /* 첫 응답이 오기 전에는 0을 단정하지 않는다 */
  var loaded = { members: false, todos: false, monitors: false, posts: false };

  var fb = null;          // Firebase 모듈 묶음
  var db = null;
  var connected = false;
  var connectedOnce = false;
  var waitedLong = false;
  var seedTried = false;
  var toastTimer = null;

  /* ------------------------------ 작은 도구들 ------------------------------ */

  function toast(message) {
    var t = $('toast');
    if (!t) return;
    t.textContent = message;
    t.hidden = false;
    requestAnimationFrame(function () { t.classList.add('is-visible'); });
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      t.classList.remove('is-visible');
      setTimeout(function () { t.hidden = true; }, 240);
    }, 2600);
  }

  function num(v) {
    if (v === null || v === undefined || v === '') return null;
    var n = Number(v);
    return Number.isFinite(n) ? n : null;
  }

  function won(n) {
    var v = num(n);
    if (v === null) return '';
    return v.toLocaleString('ko-KR') + '원';
  }

  /* 150000 -> "15만 원", 155000 -> "15만 5,000원" */
  function shortWon(n) {
    var v = num(n);
    if (v === null) return '';
    if (v >= 10000) {
      var man = Math.floor(v / 10000);
      var rest = v % 10000;
      return man + '만' + (rest ? ' ' + rest.toLocaleString('ko-KR') + '원' : '\u00A0원');
    }
    return won(v);
  }

  function relTime(ts) {
    var t = num(ts);
    if (!t) return '';
    var diff = Date.now() - t;
    if (diff < 0) diff = 0;
    var min = Math.floor(diff / 60000);
    if (min < 1) return '방금';
    if (min < 60) return min + '분 전';
    var hour = Math.floor(min / 60);
    if (hour < 24) return hour + '시간 전';
    var day = Math.floor(hour / 24);
    if (day < 7) return day + '일 전';
    var d = new Date(t);
    return (d.getMonth() + 1) + '.' + d.getDate();
  }

  function safeUrl(raw) {
    var u = String(raw || '').trim();
    if (!u) return '';
    if (!/^https?:\/\//i.test(u)) {
      if (/^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(u)) u = 'https://' + u;
      else return '';
    }
    return u;
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  /* ------------------------------ 연결 배지 ------------------------------ */

  function setBadge() {
    var badge = $('modeBadge');
    var text = $('modeText');
    if (!badge || !text) return;
    badge.classList.toggle('is-live', connected);
    if (connected) {
      connectedOnce = true;
      text.textContent = '실시간 연결됨';
      badge.title = 'Firebase Realtime Database에 연결되어 있어요';
    } else if (fb && connectedOnce) {
      text.textContent = '재연결 중…';
      badge.title = '네트워크가 끊겨 다시 연결하는 중이에요';
    } else if (fb && waitedLong) {
      text.textContent = '연결 안 됨';
      badge.title = '실시간 연결이 되지 않았어요. 새로고침하면 다시 시도합니다.';
    } else {
      text.textContent = '연결 확인 중…';
      badge.title = 'Firebase 실시간 데이터베이스에 연결하는 중이에요';
    }
  }

  /* ------------------------------ KPI 계산 ------------------------------ */

  function todoStats() {
    var total = state.todos.length;
    var done = state.todos.filter(function (t) { return t.done; }).length;
    return { total: total, done: done, pct: total ? Math.round((done / total) * 100) : 0 };
  }

  function monitorSummary() {
    var items = state.monitors.filter(function (m) { return num(m.target) !== null; });
    if (!items.length) return '';
    items.sort(function (a, b) { return num(a.target) - num(b.target); });
    var best = items[0];
    return best.name + ' ≤ ' + shortWon(best.target) +
      (state.monitors.length > 1 ? ' 외 ' + (state.monitors.length - 1) + '건' : '');
  }

  function renderKpis() {
    /* 접속 중인 픽클 */
    if (loaded.members) {
      $('kpiMembers').textContent = String(state.members);
      $('kpiMembersSub').textContent = state.members
        ? '지금 오피스에 접속해 있어요'
        : '지금은 접속 중인 픽클이 없어요';
    } else {
      $('kpiMembers').textContent = '–';
      $('kpiMembersSub').textContent = '오피스에 접속한 사람 수';
    }

    /* 오피스 글·채팅 */
    if (loaded.posts) {
      $('kpiPosts').textContent = String(state.chat + state.board);
      $('kpiPostsSub').textContent = '채팅 ' + state.chat + ' · 게시판 ' + state.board;
    } else {
      $('kpiPosts').textContent = '–';
      $('kpiPostsSub').textContent = '채팅 · 게시판에 쌓인 글';
    }

    /* 매물 트래커 */
    if (loaded.monitors) {
      $('kpiMonitors').textContent = String(state.monitors.length);
      var summary = monitorSummary();
      $('kpiMonitorsSub').textContent = summary || '등록된 중고 매물 모니터';
    } else {
      $('kpiMonitors').textContent = '–';
      $('kpiMonitorsSub').textContent = '등록된 중고 매물 모니터';
    }

    /* 할 일 진행률 */
    var s = todoStats();
    if (loaded.todos) {
      $('kpiTodos').textContent = s.done + '/' + s.total;
      $('kpiTodoBar').style.width = s.pct + '%';
      $('kpiTodosSub').textContent = s.total
        ? (s.done === s.total ? '모두 마쳤어요 🎉' : s.pct + '% · ' + (s.total - s.done) + '개 남았어요')
        : '아래에서 첫 할 일을 적어 보세요';
    } else {
      $('kpiTodos').textContent = '–';
      $('kpiTodoBar').style.width = '0%';
      $('kpiTodosSub').textContent = '오늘 할 일을 체크해 보세요';
    }

    /* 할 일 카드 머리 */
    $('todoSub').textContent = loaded.todos ? (s.total + '개 중 ' + s.done + '개 완료') : '불러오는 중…';
    $('todoPct').textContent = s.pct + '%';
    $('todoBar').style.width = s.pct + '%';
    $('todoBarWrap').setAttribute('aria-valuenow', String(s.pct));
  }

  /* ------------------------------ 매물 모니터 ------------------------------ */

  function monitorNode(m) {
    var li = el('li', 'mon');
    li.dataset.id = m.id;

    var main = el('div', 'mon-main');

    var name = el('p', 'mon-name');
    name.appendChild(el('span', null, m.name || '이름 없는 매물'));
    if (num(m.target) !== null) name.appendChild(el('span', 'chip', '≤ ' + won(m.target)));
    main.appendChild(name);

    if (m.status) main.appendChild(el('p', 'mon-status', m.status));

    var url = safeUrl(m.url);
    if (url) {
      var link = el('a', 'mon-link', '바로 보기 ↗');
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      main.appendChild(link);
    }

    var actions = el('div', 'mon-actions');
    var edit = el('button', 'icon-btn', '수정');
    edit.type = 'button';
    edit.dataset.act = 'edit';
    edit.setAttribute('aria-label', (m.name || '매물') + ' 수정');
    var del = el('button', 'icon-btn is-danger', '삭제');
    del.type = 'button';
    del.dataset.act = 'del';
    del.setAttribute('aria-label', (m.name || '매물') + ' 삭제');
    actions.appendChild(edit);
    actions.appendChild(del);

    li.appendChild(main);
    li.appendChild(actions);
    return li;
  }

  function renderMonitors() {
    var list = $('monList');
    list.textContent = '';
    state.monitors.forEach(function (m) { list.appendChild(monitorNode(m)); });
    $('monEmpty').hidden = state.monitors.length > 0;

    var sub = monitorSummary();
    $('monSub').textContent = sub || '목표가 이하로 나오면 바로 확인해 보세요';

    renderKpis();
  }

  function field(labelText, inputEl) {
    var wrap = el('label', 'dash-field');
    wrap.appendChild(el('span', null, labelText));
    wrap.appendChild(inputEl);
    return wrap;
  }

  function input(type, value, placeholder, maxLength) {
    var i = document.createElement('input');
    i.type = type;
    i.value = value === null || value === undefined ? '' : String(value);
    if (placeholder) i.placeholder = placeholder;
    if (maxLength) i.maxLength = maxLength;
    return i;
  }

  function startEdit(li, m) {
    li.classList.add('is-editing');
    li.textContent = '';

    var box = el('div', 'mon-edit');

    var nameIn = input('text', m.name, '매물 이름', 60);
    var targetIn = input('number', num(m.target), '예: 150000');
    targetIn.min = '0';
    targetIn.step = '1000';
    targetIn.inputMode = 'numeric';
    var statusIn = input('text', m.status, '예: 대기 중', 120);
    var urlIn = input('text', m.url, 'https://…', 300);
    urlIn.inputMode = 'url';

    var row = el('div', 'dash-fields two');
    row.appendChild(field('매물 이름', nameIn));
    row.appendChild(field('목표 가격 (원)', targetIn));
    box.appendChild(row);
    box.appendChild(field('상태·메모', statusIn));
    box.appendChild(field('바로가기 링크', urlIn));

    var foot = el('div', 'dash-form-foot');
    var cancel = el('button', 'btn btn-ghost', '취소');
    cancel.type = 'button';
    var save = el('button', 'btn btn-primary', '저장');
    save.type = 'submit';
    foot.appendChild(cancel);
    foot.appendChild(save);
    box.appendChild(foot);

    var form = document.createElement('form');
    form.autocomplete = 'off';
    form.appendChild(box);
    li.appendChild(form);

    cancel.addEventListener('click', function () {
      li.classList.remove('is-editing');
      renderMonitors();
    });

    form.addEventListener('submit', async function (ev) {
      ev.preventDefault();
      var name = nameIn.value.trim();
      if (!name) { nameIn.focus(); return; }
      var targetRaw = targetIn.value.trim();
      var target = targetRaw === '' ? null : Number(targetRaw);
      if (targetRaw !== '' && (!Number.isFinite(target) || target < 0)) {
        toast('목표 가격을 숫자로 적어 주세요');
        targetIn.focus();
        return;
      }
      save.disabled = true;
      try {
        await fb.update(fb.ref(db, 'dashboard/monitors/' + m.id), {
          name: name,
          target: target,
          status: statusIn.value.trim(),
          url: safeUrl(urlIn.value),
          updatedAt: Date.now()
        });
        toast('매물 정보를 저장했어요');
      } catch (err) {
        console.warn('[대시보드] 매물 수정 실패:', err);
        toast('저장하지 못했어요. 연결을 확인해 주세요.');
      } finally {
        save.disabled = false;
      }
    });

    nameIn.focus();
    nameIn.select();
  }

  async function removeMonitor(m) {
    var label = (m.name || '이 매물') + '\n\n이 모니터를 지울까요?';
    if (!window.confirm(label)) return;
    try {
      await fb.remove(fb.ref(db, 'dashboard/monitors/' + m.id));
      toast('매물을 지웠어요');
    } catch (err) {
      console.warn('[대시보드] 매물 삭제 실패:', err);
      toast('지우지 못했어요. 연결을 확인해 주세요.');
    }
  }

  /* ------------------------------ 할 일 ------------------------------ */

  function todoNode(t) {
    var li = el('li', 'todo' + (t.done ? ' is-done' : ''));
    li.dataset.id = t.id;

    var box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = !!t.done;
    box.id = 'todo-' + t.id;
    box.dataset.act = 'toggle';

    var label = el('label', null, t.text || '(내용 없음)');
    label.setAttribute('for', box.id);

    var del = el('button', 'todo-del', '✕');
    del.type = 'button';
    del.dataset.act = 'del';
    del.setAttribute('aria-label', (t.text || '할 일') + ' 삭제');

    li.appendChild(box);
    li.appendChild(label);
    li.appendChild(del);
    return li;
  }

  function renderTodos() {
    var list = $('todoList');
    list.textContent = '';
    state.todos.forEach(function (t) { list.appendChild(todoNode(t)); });
    $('todoEmpty').hidden = state.todos.length > 0;
    renderKpis();
  }

  /* ------------------------------ 실시간 피드 ------------------------------ */

  function renderFeed() {
    var list = $('dashFeed');
    list.textContent = '';
    state.feed.slice(0, 12).forEach(function (item) {
      var li = el('li');
      li.appendChild(el('span', 'f-icon', item.icon || '·'));
      li.appendChild(el('span', 'f-text', item.text || ''));
      var ts = relTime(item.ts);
      if (ts) {
        var time = el('time', null, ts);
        if (item.ts) time.dateTime = new Date(item.ts).toISOString();
        li.appendChild(time);
      }
      list.appendChild(li);
    });
    $('feedEmpty').hidden = state.feed.length > 0;
    $('feedSub').textContent = state.feed.length
      ? '최근 ' + Math.min(state.feed.length, 12) + '건 · 실시간'
      : '최근 소식';
  }

  /* ------------------------------ Firebase ------------------------------ */

  function firebaseReady() {
    var c = window.FIREBASE_CONFIG || {};
    var marker = /YOUR_|your-project|YOUR_PROJECT/i;
    return !!(c.apiKey && c.databaseURL && !marker.test(String(c.apiKey)) && !marker.test(String(c.databaseURL)));
  }

  function listFromSnapshot(snap) {
    var val = snap.val() || {};
    return Object.keys(val).map(function (k) {
      var o = val[k] || {};
      o.id = k;
      return o;
    });
  }

  function listen() {
    /* 접속 중인 픽클 (onDisconnect 로 사라지므로 presence 그대로) */
    fb.onValue(fb.ref(db, 'office/members'), function (snap) {
      state.members = Object.keys(snap.val() || {}).length;
      loaded.members = true;
      renderKpis();
    });

    /* 채팅·게시판 글 수 */
    fb.onValue(fb.query(fb.ref(db, 'office/chat'), fb.limitToLast(200)), function (snap) {
      state.chat = Object.keys(snap.val() || {}).length;
      loaded.posts = true;
      renderKpis();
    });
    fb.onValue(fb.query(fb.ref(db, 'office/board'), fb.limitToLast(200)), function (snap) {
      state.board = Object.keys(snap.val() || {}).length;
      loaded.posts = true;
      renderKpis();
    });

    /* 오피스 실시간 피드 */
    fb.onValue(fb.query(fb.ref(db, 'office/feed'), fb.limitToLast(30)), function (snap) {
      state.feed = listFromSnapshot(snap)
        .sort(function (a, b) { return (num(b.ts) || 0) - (num(a.ts) || 0); });
      renderFeed();
    });

    /* 매물 모니터 */
    fb.onValue(fb.ref(db, 'dashboard/monitors'), function (snap) {
      state.monitors = listFromSnapshot(snap)
        .sort(function (a, b) { return (num(a.ts) || 0) - (num(b.ts) || 0); });
      loaded.monitors = true;
      renderMonitors();
    });

    /* 할 일 */
    fb.onValue(fb.ref(db, 'dashboard/todos'), function (snap) {
      state.todos = listFromSnapshot(snap)
        .sort(function (a, b) { return (num(a.ts) || 0) - (num(b.ts) || 0); });
      loaded.todos = true;
      renderTodos();
    });
  }

  async function seedIfNeeded() {
    if (seedTried || !fb) return;
    seedTried = true;
    try {
      var meta = await fb.get(fb.ref(db, 'dashboard/meta'));
      if (meta.exists()) return;
      var mons = await fb.get(fb.ref(db, 'dashboard/monitors'));
      var todos = await fb.get(fb.ref(db, 'dashboard/todos'));
      var jobs = [];
      if (!mons.exists()) jobs.push(fb.update(fb.ref(db, 'dashboard/monitors'), SEED_MONITORS));
      if (!todos.exists()) jobs.push(fb.update(fb.ref(db, 'dashboard/todos'), SEED_TODOS));
      if (jobs.length) {
        await Promise.all(jobs);
        toast('기본 매물과 할 일을 준비했어요');
      }
      await fb.set(fb.ref(db, 'dashboard/meta'), { seedVersion: 1, seededAt: Date.now() });
    } catch (err) {
      console.warn('[대시보드] 기본 항목 준비 실패:', err);
      seedTried = false;
    }
  }

  async function boot() {
    if (!firebaseReady()) {
      setBadge();
      toast('실시간 설정을 찾지 못했어요. firebase-config.js를 확인해 주세요.');
      return;
    }
    try {
      var mods = await Promise.all([
        import(SDK + 'firebase-app.js'),
        import(SDK + 'firebase-database.js')
      ]);
      var appMod = mods[0];
      var dbMod = mods[1];
      var app = appMod.initializeApp(window.FIREBASE_CONFIG);
      db = dbMod.getDatabase(app);
      fb = {
        ref: dbMod.ref,
        onValue: dbMod.onValue,
        push: dbMod.push,
        set: dbMod.set,
        update: dbMod.update,
        remove: dbMod.remove,
        get: dbMod.get,
        query: dbMod.query,
        limitToLast: dbMod.limitToLast
      };

      fb.onValue(fb.ref(db, '.info/connected'), function (snap) {
        connected = snap.val() === true;
        setBadge();
        if (connected) seedIfNeeded();
      });

      listen();

      /* 연결이 계속 안 되면 "연결 확인 중…"에 머무르지 않게 한다 */
      setTimeout(function () {
        if (!connected) { waitedLong = true; setBadge(); }
      }, 12000);
    } catch (err) {
      console.warn('[대시보드] 실시간 연결 실패:', err);
      setBadge();
      toast('실시간 연결에 실패했어요. 새로고침하면 다시 시도합니다.');
    }
  }

  /* ------------------------------ 이벤트 연결 ------------------------------ */

  function bindEvents() {
    /* 매물 추가 폼 */
    var monToggle = $('monToggle');
    var monForm = $('monForm');
    monToggle.addEventListener('click', function () {
      monForm.hidden = !monForm.hidden;
      if (!monForm.hidden) $('monName').focus();
    });
    $('monCancel').addEventListener('click', function () {
      monForm.reset();
      monForm.hidden = true;
    });

    monForm.addEventListener('submit', async function (ev) {
      ev.preventDefault();
      var name = $('monName').value.trim();
      if (!name) { $('monName').focus(); return; }
      var targetRaw = $('monTarget').value.trim();
      var target = targetRaw === '' ? null : Number(targetRaw);
      if (targetRaw !== '' && (!Number.isFinite(target) || target < 0)) {
        toast('목표 가격을 숫자로 적어 주세요');
        $('monTarget').focus();
        return;
      }
      var submit = monForm.querySelector('button[type="submit"]');
      submit.disabled = true;
      try {
        await fb.push(fb.ref(db, 'dashboard/monitors'), {
          name: name,
          target: target,
          status: $('monStatus').value.trim(),
          url: safeUrl($('monUrl').value),
          ts: Date.now()
        });
        monForm.reset();
        monForm.hidden = true;
        toast('매물을 추가했어요');
      } catch (err) {
        console.warn('[대시보드] 매물 추가 실패:', err);
        toast('추가하지 못했어요. 연결을 확인해 주세요.');
      } finally {
        submit.disabled = false;
      }
    });

    $('monList').addEventListener('click', function (ev) {
      var btn = ev.target.closest('button[data-act]');
      if (!btn) return;
      var li = btn.closest('.mon');
      if (!li) return;
      var m = state.monitors.filter(function (x) { return x.id === li.dataset.id; })[0];
      if (!m) return;
      if (btn.dataset.act === 'edit') startEdit(li, m);
      else if (btn.dataset.act === 'del') removeMonitor(m);
    });

    /* 할 일 */
    $('todoForm').addEventListener('submit', async function (ev) {
      ev.preventDefault();
      var inputEl = $('todoInput');
      var text = inputEl.value.trim();
      if (!text) { inputEl.focus(); return; }
      var submit = $('todoForm').querySelector('button[type="submit"]');
      submit.disabled = true;
      try {
        await fb.push(fb.ref(db, 'dashboard/todos'), { text: text, done: false, ts: Date.now() });
        inputEl.value = '';
        toast('할 일을 추가했어요');
      } catch (err) {
        console.warn('[대시보드] 할 일 추가 실패:', err);
        toast('추가하지 못했어요. 연결을 확인해 주세요.');
      } finally {
        submit.disabled = false;
        inputEl.focus();
      }
    });

    $('todoList').addEventListener('change', async function (ev) {
      var box = ev.target;
      if (box.dataset.act !== 'toggle') return;
      var li = box.closest('.todo');
      if (!li) return;
      try {
        await fb.set(fb.ref(db, 'dashboard/todos/' + li.dataset.id + '/done'), !!box.checked);
      } catch (err) {
        console.warn('[대시보드] 체크 저장 실패:', err);
        box.checked = !box.checked;
        toast('체크를 저장하지 못했어요');
      }
    });

    $('todoList').addEventListener('click', async function (ev) {
      var btn = ev.target.closest('button[data-act="del"]');
      if (!btn) return;
      var li = btn.closest('.todo');
      if (!li) return;
      try {
        await fb.remove(fb.ref(db, 'dashboard/todos/' + li.dataset.id));
        toast('할 일을 지웠어요');
      } catch (err) {
        console.warn('[대시보드] 할 일 삭제 실패:', err);
        toast('지우지 못했어요. 연결을 확인해 주세요.');
      }
    });

    /* 실시간 연결 안내 배지 */
    $('modeBadge').addEventListener('click', function () {
      toast(connected
        ? 'Firebase Realtime Database에 실시간으로 연결되어 있어요.'
        : '아직 연결되지 않았어요. 잠시 기다리거나 새로고침해 주세요.');
    });
  }

  /* ------------------------------ 시작 ------------------------------ */

  function start() {
    renderKpis();
    setBadge();
    bindEvents();
    boot();
  }

  /* 대표 전용 PIN 인증을 통과하기 전에는 대시보드 데이터를 불러오지 않는다 */
  if (window.PickleGate && !window.PickleGate.authed()) {
    window.PickleGate.onUnlock(start);
  } else {
    start();
  }
})();
