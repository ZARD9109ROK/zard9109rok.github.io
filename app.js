/* =====================================================================
   합동 비서실 · 픽셀 오피스 — 앱 로직
   - 로컬 체험 모드 (localStorage + 시뮬레이션 픽클)
   - Firebase Realtime Database 연결 시 실시간 공유 모드
   ===================================================================== */
(function () {
  'use strict';

  const ART = window.OfficeArt;
  const W = ART.W, H = ART.H, ROOMS = ART.ROOMS;
  const STATUSES = ['대기 중', '회의 중', '작업 중', '휴식 중'];
  const ROOM_STATUS = { meeting: '회의 중', work: '작업 중', lounge: '휴식 중', corridor: '대기 중' };
  const STATUS_DOT = { '대기 중': '#7fb0d8', '회의 중': '#f0b95a', '작업 중': '#7ec45a', '휴식 중': '#c3a2e8' };
  const STATUS_ICON = { '대기 중': '✨', '회의 중': '🗣️', '작업 중': '💻', '휴식 중': '☕' };

  const $ = function (id) { return document.getElementById(id); };

  /* ------------------------------ 저장소 ------------------------------ */
  const store = {
    get: function (key, fallback) {
      try {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
      } catch (e) { return fallback; }
    },
    set: function (key, value) {
      try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* 저장 불가 시 무시 */ }
    }
  };
  const K = {
    profile: 'pickleOffice.profile.v1',
    uid: 'pickleOffice.uid.v1',
    chat: 'pickleOffice.chat.v1',
    board: 'pickleOffice.board.v1',
    feed: 'pickleOffice.feed.v1'
  };

  /* ------------------------------ 상태 ------------------------------ */
  const state = {
    mode: 'local',            // 'local' | 'live'
    connected: null,
    connecting: false,
    meId: null,
    joined: false,
    members: new Map(),       // id -> {id,name,glyph,color,room,status,message,host,bot,ts}
    actors: new Map(),        // id -> 배치/애니메이션 상태
    chat: [],
    board: [],
    feed: [],
    tab: 'chat',
    hoverRoom: null
  };

  const HOST = {
    id: 'host', name: '피니', glyph: 'ㅍ', color: '#7ec45a',
    room: 'work', status: '작업 중', message: '오늘 할 일 정리 중', host: true, ts: Date.now()
  };
  const BOTS = [
    { id: 'bot-rumi', name: '루미', glyph: 'ㄹ', color: '#b39ddb', room: 'meeting', status: '회의 중', message: '회의 자료 정리' },
    { id: 'bot-sogeum', name: '소금', glyph: 'ㅅ', color: '#8fbfe8', room: 'work', status: '작업 중', message: '할 일 목록 정리' },
    { id: 'bot-bori', name: '보리', glyph: 'ㅂ', color: '#f5c76a', room: 'lounge', status: '휴식 중', message: '커피 한 잔 ☕' }
  ];

  /* ------------------------------ DOM ------------------------------ */
  const canvas = $('office');
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  const overlay = $('overlay');
  const stage = $('stage');
  const bg = document.createElement('canvas');
  bg.width = W; bg.height = H;
  ART.drawBackground(bg.getContext('2d'));

  /* ------------------------------ 유틸 ------------------------------ */
  function roomName(id) {
    if (id === 'corridor') return '복도';
    return ART.roomById(id).name;
  }
  function timeAgo(ts) {
    const d = Math.max(0, Date.now() - ts);
    const m = Math.floor(d / 60000);
    if (m < 1) return '방금';
    if (m < 60) return m + '분 전';
    const h = Math.floor(m / 60);
    if (h < 24) return h + '시간 전';
    const day = Math.floor(h / 24);
    if (day === 1) return '어제';
    if (day < 7) return day + '일 전';
    const dt = new Date(ts);
    return (dt.getMonth() + 1) + '/' + dt.getDate();
  }
  function uid() {
    let id = store.get(K.uid, null);
    if (!id) {
      id = 'u_' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3);
      store.set(K.uid, id);
    }
    return id;
  }
  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  // 받침에 맞춰 조사를 골라 준다 (로/으로, 이/가, 은/는)
  function josa(word, type) {
    const s = String(word || '');
    const code = s.charCodeAt(s.length - 1);
    if (code < 0xac00 || code > 0xd7a3) return word + (type === 'ro' ? '로' : type === 'i' ? '가' : '는');
    const jong = (code - 0xac00) % 28;
    if (type === 'ro') return word + (jong === 0 || jong === 8 ? '로' : '으로');
    if (type === 'i') return word + (jong === 0 ? '가' : '이');
    return word + (jong === 0 ? '는' : '은');
  }

  let toastTimer = null;
  function toast(message) {
    const t = $('toast');
    t.textContent = message;
    t.hidden = false;
    requestAnimationFrame(function () { t.classList.add('is-visible'); });
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      t.classList.remove('is-visible');
      setTimeout(function () { t.hidden = true; }, 220);
    }, 2600);
  }

  /* ------------------------------ 액터(캐릭터) ------------------------------ */
  function randomSpot(roomId) {
    if (roomId === 'corridor') {
      return { x: 26 + Math.random() * 330, y: 180 + Math.random() * 26 };
    }
    const r = ART.roomById(roomId);
    return { x: r.x + 16 + Math.random() * (r.w - 32), y: 124 + Math.random() * 14 };
  }

  function createActor(m, snap) {
    const spot = randomSpot(m.room);
    return {
      id: m.id,
      x: spot.x,
      y: spot.y,
      room: m.room,
      destRoom: null,
      path: [],
      dir: 1,
      phase: Math.random(),
      walking: false,
      bubble: null,
      bubbleKey: '',
      blinkAt: 2 + Math.random() * 4,
      blinking: false,
      nextThink: 6 + Math.random() * 10,
      tagEl: null,
      bubbleEl: null
    };
  }

  function buildPath(actor, destRoom) {
    const pts = [];
    const cur = actor.room;
    if (cur !== destRoom) {
      if (cur !== 'corridor') {
        const cr = ART.roomById(cur);
        pts.push({ x: cr.doorX, y: 138 });
        pts.push({ x: cr.doorX, y: 160 });
      } else {
        pts.push({ x: actor.x, y: 172 });
      }
      if (destRoom !== 'corridor') {
        const dr = ART.roomById(destRoom);
        const y = cur === 'corridor' ? 166 : 160;
        pts.push({ x: dr.doorX, y: y });
        pts.push({ x: dr.doorX, y: 156 });
        pts.push({ x: dr.doorX, y: 140 });
        const spot = randomSpot(destRoom);
        pts.push({ x: dr.doorX, y: spot.y });
        pts.push(spot);
      } else {
        pts.push(randomSpot('corridor'));
      }
    } else {
      pts.push(randomSpot(destRoom));
    }
    return pts;
  }

  function walkTo(actor, roomId) {
    actor.path = buildPath(actor, roomId);
    actor.destRoom = roomId;
  }

  function setBubble(actor, text, ms) {
    actor.bubble = { text: text, until: Date.now() + (ms || 4200) };
  }

  function updateActors(dt, now) {
    state.actors.forEach(function (a) {
      if (a.path.length) {
        const t = a.path[0];
        const dx = t.x - a.x, dy = t.y - a.y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 0.0001;
        const speed = 34;
        if (dist < 0.8) {
          a.x = t.x; a.y = t.y;
          a.path.shift();
          if (!a.path.length) {
            a.walking = false;
            if (a.destRoom) { a.room = a.destRoom; a.destRoom = null; }
          }
        } else {
          const step = Math.min(dist, speed * dt);
          a.x += (dx / dist) * step;
          a.y += (dy / dist) * step;
          a.walking = true;
          a.phase += dt * 3;
          if (Math.abs(dx) > 0.05) a.dir = dx > 0 ? 1 : -1;
        }
      } else {
        a.walking = false;
      }

      if (now > a.blinkAt) {
        a.blinking = true;
        if (now > a.blinkAt + 0.14) { a.blinking = false; a.blinkAt = now + 2.5 + Math.random() * 4.5; }
      }
      if (a.bubble && Date.now() > a.bubble.until) a.bubble = null;
    });
  }

  /* ------------------------------ 오버레이 ------------------------------ */
  function scaled() { return stage.clientWidth / W || 1; }

  function buildRoomLabels() {
    ROOMS.forEach(function (r) {
      const b = el('button', 'room-label');
      b.type = 'button';
      b.dataset.room = r.id;
      b.style.left = ((r.x + r.w / 2) / W * 100) + '%';
      b.style.top = (11 / H * 100) + '%';
      b.setAttribute('aria-label', r.name + '로 이동');
      const em = el('span', 'room-emoji', r.emoji);
      em.setAttribute('aria-hidden', 'true');
      b.appendChild(em);
      b.appendChild(el('span', null, r.name));
      b.addEventListener('click', function () { moveMe(r.id); });
      overlay.appendChild(b);
    });
  }

  function ensureActorDom(a) {
    if (!a.tagEl) {
      const tag = el('span', 'name-tag');
      const dot = el('span', 'dot');
      dot.style.background = '#fff';
      tag.appendChild(dot);
      tag.appendChild(el('span', 'name-tag-text', ''));
      a.tagEl = tag;
      a.tagEl.setAttribute('aria-hidden', 'true');
      a.tagDot = dot;
      a.tagText = tag.lastChild;
      overlay.appendChild(tag);
    }
    if (!a.bubbleEl) {
      a.bubbleEl = el('div', 'bubble');
      a.bubbleEl.hidden = true;
      a.bubbleEl.setAttribute('aria-hidden', 'true');
      overlay.appendChild(a.bubbleEl);
    }
  }

  function removeActorDom(a) {
    if (a.tagEl && a.tagEl.parentNode) a.tagEl.parentNode.removeChild(a.tagEl);
    if (a.bubbleEl && a.bubbleEl.parentNode) a.bubbleEl.parentNode.removeChild(a.bubbleEl);
  }

  function updateOverlay() {
    const me = state.meId;
    state.actors.forEach(function (a) {
      ensureActorDom(a);
      const m = state.members.get(a.id);
      if (!m) return;

      a.tagEl.style.left = (a.x / W * 100) + '%';
      a.tagEl.style.top = ((a.y + 2) / H * 100) + '%';
      a.tagEl.classList.toggle('is-me', a.id === me);
      if (a.tagText.textContent !== m.name) a.tagText.textContent = m.name;
      a.tagDot.style.background = STATUS_DOT[m.status] || '#fff';

      if (a.bubble) {
        const key = a.bubble.text;
        if (a.bubbleEl.hidden || a.bubbleKey !== key) {
          a.bubbleEl.textContent = a.bubble.text;
          a.bubbleEl.hidden = false;
          a.bubbleEl.style.top = ((a.y - 23) / H * 100) + '%';
          a.bubbleKey = key;
        }
        a.bubbleEl.style.left = clamp(a.x, 34, W - 34) / W * 100 + '%';
        a.bubbleEl.classList.toggle('is-far-left', a.x < 46);
        a.bubbleEl.classList.toggle('is-far-right', a.x > W - 46);
      } else if (!a.bubbleEl.hidden) {
        a.bubbleEl.hidden = true;
        a.bubbleKey = '';
      }
    });
  }

  /* ------------------------------ 그리기 ------------------------------ */
  function draw(now) {
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(bg, 0, 0);

    // 방 호버 강조
    if (state.hoverRoom) {
      if (state.hoverRoom === 'corridor') {
        ctx.fillStyle = 'rgba(255,244,214,0.06)';
        ctx.fillRect(10, 150, 364, 66);
        ctx.fillStyle = 'rgba(255,244,214,0.18)';
        ctx.fillRect(10, 150, 364, 1);
      } else {
        const r = ART.roomById(state.hoverRoom);
        ctx.fillStyle = 'rgba(255,244,214,0.07)';
        ctx.fillRect(r.x, 10, r.w, 134);
        ctx.fillStyle = 'rgba(255,244,214,0.20)';
        ctx.fillRect(r.x, 10, r.w, 1);
      }
    }

    const list = [];
    state.actors.forEach(function (a) {
      const m = state.members.get(a.id);
      if (m) list.push({ a: a, m: m });
    });
    list.sort(function (p, q) { return p.a.y - q.a.y; });

    list.forEach(function (item) {
      ART.drawPickle(ctx, {
        x: item.a.x,
        y: item.a.y,
        color: item.m.color,
        glyph: item.m.glyph,
        dir: item.a.dir,
        phase: item.a.phase,
        walking: item.a.walking,
        blink: item.a.blinking,
        sleeping: item.m.status === '휴식 중',
        status: item.m.status
      });
    });
  }

  let lastFrame = 0;
  function frame(ts) {
    const t = ts / 1000;
    const dt = lastFrame ? Math.min(0.06, t - lastFrame) : 0.016;
    lastFrame = t;

    updateActors(dt, t);
    simulate(t);
    draw(t);
    updateOverlay();
    requestAnimationFrame(frame);
  }

  /* ------------------------------ 멤버/액터 동기화 ------------------------------ */
  function syncActors() {
    state.members.forEach(function (m) {
      let a = state.actors.get(m.id);
      if (!a) {
        a = createActor(m);
        state.actors.set(m.id, a);
      }
      if (a.room !== m.room && a.destRoom !== m.room) walkTo(a, m.room);
    });
    state.actors.forEach(function (a, id) {
      if (!state.members.has(id)) {
        removeActorDom(a);
        state.actors.delete(id);
      }
    });
  }

  /* ------------------------------ 피드/채팅 ------------------------------ */
  function pushFeed(text, icon) {
    const item = { id: 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), text: text, icon: icon || '•', ts: Date.now() };
    state.feed.push(item);
    if (state.feed.length > 60) state.feed = state.feed.slice(-60);
    if (state.mode === 'local') store.set(K.feed, state.feed);
    if (state.mode === 'live' && fb) {
      fb.push(fb.ref(fb.db, 'office/feed'), item).catch(function () {});
    }
    renderFeed();
  }

  function pushChat(member, text) {
    const item = {
      id: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name: member.name, glyph: member.glyph, color: member.color,
      userId: member.id, text: text, ts: Date.now()
    };
    if (state.mode === 'live' && fb) {
      fb.push(fb.ref(fb.db, 'office/chat'), item).catch(function () { toast('메시지를 보내지 못했어요'); });
      return;
    }
    state.chat.push(item);
    if (state.chat.length > 150) state.chat = state.chat.slice(-150);
    store.set(K.chat, state.chat);
    renderChat(true);
  }

  function pushBoard(member, text) {
    const item = {
      id: 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name: member.name, glyph: member.glyph, color: member.color, userId: member.id, text: text, ts: Date.now()
    };
    if (state.mode === 'live' && fb) {
      fb.push(fb.ref(fb.db, 'office/board'), item).catch(function () { toast('메모를 남기지 못했어요'); });
      return;
    }
    state.board.unshift(item);
    if (state.board.length > 60) state.board = state.board.slice(0, 60);
    store.set(K.board, state.board);
    renderBoard(true);
  }

  /* ------------------------------ 내 액션 ------------------------------ */
  function moveMe(roomId) {
    if (!state.joined || !state.meId) { openJoin(); return; }
    const m = state.members.get(state.meId);
    if (!m) return;
    if (m.room === roomId && state.actors.get(m.id) && !state.actors.get(m.id).path.length) {
      setBubble(state.actors.get(m.id), '여기 있어요!');
      return;
    }
    const wasRoomDefault = m.status === ROOM_STATUS[m.room];
    m.room = roomId;
    if (wasRoomDefault && ROOM_STATUS[roomId]) m.status = ROOM_STATUS[roomId];
    m.ts = Date.now();
    const a = state.actors.get(m.id);
    if (a) walkTo(a, roomId);
    if (state.mode === 'live') pushMember(m);
    store.set(K.profile, { name: m.name, glyph: m.glyph, color: m.color, room: roomId });
    const hint = $('stageHint');
    if (hint) hint.classList.add('is-hidden');
    pushFeed(m.name + '님이 ' + josa(roomName(roomId), 'ro') + ' 이동했어요', '🚶');
    updateMeBar();
    updateRoomLabels();
  }

  function setMyStatus(status) {
    if (!state.joined || !state.meId) { openJoin(); return; }
    const m = state.members.get(state.meId);
    if (!m) return;
    m.status = status;
    m.ts = Date.now();
    const a = state.actors.get(m.id);
    if (a) setBubble(a, STATUS_ICON[status] + ' ' + status + '이에요');
    if (state.mode === 'live') pushMember(m);
    pushFeed(m.name + '님의 상태가 ‘' + status + '’으로 바뀌었어요', '💬');
    updateMeBar();
  }

  function setMyMessage(text) {
    const m = state.members.get(state.meId);
    if (!m) return;
    m.message = text;
    m.ts = Date.now();
    const a = state.actors.get(m.id);
    if (a) setBubble(a, text, 5000);
    if (state.mode === 'live') pushMember(m);
    updateMeBar();
    renderMembers();
  }

  /* ------------------------------ UI 갱신 ------------------------------ */
  function updateMeBar() {
    const m = state.meId ? state.members.get(state.meId) : null;
    const badge = $('meBadge'), nameEl = $('meName'), roomEl = $('meRoom');
    if (!m) {
      badge.textContent = '?';
      badge.style.background = '#e8e2d0';
      nameEl.textContent = '입장 전';
      roomEl.textContent = '오른쪽 위 ‘내 픽클’을 눌러 주세요';
      return;
    }
    badge.textContent = m.glyph;
    badge.style.background = m.color;
    nameEl.textContent = m.name;
    const bits = [roomName(m.room)];
    if (m.message) bits.push(m.message);
    roomEl.textContent = bits.join(' · ');
    document.querySelectorAll('.status-btn').forEach(function (b) {
      b.classList.toggle('is-active', b.dataset.status === m.status);
    });
    updateRoomLabels();
  }

  function updateRoomLabels() {
    const m = state.meId ? state.members.get(state.meId) : null;
    document.querySelectorAll('.room-label').forEach(function (b) {
      b.classList.toggle('is-current', !!m && m.room === b.dataset.room);
    });
  }

  function renderChat(scroll) {
    const list = $('chatList');
    const nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
    list.textContent = '';
    state.chat.slice(-80).forEach(function (msg) {
      const li = el('li', 'msg');
      if (msg.userId === state.meId) li.classList.add('is-mine');
      if (msg.system) li.classList.add('is-system');

      if (!msg.system) {
        const av = el('span', 'msg-avatar', msg.glyph || 'ㅍ');
        av.style.background = msg.color || '#7ec45a';
        av.setAttribute('aria-hidden', 'true');
        li.appendChild(av);
      }

      const body = el('div', 'msg-body');
      const head = el('div', 'msg-head');
      head.appendChild(el('span', 'msg-name', msg.name));
      const time = el('span', 'msg-time', timeAgo(msg.ts));
      head.appendChild(time);
      body.appendChild(head);
      body.appendChild(el('div', 'msg-text', msg.text));
      li.appendChild(body);
      list.appendChild(li);
    });
    if (scroll || nearBottom) list.scrollTop = list.scrollHeight;
    if (!state.chat.length) {
      const empty = el('li', 'msg is-system');
      empty.appendChild(el('div', 'msg-text', '아직 대화가 없어요. 첫 인사를 남겨 보세요 👋'));
      list.appendChild(empty);
    }
  }

  function renderBoard(scroll) {
    const list = $('boardList');
    list.textContent = '';
    state.board.forEach(function (memo) {
      const li = el('li', 'memo');
      const head = el('div', 'memo-head');
      const av = el('span', 'msg-avatar', memo.glyph || 'ㅍ');
      av.style.background = memo.color || '#7ec45a';
      av.style.width = '22px';
      av.style.height = '22px';
      av.style.fontSize = '11px';
      head.appendChild(av);
      head.appendChild(el('span', 'memo-name', memo.name));
      head.appendChild(el('span', 'memo-time', timeAgo(memo.ts)));
      li.appendChild(head);
      li.appendChild(el('p', 'memo-text', memo.text));
      list.appendChild(li);
    });
    if (!state.board.length) {
      list.appendChild(el('li', 'panel-note', '아직 메모가 없어요. 첫 메모를 남겨 보세요!'));
    }
    if (scroll) list.scrollTop = 0;
  }

  function renderFeed() {
    const list = $('feedList');
    list.textContent = '';
    state.feed.slice().reverse().forEach(function (f) {
      const li = el('li', 'feed-item');
      li.appendChild(el('span', 'feed-icon', f.icon || '•'));
      li.appendChild(el('span', 'feed-text', f.text));
      li.appendChild(el('time', null, timeAgo(f.ts)));
      list.appendChild(li);
    });
    if (!state.feed.length) list.appendChild(el('li', 'panel-note', '아직 활동이 없어요.'));
  }

  function renderMembers() {
    const list = $('memberList');
    list.textContent = '';
    const members = Array.from(state.members.values())
      .sort(function (a, b) {
        const mine = (b.id === state.meId) - (a.id === state.meId);
        if (mine) return mine;
        return (a.name || '').localeCompare(b.name || '', 'ko');
      });
    members.forEach(function (m) {
      const li = el('li');
      const btn = el('button', 'member');
      btn.type = 'button';
      const badge = el('span', 'member-badge', m.glyph);
      badge.style.background = m.color;
      badge.setAttribute('aria-hidden', 'true');
      btn.appendChild(badge);

      const main = el('span', 'member-main');
      const name = el('span', 'member-name');
      name.appendChild(el('span', null, m.name));
      if (m.id === state.meId) name.appendChild(el('span', 'tag', '나'));
      if (m.host) name.appendChild(el('span', 'tag', '호스트'));
      main.appendChild(name);
      main.appendChild(el('span', 'member-sub', roomName(m.room) + (m.message ? ' · ' + m.message : '')));
      btn.appendChild(main);
      btn.appendChild(el('span', 'status-pill st-' + m.status.split(' ')[0], m.status));

      btn.addEventListener('click', function () { approachMember(m.id); });
      li.appendChild(btn);
      list.appendChild(li);
    });
  }

  function approachMember(id) {
    const m = state.members.get(id);
    if (!m) return;
    if (id === state.meId) { openJoin(); return; }
    const a = state.actors.get(id);
    if (a) setBubble(a, (m.message || STATUS_ICON[m.status] + ' ' + m.status), 4000);
    const mine = state.meId ? state.members.get(state.meId) : null;
    if (mine && mine.room !== m.room) {
      moveMe(m.room);
      const me = state.actors.get(state.meId);
      if (me) setBubble(me, '안녕하세요, ' + m.name + '님!', 3000);
    }
    if (id !== state.meId) toast(m.name + ' · ' + roomName(m.room) + ' · ' + m.status);
  }

  function switchTab(name) {
    state.tab = name;
    document.querySelectorAll('.tab').forEach(function (b) {
      const on = b.dataset.tab === name;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    ['chat', 'board', 'feed', 'members'].forEach(function (n) {
      $('panel-' + n).classList.toggle('is-active', n === name);
      $('panel-' + n).hidden = n !== name;
    });
    if (name === 'chat') renderChat(true);
    if (name === 'board') renderBoard();
    if (name === 'feed') renderFeed();
    if (name === 'members') renderMembers();
  }

  /* ------------------------------ 입장/프로필 ------------------------------ */
  const draft = { name: '', glyph: 'ㅍ', color: '#7ec45a', room: 'work' };

  function buildJoinerUI() {
    const glyphGrid = $('glyphGrid');
    glyphGrid.textContent = '';
    ART.GLYPHS.forEach(function (g) {
      const b = el('button', 'glyph-btn', g);
      b.type = 'button';
      b.dataset.glyph = g;
      b.setAttribute('aria-label', '자음 ' + g);
      b.addEventListener('click', function () { draft.glyph = g; syncJoinerUI(); });
      glyphGrid.appendChild(b);
    });

    const swatchGrid = $('swatchGrid');
    swatchGrid.textContent = '';
    ART.COLORS.forEach(function (c) {
      const b = el('button', 'swatch');
      b.type = 'button';
      b.style.background = c;
      b.dataset.color = c;
      b.setAttribute('aria-label', '색 ' + c);
      b.addEventListener('click', function () { draft.color = c; syncJoinerUI(); });
      swatchGrid.appendChild(b);
    });

    const roomPicker = $('roomPicker');
    roomPicker.textContent = '';
    ROOMS.forEach(function (r) {
      const b = el('button', 'room-btn', r.emoji + ' ' + r.name);
      b.type = 'button';
      b.dataset.room = r.id;
      b.addEventListener('click', function () { draft.room = r.id; syncJoinerUI(); });
      roomPicker.appendChild(b);
    });

    $('nameInput').addEventListener('input', function (e) {
      draft.name = e.target.value;
      syncJoinerUI();
    });
  }

  function syncJoinerUI() {
    document.querySelectorAll('.glyph-btn').forEach(function (b) {
      b.classList.toggle('is-active', b.dataset.glyph === draft.glyph);
    });
    document.querySelectorAll('.swatch').forEach(function (b) {
      b.classList.toggle('is-active', b.dataset.color === draft.color);
    });
    document.querySelectorAll('.room-btn').forEach(function (b) {
      b.classList.toggle('is-active', b.dataset.room === draft.room);
    });
    $('previewName').textContent = draft.name.trim() || '이름 없음';
    drawPreview();
  }

  function drawPreview() {
    const c = $('previewCanvas');
    const p = c.getContext('2d');
    p.imageSmoothingEnabled = false;
    p.clearRect(0, 0, c.width, c.height);
    p.save();
    p.scale(2, 2);
    ART.drawPickle(p, {
      x: 16, y: 30, color: draft.color, glyph: draft.glyph,
      dir: 1, phase: 0, walking: false, blink: false, sleeping: false, status: ''
    });
    p.restore();
  }

  let editing = false;
  function pickRandom(arr, exclude) {
    const pool = arr.filter(function (v) { return v !== exclude; });
    return pool[Math.floor(Math.random() * pool.length)];
  }

  function openJoin() {
    const me = state.meId ? state.members.get(state.meId) : null;
    editing = !!me;
    const saved = store.get(K.profile, {});
    const fresh = !me && !saved.name;
    draft.name = me ? me.name : (saved.name || '');
    // 처음 입장할 때는 호스트(ㅍ·초록)와 겹치지 않게 자음·색을 골라 준다
    draft.glyph = me ? me.glyph : (saved.glyph || (fresh ? pickRandom(ART.GLYPHS, 'ㅍ') : 'ㅍ'));
    draft.color = me ? me.color : (saved.color || (fresh ? pickRandom(ART.COLORS, '#7ec45a') : '#7ec45a'));
    draft.room = me ? me.room : (saved.room || 'work');
    if (draft.room === 'corridor') draft.room = 'lounge';

    $('joinTitle').textContent = editing ? '내 픽클 바꾸기' : '합동 비서실에 입장';
    $('joinSub').textContent = editing
      ? '이름·자음·색을 바꾸면 오피스에 바로 반영돼요.'
      : '이름과 자음, 색을 골라 주세요. 언제든 바꿀 수 있어요.';
    $('joinSave').textContent = editing ? '저장' : '입장하기';
    $('joinSkip').textContent = editing ? '취소' : '그냥 둘러보기';
    $('nameInput').value = draft.name;
    syncJoinerUI();
    $('joinModal').hidden = false;
    setTimeout(function () { $('nameInput').focus(); }, 60);
  }

  function closeJoin() { $('joinModal').hidden = true; }

  function saveJoin(skip) {
    let name = draft.name.trim();
    if (!skip && !name) {
      $('nameInput').focus();
      toast('이름을 먼저 정해 주세요');
      return;
    }
    if (skip) {
      if (state.joined) { closeJoin(); return; }
      name = '손님';
      if (!draft.glyph) draft.glyph = 'ㅎ';
    }
    if (name.length > 10) name = name.slice(0, 10);

    const isNew = !state.joined;
    if (!state.meId) state.meId = uid();
    const prev = state.members.get(state.meId);
    const member = {
      id: state.meId,
      name: name,
      glyph: draft.glyph,
      color: draft.color,
      room: draft.room,
      status: prev ? prev.status : (ROOM_STATUS[draft.room] || '대기 중'),
      message: prev ? (prev.message || '') : '',
      ts: Date.now()
    };
    state.members.set(member.id, member);

    if (state.mode === 'live' && fb) {
      pushMember(member);
      fb.onDisconnect(fb.ref(fb.db, 'office/members/' + member.id)).remove();
    }

    state.joined = true;
    closeJoin();
    syncActors();
    updateMeBar();
    renderMembers();
    updateRoomLabels();

    if (isNew) {
      pushFeed(member.name + '님이 입장했어요', '🚪');
      const a = state.actors.get(member.id);
      if (a) setBubble(a, '안녕하세요! ' + member.name + '이에요', 4200);
      if (state.mode === 'local') {
        setTimeout(function () {
          const host = state.members.get('host');
          if (host) pushChat(host, '어서 오세요, ' + member.name + '님! 방을 눌러 옮겨 다닐 수 있어요 🌿');
        }, 1200);
      }
    } else {
      pushFeed(member.name + '님이 프로필을 바꿨어요', '✨');
    }
    store.set(K.profile, { name: member.name, glyph: member.glyph, color: member.color, room: member.room });
    toast(editing ? '프로필을 저장했어요' : member.name + '님, 환영해요!');
  }

  /* ------------------------------ 시뮬레이션 (로컬 모드) ------------------------------ */
  const BOT_LINES = [
    '회의실 3시 예약해 뒀어요. 늦으시면 말씀 주세요!',
    '작업실 모니터 하나 새로 들어왔어요 ✨',
    '휴게실에 커피 새로 내렸어요 ☕',
    '오늘 할 일 목록 정리해서 게시판에 올려 뒀어요.',
    '잠깐 쉬고 올게요~',
    '회의 자료 공유 폴더에 올렸습니다.',
    '점심 뭐 먹을지 투표할까요?',
    '새로 오신 분 계세요? 환영해요 🎉',
    '작업실 콘센트 자리 비어 있어요.',
    '휴게실 소파가 제일 좋아요. 한번 앉아 보세요.',
    '오늘 오후에 정리 회의 한 번 하면 좋겠어요.',
    '화이트보드에 아이디어 붙여 놨어요. 봐 주세요!'
  ];
  const BOT_BOARD = [
    '회의실 예약은 채팅에 시간 남겨 주세요!',
    '작업실 2번 책상에 멀티탭 추가했어요.',
    '휴게실 커피 원두 다 떨어져서 주문했어요.',
    '이번 주 금요일 오후는 조용히 집중하는 시간으로 비워 둘게요.'
  ];
  const HOST_LINES = [
    '오늘도 좋은 하루예요!',
    '필요한 게 있으면 게시판에 남겨 주세요.',
    '잠깐 쉬어 가도 괜찮아요 ☕',
    '회의실은 지금 비어 있어요.'
  ];

  function moveBotTo(bot, room) {
    const m = state.members.get(bot.id);
    if (!m) return;
    m.room = room;
    m.status = ROOM_STATUS[room] || m.status;
    m.ts = Date.now();
    const a = state.actors.get(bot.id);
    if (a) walkTo(a, room);
    pushFeed(m.name + '님이 ' + josa(roomName(room), 'ro') + ' 이동했어요', '🚶');
    renderMembers();
  }

  function botAct(bot) {
    const m = state.members.get(bot.id);
    if (!m) return;
    const roll = Math.random();
    if (roll < 0.45) {
      const rooms = ['meeting', 'work', 'lounge', 'corridor'];
      const next = rooms[Math.floor(Math.random() * rooms.length)];
      if (next !== m.room) {
        moveBotTo(bot, next);
        const a = state.actors.get(bot.id);
        if (a) setBubble(a, next === 'corridor' ? '잠깐 지나갈게요~' : roomName(next) + ' 갔다 올게요');
        return;
      }
    }
    if (roll < 0.78) {
      pushChat(m, BOT_LINES[Math.floor(Math.random() * BOT_LINES.length)]);
      const a = state.actors.get(bot.id);
      if (a) setBubble(a, '채팅 확인해 주세요!');
      return;
    }
    if (roll < 0.9) {
      pushBoard(m, BOT_BOARD[Math.floor(Math.random() * BOT_BOARD.length)]);
      const a = state.actors.get(bot.id);
      if (a) setBubble(a, '게시판에 남겨 뒀어요 📌');
      return;
    }
    const a = state.actors.get(bot.id);
    if (a) setBubble(a, STATUS_ICON[m.status] + ' ' + m.status);
  }

  function simulate(t) {
    if (state.mode !== 'local') return;
    BOTS.forEach(function (bot) {
      const a = state.actors.get(bot.id);
      if (!a) return;
      if (t > a.nextThink) {
        a.nextThink = t + 9 + Math.random() * 14;
        botAct(bot);
      }
    });
    const hostActor = state.actors.get('host');
    if (hostActor && t > hostActor.nextThink) {
      hostActor.nextThink = t + 20 + Math.random() * 22;
      const r = Math.random();
      if (r < 0.55) setBubble(hostActor, HOST_LINES[Math.floor(Math.random() * HOST_LINES.length)]);
      else if (r < 0.75) {
        const rooms = ['meeting', 'work', 'lounge'];
        const next = rooms[Math.floor(Math.random() * rooms.length)];
        moveBotTo({ id: 'host' }, next);
      }
    }
  }

  /* ------------------------------ Firebase ------------------------------ */
  let fb = null;
  let lastSelfHeal = 0;
  let liveSwitched = false;

  const FIREBASE_SDK = 'https://www.gstatic.com/firebasejs/10.12.5/';

  function firebaseReady() {
    const c = window.FIREBASE_CONFIG || {};
    const marker = /YOUR_|your-project|YOUR_PROJECT/i;
    return !!(c.apiKey && c.databaseURL && !marker.test(String(c.apiKey)) && !marker.test(String(c.databaseURL)));
  }

  function waitForConnection(ms) {
    return new Promise(function (resolve) {
      if (state.connected === true) return resolve(true);
      if (!fb) return resolve(false);
      let done = false;
      const timer = setTimeout(function () { if (!done) { done = true; resolve(false); } }, ms);
      fb.onValue(fb.ref(fb.db, '.info/connected'), function (snap) {
        if (snap.val() === true && !done) { done = true; clearTimeout(timer); resolve(true); }
      });
    });
  }

  // 로컬 화면으로 먼저 뜨고, 실제 연결이 맺어지는 순간 공유 모드로 바꾼다
  async function connectLive() {
    state.connecting = true;
    setModeBadge();
    try {
      const [appMod, dbMod] = await Promise.all([
        import(FIREBASE_SDK + 'firebase-app.js'),
        import(FIREBASE_SDK + 'firebase-database.js')
      ]);
      const app = appMod.initializeApp(window.FIREBASE_CONFIG);
      const db = dbMod.getDatabase(app);
      fb = {
        db: db,
        ref: dbMod.ref,
        onValue: dbMod.onValue,
        push: dbMod.push,
        set: dbMod.set,
        remove: dbMod.remove,
        onDisconnect: dbMod.onDisconnect,
        query: dbMod.query,
        limitToLast: dbMod.limitToLast
      };

      // 연결 상태를 계속 지켜본다 (처음 연결될 때, 끊겼다 붙을 때)
      dbMod.onValue(dbMod.ref(db, '.info/connected'), function (snap) {
        const on = snap.val() === true;
        state.connected = on;
        if (on && state.mode !== 'live') enterLiveMode();
        else setModeBadge();
      });

      const online = await waitForConnection(9000);
      state.connecting = false;
      if (online) enterLiveMode();
      else {
        state.mode = 'local';
        setModeBadge();
        toast('실시간 연결이 늦어지고 있어요. 연결되면 자동으로 공유 모드로 바뀝니다.');
      }
      return online;
    } catch (err) {
      console.warn('[합동 비서실] 실시간 연결 실패:', err);
      state.connecting = false;
      state.mode = 'local';
      setModeBadge();
      toast('실시간 연결에 실패해 로컬 모드로 시작할게요');
      return false;
    }
  }

  /** 로컬 데모 상태를 정리하고 공유 모드로 전환한다. */
  function enterLiveMode() {
    if (liveSwitched || !fb) return;
    liveSwitched = true;
    state.mode = 'live';
    state.connecting = false;

    // 아직 공유되지 않은 내 기록 (전환 직전 몇 초 사이에 남긴 것)
    const myChat = state.chat.filter(function (m) { return m.userId === state.meId; });
    const myBoard = state.board.filter(function (m) { return m.userId === state.meId; });

    // 시뮬레이션 픽클과 로컬 기록 정리
    BOTS.forEach(function (b) {
      state.members.delete(b.id);
      const a = state.actors.get(b.id);
      if (a) { removeActorDom(a); state.actors.delete(b.id); }
    });
    state.chat = [];
    state.board = [];
    state.feed = [];
    renderChat(true);
    renderBoard();
    renderFeed();
    renderMembers();

    listenLive();

    if (state.joined && state.meId) {
      const me = state.members.get(state.meId);
      if (me) {
        pushMember(me);
        fb.onDisconnect(fb.ref(fb.db, 'office/members/' + me.id)).remove();
      }
      myChat.forEach(function (m) {
        fb.push(fb.ref(fb.db, 'office/chat'), {
          name: m.name, glyph: m.glyph, color: m.color, userId: m.userId, text: m.text, ts: m.ts
        }).catch(function () {});
      });
      myBoard.forEach(function (m) {
        fb.push(fb.ref(fb.db, 'office/board'), {
          name: m.name, glyph: m.glyph, color: m.color, userId: m.userId, text: m.text, ts: m.ts
        }).catch(function () {});
      });
    }

    setModeBadge();
    renderMembers();
  }

  function pushMember(member) {
    if (!fb) return;
    const payload = {
      name: member.name, glyph: member.glyph, color: member.color,
      room: member.room, status: member.status, message: member.message || '', ts: Date.now()
    };
    fb.set(fb.ref(fb.db, 'office/members/' + member.id), payload).catch(function () {
      toast('상태를 저장하지 못했어요');
    });
  }

  function listenLive() {
    const membersRef = fb.ref(fb.db, 'office/members');
    fb.onValue(membersRef, function (snap) {
      const val = snap.val() || {};
      const seen = {};
      Object.keys(val).forEach(function (id) {
        const raw = val[id] || {};
        seen[id] = true;
        const prev = state.members.get(id);
        state.members.set(id, {
          id: id,
          name: raw.name || '픽클',
          glyph: raw.glyph || 'ㅍ',
          color: raw.color || '#7ec45a',
          room: raw.room || 'lounge',
          status: STATUSES.indexOf(raw.status) >= 0 ? raw.status : '대기 중',
          message: raw.message || '',
          ts: raw.ts || Date.now(),
          prevRoom: prev ? prev.room : null
        });
      });
      state.members.forEach(function (m, id) {
        if (id !== 'host' && !seen[id] && id !== state.meId) state.members.delete(id);
      });
      // 내 프로필이 서버에서 사라졌다면 다시 올린다 (5초에 한 번만)
      if (state.joined && state.meId && !seen[state.meId] && Date.now() - lastSelfHeal > 5000) {
        lastSelfHeal = Date.now();
        pushMember(state.members.get(state.meId));
      }
      syncActors();
      renderMembers();
    });

    fb.onValue(fb.query(fb.ref(fb.db, 'office/chat'), fb.limitToLast(90)), function (snap) {
      const val = snap.val() || {};
      state.chat = Object.keys(val).map(function (k) { const o = val[k] || {}; o.id = k; return o; })
        .sort(function (a, b) { return (a.ts || 0) - (b.ts || 0); });
      renderChat(true);
    });

    fb.onValue(fb.query(fb.ref(fb.db, 'office/board'), fb.limitToLast(50)), function (snap) {
      const val = snap.val() || {};
      state.board = Object.keys(val).map(function (k) { const o = val[k] || {}; o.id = k; return o; })
        .sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });
      renderBoard();
    });

    fb.onValue(fb.query(fb.ref(fb.db, 'office/feed'), fb.limitToLast(50)), function (snap) {
      const val = snap.val() || {};
      state.feed = Object.keys(val).map(function (k) { const o = val[k] || {}; o.id = k; return o; })
        .sort(function (a, b) { return (a.ts || 0) - (b.ts || 0); });
      renderFeed();
    });
  }

  function setModeBadge() {
    const badge = $('modeBadge');
    const text = $('modeText');
    const live = state.mode === 'live';
    badge.classList.toggle('is-live', live);
    if (state.connecting && !live) {
      text.textContent = '연결 확인 중…';
      badge.title = 'Firebase 실시간 데이터베이스에 연결하는 중이에요';
    } else if (live && state.connected === false) {
      text.textContent = '재연결 중…';
      badge.title = '네트워크가 끊겨 다시 연결하는 중이에요';
    } else {
      text.textContent = live ? '실시간 연결됨' : '로컬 체험 모드 (실시간 DB 연결 전)';
      badge.title = live ? 'Firebase Realtime Database에 연결되어 있어요' : 'firebase-config.js에 설정을 넣으면 실시간 공유로 바뀝니다';
    }
    const localIntro = $('fbIntroLocal');
    const liveIntro = $('fbIntroLive');
    if (localIntro) localIntro.hidden = live;
    if (liveIntro) liveIntro.hidden = !live;
    const hint = $('fbHint');
    if (hint) {
      hint.textContent = live
        ? '지금 대화·게시판·상태는 Firebase(office/…)에 저장돼요. 이 프로젝트는 테스트 모드(2026-12-28까지)라 누구나 읽고 쓸 수 있으니, 그 뒤에는 규칙을 직접 정해 주세요.'
        : '설정을 채우고 페이지를 새로고침하면 배지가 ‘실시간 연결됨’으로 바뀌고, 접속한 사람들이 같은 오피스에서 만나요.';
    }
  }

  /* ------------------------------ 초기 데이터 ------------------------------ */
  function seedLocal() {
    const now = Date.now();
    state.members.set(HOST.id, Object.assign({}, HOST));
    BOTS.forEach(function (b) {
      state.members.set(b.id, Object.assign({}, b, { ts: now }));
    });

    state.chat = store.get(K.chat, null);
    if (!state.chat) {
      state.chat = [
        { id: 'seed1', name: '피니', glyph: 'ㅍ', color: '#7ec45a', userId: 'host', text: '어서 와요! 여기가 우리 합동 비서실이에요 🌿', ts: now - 1000 * 60 * 26 },
        { id: 'seed2', name: '루미', glyph: 'ㄹ', color: '#b39ddb', userId: 'bot-rumi', text: '회의실 3시 예약해 뒀어요. 늦으시면 말씀 주세요!', ts: now - 1000 * 60 * 18 },
        { id: 'seed3', name: '소금', glyph: 'ㅅ', color: '#8fbfe8', userId: 'bot-sogeum', text: '작업실 모니터 하나 새로 들어왔어요 ✨', ts: now - 1000 * 60 * 9 },
        { id: 'seed4', name: '보리', glyph: 'ㅂ', color: '#f5c76a', userId: 'bot-bori', text: '휴게실에 커피 내렸어요 ☕', ts: now - 1000 * 60 * 3 }
      ];
      store.set(K.chat, state.chat);
    }

    state.board = store.get(K.board, null);
    if (!state.board) {
      state.board = [
        { id: 'b1', name: '피니', glyph: 'ㅍ', color: '#7ec45a', text: '합동 비서실 오픈! 편하게 들러서 인사 남겨 주세요 :)', ts: now - 1000 * 60 * 40 },
        { id: 'b2', name: '루미', glyph: 'ㄹ', color: '#b39ddb', text: '회의실 예약은 채팅에 시간 남겨 주세요!', ts: now - 1000 * 60 * 25 },
        { id: 'b3', name: '소금', glyph: 'ㅅ', color: '#8fbfe8', text: '작업실 2번 책상에 멀티탭 추가했어요.', ts: now - 1000 * 60 * 12 }
      ];
      store.set(K.board, state.board);
    }

    state.feed = store.get(K.feed, null);
    if (!state.feed) {
      state.feed = [
        { id: 'f1', text: '피니님이 작업실에 있어요', icon: '💻', ts: now - 1000 * 60 * 40 },
        { id: 'f2', text: '루미님이 회의실로 이동했어요', icon: '🚶', ts: now - 1000 * 60 * 20 },
        { id: 'f3', text: '보리님이 휴게실에서 쉬는 중이에요', icon: '☕', ts: now - 1000 * 60 * 6 }
      ];
      store.set(K.feed, state.feed);
    }
  }

  /* ------------------------------ 이벤트 연결 ------------------------------ */
  function bindEvents() {
    document.querySelectorAll('.tab').forEach(function (b) {
      b.addEventListener('click', function () { switchTab(b.dataset.tab); });
    });

    document.querySelectorAll('.status-btn').forEach(function (b) {
      b.addEventListener('click', function () { setMyStatus(b.dataset.status); });
    });

    $('sayForm').addEventListener('submit', function (e) {
      e.preventDefault();
      const input = $('sayInput');
      const text = input.value.trim();
      if (!text) return;
      if (!state.joined) { openJoin(); return; }
      setMyMessage(text);
      input.value = '';
    });

    $('chatForm').addEventListener('submit', function (e) {
      e.preventDefault();
      const input = $('chatInput');
      const text = input.value.trim();
      if (!text) return;
      if (!state.joined) { openJoin(); return; }
      const me = state.members.get(state.meId);
      if (!me) return;
      pushChat(me, text);
      input.value = '';
      const a = state.actors.get(me.id);
      if (a) setBubble(a, text.length > 22 ? text.slice(0, 22) + '…' : text);
    });

    $('boardForm').addEventListener('submit', function (e) {
      e.preventDefault();
      const input = $('boardInput');
      const text = input.value.trim();
      if (!text) return;
      if (!state.joined) { openJoin(); return; }
      const me = state.members.get(state.meId);
      if (!me) return;
      pushBoard(me, text);
      input.value = '';
      toast('게시판에 남겼어요');
    });

    $('btnProfile').addEventListener('click', openJoin);
    $('joinSave').addEventListener('click', function () { saveJoin(false); });
    $('joinSkip').addEventListener('click', function () { saveJoin(true); });
    $('btnFirebase').addEventListener('click', function () { $('fbModal').hidden = false; });
    $('modeBadge').addEventListener('click', function () { $('fbModal').hidden = false; });
    $('fbClose').addEventListener('click', function () { $('fbModal').hidden = true; });

    document.querySelectorAll('.modal').forEach(function (modal) {
      modal.addEventListener('click', function (e) {
        if (e.target !== modal) return;
        if (modal.id === 'joinModal') saveJoin(true);
        else modal.hidden = true;
      });
    });

    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if (!$('joinModal').hidden) saveJoin(true);
      else if (!$('fbModal').hidden) $('fbModal').hidden = true;
    });

    /* 무대 클릭 */
    stage.addEventListener('pointerdown', function (e) {
      if (e.target.closest('.room-label')) return;
      const rect = canvas.getBoundingClientRect();
      const wx = (e.clientX - rect.left) / rect.width * W;
      const wy = (e.clientY - rect.top) / rect.height * H;
      if (wx < 0 || wy < 0 || wx > W || wy > H) return;

      let hit = null;
      state.actors.forEach(function (a) {
        if (Math.abs(wx - a.x) < 11 && wy > a.y - 24 && wy < a.y + 3) {
          if (!hit || a.id === state.meId) hit = a;
        }
      });
      if (hit) {
        const m = state.members.get(hit.id);
        if (!m) return;
        if (hit.id === state.meId) { openJoin(); return; }
        setBubble(hit, m.message || (STATUS_ICON[m.status] + ' ' + m.status), 3800);
        toast(m.name + ' · ' + roomName(m.room) + ' · ' + m.status);
        return;
      }

      if ($('stageHint')) $('stageHint').classList.add('is-hidden');

      if (wy >= 146 || wy < 10) { moveMe('corridor'); return; }
      for (let i = 0; i < ROOMS.length; i++) {
        const r = ROOMS[i];
        if (wx >= r.x && wx <= r.x + r.w) { moveMe(r.id); return; }
      }
      moveMe('corridor');
    });

    stage.addEventListener('pointermove', function (e) {
      const rect = canvas.getBoundingClientRect();
      const wx = (e.clientX - rect.left) / rect.width * W;
      const wy = (e.clientY - rect.top) / rect.height * H;
      let room = null;
      if (wy >= 10 && wy < 146) {
        for (let i = 0; i < ROOMS.length; i++) {
          const r = ROOMS[i];
          if (wx >= r.x && wx <= r.x + r.w) { room = r.id; break; }
        }
      } else if (wy >= 146 && wy <= 216) {
        room = 'corridor';
      }
      state.hoverRoom = room;
      canvas.style.cursor = room ? 'pointer' : 'default';
    });

    stage.addEventListener('pointerleave', function () { state.hoverRoom = null; });

    window.addEventListener('resize', function () { updateUnits(); });
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () { updateUnits(); });
    }
    if (window.ResizeObserver) {
      const ro = new ResizeObserver(function () { syncPanelHeight(); });
      ro.observe(document.querySelector('.office-card'));
    }
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) renderChat();
    });
    setInterval(function () {
      if (state.tab === 'chat') renderChat();
      if (state.tab === 'feed') renderFeed();
      if (state.tab === 'board') renderBoard();
    }, 60000);
  }

  function updateUnits() {
    const u = stage.clientWidth / W || 1;
    overlay.style.setProperty('--u', u + 'px');
    syncPanelHeight();
  }

  function syncPanelHeight() {
    const panelEl = document.querySelector('.panel');
    const cardEl = document.querySelector('.office-card');
    if (!panelEl || !cardEl) return;
    if (window.innerWidth > 1020) {
      const h = Math.round(cardEl.getBoundingClientRect().height);
      if (h > 0) panelEl.style.height = Math.max(420, h) + 'px';
    } else {
      panelEl.style.height = '';
    }
  }

  /* ------------------------------ 시작 ------------------------------ */
  function boot() {
    buildRoomLabels();
    buildJoinerUI();
    bindEvents();
    updateUnits();

    // 화면은 바로 띄우고(로컬 시뮬레이션), 실시간 연결은 뒤에서 확인해 전환한다
    seedLocal();
    setModeBadge();
    syncActors();
    renderChat(true);
    renderBoard();
    renderFeed();
    renderMembers();

    state.meId = uid();
    const saved = store.get(K.profile, null);
    if (saved && saved.name) {
      draft.name = saved.name;
      draft.glyph = saved.glyph || 'ㅍ';
      draft.color = saved.color || '#7ec45a';
      draft.room = saved.room || 'work';
      saveJoinSilent();
    } else {
      setTimeout(openJoin, 450);
    }

    requestAnimationFrame(frame);

    if (firebaseReady()) connectLive();
  }

  function saveJoinSilent() {
    const member = {
      id: state.meId, name: draft.name, glyph: draft.glyph, color: draft.color,
      room: draft.room, status: ROOM_STATUS[draft.room] || '대기 중', message: '', ts: Date.now()
    };
    state.members.set(member.id, member);
    state.joined = true;
    if (state.mode === 'live' && fb) {
      pushMember(member);
      fb.onDisconnect(fb.ref(fb.db, 'office/members/' + member.id)).remove();
    }
    updateMeBar();
    renderMembers();
    updateRoomLabels();
  }

  boot();
})();
