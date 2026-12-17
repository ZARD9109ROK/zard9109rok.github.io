/* =====================================================================
   합동 비서실 · 3D 오피스 — 앱 로직
   - 무대: office-bg 이미지 + 방 핫스팟 + 캐릭터 마커
   - 로컬 체험 모드 (localStorage + 시뮬레이션 픽클)
   - Firebase Realtime Database 연결 시 실시간 공유 모드
   ===================================================================== */
(function () {
  'use strict';

  /* ------------------------------ 방/좌표 ------------------------------
     좌표는 office-bg 이미지 기준 퍼센트(%) — 이미지와 무대가 같은 정사각형이라
     화면 크기와 상관없이 그대로 맞는다. */
  const ROOMS = [
    {
      id: 'meeting', name: '회의실', emoji: '🗣️',
      spot: { x: 22.5, y: 41.5 },
      anchors: [{ x: 24, y: 37.5 }, { x: 31, y: 33.5 }, { x: 35.5, y: 38.5 }, { x: 28, y: 42.5 }]
    },
    {
      id: 'ceo', name: '대표실', emoji: '🐉',
      spot: { x: 79, y: 41 },
      anchors: [{ x: 60.5, y: 35 }, { x: 78, y: 36 }, { x: 68, y: 39 }]
    },
    {
      id: 'work', name: '작업실', emoji: '💻',
      spot: { x: 51.5, y: 50 },
      anchors: [{ x: 36, y: 41.5 }, { x: 62, y: 39 }, { x: 55.5, y: 52.5 }, { x: 36.5, y: 58 }]
    },
    {
      id: 'lounge', name: '휴게실', emoji: '☕',
      spot: { x: 76, y: 80 },
      anchors: [{ x: 66, y: 72 }, { x: 74, y: 70 }, { x: 70, y: 79 }]
    },
    {
      id: 'entrance', name: '입구', emoji: '🚪',
      spot: { x: 21, y: 80.5 },
      anchors: [{ x: 14.5, y: 78.5 }, { x: 26.5, y: 82.5 }]
    }
  ];

  const STATUSES = ['대기 중', '회의 중', '작업 중', '휴식 중'];
  const ROOM_STATUS = { work: '작업 중', meeting: '회의 중', ceo: '작업 중', lounge: '휴식 중', entrance: '대기 중' };
  const STATUS_DOT = { '대기 중': '#7fb0d8', '회의 중': '#f0b95a', '작업 중': '#7ec45a', '휴식 중': '#c3a2e8' };
  const STATUS_ICON = { '대기 중': '✨', '회의 중': '🗣️', '작업 중': '💻', '휴식 중': '☕' };

  const GLYPHS = ['ㄱ', 'ㄴ', 'ㄷ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅅ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
  const COLORS = [
    '#7ec45a', '#8fbfe8', '#f0b95a', '#b39ddb', '#e58f9f',
    '#7fc9b3', '#f5c76a', '#ef9a6b', '#9db3e8', '#d98fb5', '#a9c46c', '#8fb0c9'
  ];

  const $ = function (id) { return document.getElementById(id); };

  function roomById(id) {
    for (let i = 0; i < ROOMS.length; i++) if (ROOMS[i].id === id) return ROOMS[i];
    return ROOMS[0];
  }
  function roomName(id) { return roomById(id).name; }
  function anchorsFor(id) { return roomById(id).anchors; }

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
    profile: 'pickleOffice.profile.v2',
    uid: 'pickleOffice.uid.v2',
    chat: 'pickleOffice.chat.v2',
    board: 'pickleOffice.board.v2',
    feed: 'pickleOffice.feed.v2'
  };

  /* ------------------------------ 상태 ------------------------------ */
  const state = {
    mode: 'local',            // 'local' | 'live'
    connected: null,
    connecting: false,
    meId: null,
    joined: false,
    members: new Map(),       // id -> {id,name,glyph,color,room,status,message,host,ts}
    actors: new Map(),        // id -> 무대 위 마커 상태
    chat: [],
    board: [],
    feed: [],
    tab: 'chat'
  };

  /* ── 비서실 조직: 대표(동양용 청룡) → 총괄 실장 파니 → 제미나이·그록 파트 · 영업 퍼니 · 통합 대시보드 포니 ──
     파니의 id 는 'host' 로 둔다. 10분 주기 채팅 스케줄러가 이 id 로 답글을 올리기 때문이다. */
  const HOST = {
    id: 'host', name: '파니', glyph: 'ㅍ', color: '#7ec45a',
    room: 'work', status: '작업 중', message: '비서실 총괄', host: true, role: '실장', ts: Date.now()
  };
  /* 기본 프로필은 대표실의 대표님 */
  const CEO_PROFILE = { name: '종원 대표', glyph: 'ㄷ', color: '#e9b96a', room: 'ceo' };
  /* 실장 아래 제미나이·그록 파트 — 화면에 늘 있는 자리다 (퍼니·포니는 PARTNERS 로 따로 선다) */
  const PARTS = [
    { id: 'part-gemini', assist: 'gemini', name: '제미나이', glyph: 'ㅈ', color: '#8fbfe8', room: 'work', status: '작업 중', message: '문서·코드 파트', role: '파트 1' },
    { id: 'part-grok', assist: 'grok', name: '그록', glyph: 'ㄱ', color: '#f0b95a', room: 'work', status: '작업 중', message: '정리·요약 파트', role: '파트 2' }
  ];
  /* 로컬 시뮬레이션에서도 같은 두 파트가 움직인다 */
  const BOTS = PARTS;
  /* 파트 3 · 영업 퍼니(@peoni1), 파트 4 · 통합 대시보드 포니(@poni98) — 다른 계정의 피클.
     API 키로 부르지 않고, 지시는 오피스 채팅으로 보내 그 계정에서 피클이 직접 확인한다.
     그래서 시뮬레이션(BOTS)에는 넣지 않는다 — 이름으로 말을 지어내지 않는다. */
  const PARTNERS = [
    { id: 'part-peoni', assist: 'peoni', name: '퍼니', glyph: '푸', color: '#b487e8',
      room: 'work', status: '작업 중', message: '영업·대외 파트', role: '파트 3' },
    { id: 'part-poni', assist: 'poni', name: '포니', glyph: '포', color: '#e58fb8',
      room: 'work', status: '작업 중', message: '통합 대시보드 파트', role: '파트 4' }
  ];
  const STAFF_IDS = ['host', 'part-gemini', 'part-grok'].concat(PARTNERS.map(function (p) { return p.id; }));
  function isStaff(id) { return STAFF_IDS.indexOf(id) >= 0; }

  /* ------------------------------ DOM ------------------------------ */
  const spotLayer = $('spots');
  const actorLayer = $('actors');
  const stage = $('stage');
  const scene = $('scene');

  /* ------------------------------ 유틸 ------------------------------ */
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
  /* 메시지 본문 — 빈 줄로 나뉜 문단과 번호/글머리 목록을 칸으로 나눠
     문단 사이·목록 항목 사이에 읽기 좋은 여백을 준다. 글자는 그대로 쓴다. */
  function fillText(box, text) {
    const raw = String(text == null ? '' : text);
    raw.split(/\n{2,}/).forEach(function (par) {
      if (!par.trim()) return;
      const lines = par.split('\n');
      const listy = lines.length > 1 && lines.every(function (l) {
        return /^\s*(\d+[.)]|[-•*·])\s/.test(l);
      });
      const p = el('div', listy ? 'tx-p tx-list' : 'tx-p');
      if (listy) {
        lines.forEach(function (l) { p.appendChild(el('div', 'tx-li', l)); });
      } else {
        p.textContent = par;
      }
      box.appendChild(p);
    });
    return box;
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

  // 말풍선 유지 시간(ms). 주소에 ?bubble=8000 처럼 붙이면 바꿀 수 있다 (확인용)
  const BUBBLE_MS = (function () {
    const m = /[?&]bubble=(\d{3,6})/.exec(location.search);
    return m ? Number(m[1]) : 4200;
  })();

  let toastTimer = null;
  function toast(message) {
    const t = $('toast');
    t.textContent = message;
    t.hidden = false;
    requestAnimationFrame(function () { t.classList.add('is-visible'); });
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      t.classList.remove('is-visible');
      setTimeout(function () { t.hidden = true; }, 240);
    }, 2600);
  }

  /* ------------------------------ 채팅 이미지 첨부 ------------------------------
     · 고른 사진은 브라우저 canvas 로 줄여(긴 변 1024px, JPEG 0.75) 용량을 낮춘다.
     · data URL 로 메시지의 images 배열에 담아 Firebase office/chat 에 함께 저장한다.
     · 별도 스토리지가 없으므로 한 메시지 3장까지, 큰 사진은 품질을 한 단계 더 낮춘다. */
  const IMG = {
    maxCount: 3,
    maxSide: 1024,
    quality: 0.75,
    softBytes: 220 * 1024,
    hardBytes: 380 * 1024,
    types: /^image\/(jpeg|jpg|png|webp|gif|bmp|heic|heif)$/i,
    exts: /\.(jpe?g|png|webp|gif|bmp|heic|heif)$/i
  };

  /* ------------------------------ 채팅 동영상 첨부 ------------------------------
     · 동영상 본문(base64)은 메시지에 넣지 않고 office/chatMedia/{mid} 에 따로 둔다.
       RTDB 는 문자열 하나가 10MB 를 넘을 수 없고, 채팅 목록을 읽을 때마다 영상 본문까지
       함께 내려받으면 폰에서 느리고 무료 한도(내려받기 10GB/월)도 빨리 준다.
     · 메시지에는 포스터(썸네일)·길이·크기 같은 작은 정보만 남기고, 재생을 누를 때
       그때 본문을 받아 <video> 에 물린다. 사진(images)은 지금처럼 메시지에 담는다.
     · 파일 하나 6MB 까지 — base64 로 바꾸면 약 8MB 라 RTDB 문자열 한도(10MB) 안에 든다. */
  const VID = {
    maxBytes: 6 * 1000 * 1000,
    maxDur: 90,
    posterSide: 360,
    posterQuality: 0.68,
    types: /^video\/(mp4|webm|quicktime|m4v|x-m4v|3gpp|3gpp2|mpeg|ogg)$/i,
    exts: /\.(mp4|m4v|mov|webm|3gp|3g2|ogv)$/i
  };
  /* 한 메시지에 붙이는 첨부 합계 — 동영상은 1개까지 */
  const MAX_ATTACH = 3;
  /* 이번 화면에서 이미 받은 영상 본문 (mid → data URL) */
  const mediaMemo = new Map();
  const K_MEDIA = 'pickleOffice.media.v1';

  function dataUrlBytes(url) {
    const i = String(url || '').indexOf(',');
    if (i < 0) return 0;
    return Math.round((url.length - i - 1) * 0.75);
  }

  function loadPhoto(file) {
    return new Promise(function (resolve, reject) {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = function () { resolve({ img: img, url: url }); };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error('이미지를 열지 못했어요'));
      };
      img.src = url;
    });
  }

  /* 사진 한 장 → JPEG data URL (긴 변 maxSide, 용량이 크면 품질·크기를 더 낮춘다) */
  function compressPhoto(file) {
    return loadPhoto(file).then(function (loaded) {
      const img = loaded.img;
      const w0 = img.naturalWidth || img.width || IMG.maxSide;
      const h0 = img.naturalHeight || img.height || IMG.maxSide;
      let side = IMG.maxSide;
      let quality = IMG.quality;
      let url = '';
      for (let step = 0; step < 4; step += 1) {
        const scale = Math.min(1, side / Math.max(w0, h0));
        const w = Math.max(1, Math.round(w0 * scale));
        const h = Math.max(1, Math.round(h0 * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) break;
        ctx.fillStyle = '#fffdf8';   // 투명 PNG 는 종이색 위에 올린다
        ctx.fillRect(0, 0, w, h);
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, w, h);
        url = canvas.toDataURL('image/jpeg', quality);
        const bytes = dataUrlBytes(url);
        if (bytes <= IMG.softBytes) break;
        if (bytes > IMG.hardBytes) side = Math.round(side * 0.78);
        quality = Math.max(0.5, quality - 0.1);
      }
      URL.revokeObjectURL(loaded.url);
      return url;
    });
  }

  /* ------------------------------ 동영상 준비 ------------------------------ */
  function formatDur(sec) {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return m + ':' + (r < 10 ? '0' : '') + r;
  }
  function formatBytes(n) {
    const b = Number(n) || 0;
    if (b >= 1000000) return (Math.round(b / 100000) / 10) + 'MB';
    if (b >= 1000) return Math.round(b / 1000) + 'KB';
    return b ? b + 'B' : '';
  }
  function mediaId() {
    return 'v' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  /* 고른 동영상 파일을 열어 크기·길이를 읽고, 포스터를 뜰 장면까지 준비한다
     (0:00 이 검은 화면인 영상이 많아 조금 들어간 장면을 쓴다)
     · 브라우저가 그 코덱을 풀지 못해도(예: Chromium 의 HEVC/H.265) 첨부 자체는 막지 않는다.
       그때는 el=null, poster='' 로 돌려주고 말풍선은 기본 동영상 카드로 그려진다.
     · 첫 장면을 못 뜨면 3.4초 안에 그대로 넘어간다 (15초씩 매달려 있지 않는다).
     · reject 하지 않는 함수다 — 여기서 실패해도 사용자는 파일을 붙일 수 있어야 한다. */
  function loadVideoFile(file) {
    return new Promise(function (resolve) {
      const url = URL.createObjectURL(file);
      const v = document.createElement('video');
      const snap = { el: null, node: v, w: 0, h: 0, dur: 0, url: url, decoded: false };
      let settled = false;
      let hasFrame = false;
      let seekTimer = 0;
      let deadline = 0;
      const clearTimers = function () {
        if (seekTimer) { clearTimeout(seekTimer); seekTimer = 0; }
        if (deadline) { clearTimeout(deadline); deadline = 0; }
      };
      const readMeta = function () {
        const w = v.videoWidth || 0;
        const h = v.videoHeight || 0;
        if (w && h) { snap.w = w; snap.h = h; }
        if (isFinite(v.duration) && v.duration > 0) snap.dur = v.duration;
      };
      /* el 이 있으면 그 장면을 포스터로 뜰 수 있다, 없으면 읽은 정보만 들고 통과한다 */
      const finish = function (el) {
        if (settled) return;
        settled = true;
        clearTimers();
        v.onloadedmetadata = null;
        v.onloadeddata = null;
        v.onseeked = null;
        v.onerror = null;
        readMeta();
        snap.el = el || null;
        snap.decoded = !!el;
        resolve(snap);
      };
      const seekForPoster = function () {
        if (settled) return;
        if (v.readyState < 2) return;      // 아직 그릴 프레임이 없다
        /* videoWidth 가 0 이면 그림은 못 풀고 소리만 읽힌 것이다 (HEVC 등)
           — 그때는 빈 포스터를 만들지 않고 기본 카드로 넘긴다 */
        if (!v.videoWidth || !v.videoHeight) { finish(null); return; }
        hasFrame = true;
        readMeta();
        const dur = snap.dur;
        if (!dur) { finish(v); return; }
        v.onseeked = function () { finish(v); };
        seekTimer = setTimeout(function () { finish(v); }, 900);
        try { v.currentTime = Math.min(0.4, dur / 3); } catch (e) { finish(v); }
      };
      v.preload = 'auto';
      v.muted = true;
      v.playsInline = true;
      v.setAttribute('playsinline', '');
      v.onloadedmetadata = readMeta;
      v.onloadeddata = seekForPoster;
      /* 코덱을 못 풀면 여기로 온다 — 해상도·길이를 읽었으면 그대로 들고, 첨부는 통과시킨다 */
      v.onerror = function () { finish(null); };
      deadline = setTimeout(function () { finish(hasFrame ? v : null); }, 3400);
      v.src = url;
    });
  }

  /* 포스터를 뜬 뒤 <video>·blob URL 을 놓아 준다 */
  function releaseVideoSnap(snap) {
    if (!snap) return;
    try {
      if (snap.node) { snap.node.removeAttribute('src'); snap.node.load(); }
    } catch (e) { /* 무시 */ }
    if (snap.url) { try { URL.revokeObjectURL(snap.url); } catch (e) { /* 무시 */ } }
  }

  function grabPoster(v, w, h) {
    /* 해상도를 모르거나 그림이 없으면 포스터를 만들지 않는다 (기본 카드로 그린다) */
    if (!v || !(Number(w) > 0) || !(Number(h) > 0)) return '';
    const long = Math.max(w || 0, h || 0) || 1;
    const scale = Math.min(1, VID.posterSide / long);
    const dw = Math.max(1, Math.round((w || 16) * scale));
    const dh = Math.max(1, Math.round((h || 9) * scale));
    const canvas = document.createElement('canvas');
    canvas.width = dw;
    canvas.height = dh;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';
    try {
      ctx.drawImage(v, 0, 0, dw, dh);
      return canvas.toDataURL('image/jpeg', VID.posterQuality);
    } catch (e) { return ''; }
  }

  function fileDataUrl(file) {
    return new Promise(function (resolve, reject) {
      const reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result || '')); };
      reader.onerror = function () { reject(new Error('파일을 읽지 못했어요')); };
      reader.readAsDataURL(file);
    });
  }

  /* 영상 본문 보관 — 이번 화면 메모리에 두고, 로컬 체험 모드에서는 한도가 되면 저장한다 */
  function mediaRemember(mid, data) {
    if (!mid || typeof data !== 'string' || !data) return;
    mediaMemo.set(mid, data);
    if (state.mode === 'live') return;
    try {
      const all = store.get(K_MEDIA, {}) || {};
      all[mid] = data;
      const keys = Object.keys(all);
      while (keys.length > 3) delete all[keys.shift()];
      localStorage.setItem(K_MEDIA, JSON.stringify(all));
    } catch (e) { /* 저장 공간 부족 — 이번 화면에서만 재생된다 */ }
  }

  function mediaCached(mid) {
    if (!mid) return '';
    if (mediaMemo.has(mid)) return mediaMemo.get(mid);
    if (state.mode === 'live') return '';
    const all = store.get(K_MEDIA, {}) || {};
    const hit = typeof all[mid] === 'string' ? all[mid] : '';
    if (hit) mediaMemo.set(mid, hit);
    return hit;
  }

  /* 재생을 누른 순간 본문을 가져온다 (실시간 모드: Firebase office/chatMedia/{mid}) */
  function fetchVideoData(mid) {
    const cached = mediaCached(mid);
    if (cached) return Promise.resolve(cached);
    if (state.mode === 'live' && fb && fb.get) {
      return fb.get(fb.ref(fb.db, 'office/chatMedia/' + mid)).then(function (snap) {
        const val = snap && typeof snap.val === 'function' ? snap.val() : null;
        const data = val && typeof val.data === 'string' ? val.data : '';
        if (data) mediaMemo.set(mid, data);
        return data;
      });
    }
    return Promise.resolve('');
  }

  /* 메시지에 남길 작은 정보만 (본문 data 는 뺀다) */
  function videoMeta(v) {
    const out = {
      mid: v.mid || '',
      mime: v.mime || 'video/mp4',
      w: Number(v.w) || 0,
      h: Number(v.h) || 0,
      dur: Number(v.dur) || 0,
      bytes: Number(v.bytes) || 0
    };
    if (v.poster) out.poster = v.poster;
    /* 포스터가 없을 때 기본 카드에 파일명을 보여 준다 (짧게) */
    const nm = String(v.name || '').trim();
    if (nm) out.name = nm.slice(0, 80);
    return out;
  }

  function videoList(videos) {
    return (videos || []).map(function (v) {
      if (!v) return null;
      if (typeof v === 'string') return { mid: '', src: v };
      return v;
    }).filter(Boolean);
  }

  /* 본문을 office/chatMedia/{mid} 에 올린다 (사진은 지금처럼 메시지에 담는다) */
  function sendVideos(list) {
    const metas = [];
    return (list || []).reduce(function (chain, v) {
      return chain.then(function () {
        if (!v || !v.mid) return;
        metas.push(videoMeta(v));
        if (v.data) mediaRemember(v.mid, v.data);
        if (state.mode !== 'live' || !fb || !v.data) return;
        return fb.set(fb.ref(fb.db, 'office/chatMedia/' + v.mid), {
          data: v.data, mime: v.mime || 'video/mp4', name: v.name || '', ts: Date.now()
        }).catch(function () {
          throw new Error('동영상을 올리지 못했어요. 연결과 용량을 확인해 주세요.');
        });
      });
    }, Promise.resolve()).then(function () { return metas; });
  }

  /* 말풍선 안 이미지 격자 — 누르면 크게 보기 */
  function imageGrid(images, extraClass) {
    const wrap = el('div', 'msg-images' + (extraClass ? ' ' + extraClass : ''));
    (images || []).forEach(function (src, i) {
      if (typeof src !== 'string' || src.indexOf('data:image/') !== 0) return;
      const b = el('button', 'msg-image');
      b.type = 'button';
      b.setAttribute('aria-label', '첨부 이미지 ' + (i + 1) + ' 크게 보기');
      const im = document.createElement('img');
      im.src = src;
      im.alt = '첨부 이미지 ' + (i + 1);
      im.loading = 'lazy'; im.decoding = 'async';
      b.appendChild(im);
      b.addEventListener('click', function () { openImageViewer(src); });
      wrap.appendChild(b);
    });
    return wrap.childElementCount ? wrap : null;
  }

  /* 말풍선 안 동영상 — 늘 포스터(썸네일)나 기본 카드로 두고,
     재생을 누를 때 그때 본문을 받아 <video> 에 물린다 (처음부터 내려받지 않는다)
     · 포스터가 없으면(코덱을 못 풀었거나 썸네일 추출 실패) 어두운 기본 카드로 그린다
     · 이 브라우저가 재생하지 못하면 휴대폰에 저장할 수 있는 링크를 함께 준다 */
  function videoBlock(meta, maxW, maxH) {
    if (!meta) return null;
    if (!meta.mid && !meta.src) return null;
    const w = Math.max(1, Number(meta.w) || 16);
    const h = Math.max(1, Number(meta.h) || 9);
    const scale = Math.min((maxW || 260) / w, (maxH || 300) / h);
    const name = String(meta.name || '').trim();
    const sizeLine = [meta.dur ? formatDur(meta.dur) : '', meta.bytes ? formatBytes(meta.bytes) : '']
      .filter(Boolean).join(' · ');
    const wrap = el('div', 'msg-video');
    wrap.style.width = Math.max(96, Math.round(w * scale)) + 'px';
    wrap.style.height = Math.max(72, Math.round(h * scale)) + 'px';

    const v = document.createElement('video');
    v.controls = true;
    v.playsInline = true;
    v.setAttribute('playsinline', '');
    v.setAttribute('webkit-playsinline', '');
    v.preload = 'metadata';
    v.className = 'msg-video-el';
    v.setAttribute('aria-label', '첨부 동영상' + (meta.dur ? ' · ' + formatDur(meta.dur) : '') + ' 재생');

    const plain = !meta.poster;
    if (plain) wrap.classList.add('is-plain');

    let cardBtn = null;
    let cardIcon = null;
    if (plain) {
      /* 썸네일을 못 뽑은 동영상 — ▶ + 파일명 + 길이·용량 카드 (누르면 재생) */
      cardBtn = el('button', 'msg-video-card');
      cardBtn.type = 'button';
      cardBtn.setAttribute('aria-label', '동영상 불러와 재생');
      cardIcon = el('span', 'msg-video-card-icon', '▶');
      cardIcon.setAttribute('aria-hidden', 'true');
      cardBtn.appendChild(cardIcon);
      const txt = el('span', 'msg-video-card-text');
      txt.appendChild(el('b', 'msg-video-card-name', name || '첨부 동영상'));
      txt.appendChild(el('span', 'msg-video-card-meta', sizeLine || '동영상'));
      cardBtn.appendChild(txt);
      cardBtn.addEventListener('click', function () { start(); });
    } else {
      /* 썸네일은 <img> 로 그린다 — 본문을 물리기 전에도 항상 보이게 */
      const thumb = el('img', 'msg-video-poster');
      thumb.src = meta.poster;
      thumb.alt = '첨부 동영상 썸네일';
      thumb.setAttribute('aria-hidden', 'true');
      wrap.appendChild(thumb);
    }
    wrap.appendChild(v);
    if (cardBtn) wrap.appendChild(cardBtn);

    let playBtn = null;
    let playIcon = null;
    if (!plain) {
      playBtn = el('button', 'msg-video-play');
      playBtn.type = 'button';
      playBtn.setAttribute('aria-label', '동영상 불러와 재생');
      playIcon = el('span', 'msg-video-play-icon', '▶');
      playIcon.setAttribute('aria-hidden', 'true');
      playBtn.appendChild(playIcon);
      if (meta.dur) playBtn.appendChild(el('span', 'msg-video-dur', formatDur(meta.dur)));
      playBtn.addEventListener('click', function () { start(); });
      wrap.appendChild(playBtn);
    }

    let dataNow = '';
    let busy = false;

    /* 본문을 그때 받아 <video> 에 물린다 */
    function start() {
      if (busy) return;
      busy = true;
      wrap.classList.add('is-loading');
      if (playBtn) { playBtn.disabled = true; playBtn.classList.add('is-loading'); playIcon.textContent = '…'; }
      if (cardBtn) { cardBtn.classList.add('is-loading'); if (cardIcon) cardIcon.textContent = '…'; }
      const pick = meta.mid ? fetchVideoData(meta.mid) : Promise.resolve(meta.src || '');
      pick.then(function (data) {
        if (!data) throw new Error('empty');
        dataNow = data;
        v.src = data;
        wrap.classList.add('is-ready');
        wrap.classList.remove('is-loading');
        if (playBtn) playBtn.remove();
        if (cardBtn) cardBtn.remove();
        const p = v.play();
        if (p && p.catch) p.catch(function () { /* 사용자가 재생을 다시 누르면 된다 */ });
      }).catch(function () {
        busy = false;
        wrap.classList.remove('is-loading');
        if (playBtn) { playBtn.disabled = false; playBtn.classList.remove('is-loading'); playIcon.textContent = '▶'; }
        if (cardBtn) { cardBtn.classList.remove('is-loading'); if (cardIcon) cardIcon.textContent = '▶'; }
        toast('동영상을 불러오지 못했어요. 연결을 확인한 뒤 다시 눌러 주세요.');
      });
    }

    function saveName() {
      if (/\.[a-z0-9]{2,5}$/i.test(name)) return name;
      const mt = String(meta.mime || '').toLowerCase();
      const ext = mt.indexOf('quicktime') > -1 ? '.mov'
        : mt.indexOf('webm') > -1 ? '.webm'
        : mt.indexOf('3gpp') > -1 ? '.3gp' : '.mp4';
      return (name || 'video') + ext;
    }

    /* 이 브라우저가 재생하지 못하는 형식 — 안내 + 내려받기 링크 */
    function showFail() {
      if (wrap.querySelector('.msg-video-fail')) return;
      try { v.pause(); } catch (e) { /* 무시 */ }
      wrap.classList.remove('is-ready', 'is-loading');
      const box = el('div', 'msg-video-fail');
      const ic = el('span', 'msg-video-fail-icon', '🎬');
      ic.setAttribute('aria-hidden', 'true');
      box.appendChild(ic);
      box.appendChild(el('span', 'msg-video-fail-text', '여기서는 재생할 수 없는 형식이에요'));
      if (dataNow) {
        const a = document.createElement('a');
        a.className = 'msg-video-save';
        a.href = dataNow;
        a.setAttribute('download', saveName());
        a.textContent = '⬇ 휴대폰에 저장';
        a.addEventListener('click', function (e) { e.stopPropagation(); });
        box.appendChild(a);
      }
      wrap.appendChild(box);
    }

    v.addEventListener('error', function () {
      if (!v.getAttribute('src')) return;
      showFail();
      toast('이 동영상은 이 브라우저에서 재생되지 않는 형식이에요. 저장 버튼으로 휴대폰에 내려받아 주세요.');
    });
    /* 코덱을 풀지 못하면 error 없이 소리만 나오는 경우가 있다 (Chromium 의 HEVC)
       — 곧바로 단정하지 않고, 재생이 시작된 뒤에도 그림(videoWidth)이 없으면 저장 링크를 준다 */
    let noPicTimer = 0;
    function checkPicture() {
      if (!v.getAttribute('src')) return;
      if (v.videoWidth > 0) {
        if (noPicTimer) { clearTimeout(noPicTimer); noPicTimer = 0; }
        return;
      }
      if (noPicTimer) return;
      noPicTimer = setTimeout(function () {
        noPicTimer = 0;
        if (!v.getAttribute('src')) return;
        if (!v.videoWidth && v.readyState >= 2) showFail();
      }, 900);
    }
    v.addEventListener('loadeddata', checkPicture);
    v.addEventListener('playing', checkPicture);
    v.addEventListener('timeupdate', checkPicture);

    return wrap;
  }

  function videoGrid(videos, extraClass, maxW, maxH) {
    const wrap = el('div', 'msg-videos' + (extraClass ? ' ' + extraClass : ''));
    videoList(videos).forEach(function (meta) {
      const b = videoBlock(meta, maxW, maxH);
      if (b) wrap.appendChild(b);
    });
    return wrap.childElementCount ? wrap : null;
  }

  /* 사진·동영상 크게 보기 */
  let viewerReturn = null;
  function openMediaViewer(kind, src) {
    const v = $('imgViewer');
    if (!v || !src) return;
    const im = $('imgViewerImg');
    const vd = $('imgViewerVideo');
    viewerReturn = document.activeElement;
    if (kind === 'video' && vd) {
      if (im) { im.hidden = true; im.removeAttribute('src'); }
      vd.hidden = false;
      vd.src = src;
      const p = vd.play();
      if (p && p.catch) p.catch(function () { /* 자동 재생이 막히면 사용자가 누른다 */ });
    } else if (im) {
      if (vd) { try { vd.pause(); } catch (e) { /* 무시 */ } vd.hidden = true; vd.removeAttribute('src'); }
      im.hidden = false;
      im.src = src;
    }
    v.hidden = false;
    const close = $('imgViewerClose');
    if (close && close.focus) close.focus();
  }
  function openImageViewer(src) { openMediaViewer('image', src); }
  function openVideoViewer(src) { openMediaViewer('video', src); }
  function closeImageViewer() {
    const v = $('imgViewer');
    if (!v || v.hidden) return;
    v.hidden = true;
    const im = $('imgViewerImg');
    const vd = $('imgViewerVideo');
    if (im) { im.hidden = false; im.removeAttribute('src'); }
    if (vd) {
      try { vd.pause(); } catch (e) { /* 무시 */ }
      vd.removeAttribute('src');
      vd.hidden = true;
    }
    if (viewerReturn && viewerReturn.focus) viewerReturn.focus();
    viewerReturn = null;
  }

  /* 입력창 위 첨부 미리보기 한 벌 (채팅·지시가 같이 쓴다)
     · 사진: canvas 로 줄여 data URL 로 붙인다 (기존 그대로)
     · 동영상: 첫 장면 포스터를 뜨고 용량·길이를 확인한 뒤 data URL 한 벌로 들고 있는다 */
  function attachBox(opts) {
    const fileInput = $(opts.fileInput);
    const addBtn = $(opts.addBtn);
    const strip = $(opts.strip);
    let items = [];          // {kind:'image', src} | {kind:'video', mid, data, mime, w, h, dur, bytes, poster, name}
    let busy = 0;
    let busyImages = 0;
    let busyVideos = 0;

    function countKind(kind) {
      let n = 0;
      items.forEach(function (i) { if (i.kind === kind) n += 1; });
      return n;
    }

    function render() {
      if (!strip) return;
      strip.textContent = '';
      strip.hidden = !items.length && busy === 0;
      items.forEach(function (item, i) {
        const isVideo = item.kind === 'video';
        const cell = el('div', 'attach-thumb' + (isVideo ? ' is-video' : ''));
        if (isVideo && !item.poster) {
          /* 썸네일을 못 뽑은 동영상 (HEVC 등) — 깨진 <img> 대신 기본 배지 */
          cell.classList.add('is-noposter');
          const glyph = el('span', 'attach-video-glyph', '🎬');
          glyph.setAttribute('aria-hidden', 'true');
          cell.appendChild(glyph);
        } else {
          const im = document.createElement('img');
          im.src = isVideo ? (item.poster || '') : item.src;
          im.alt = (isVideo ? '첨부한 동영상 ' : '첨부한 사진 ') + (i + 1);
          cell.appendChild(im);
        }
        if (isVideo) {
          const badge = el('span', 'attach-video-badge', '▶' + (item.dur ? ' ' + formatDur(item.dur) : ''));
          badge.setAttribute('aria-hidden', 'true');
          cell.appendChild(badge);
        }
        const del = el('button', 'attach-remove', '×');
        del.type = 'button';
        del.setAttribute('aria-label', '첨부 ' + (i + 1) + ' 삭제');
        del.addEventListener('click', function (e) {
          e.stopPropagation();
          items.splice(i, 1);
          render();
        });
        cell.appendChild(del);
        cell.addEventListener('click', function () {
          if (isVideo) openVideoViewer(item.data);
          else openImageViewer(item.src);
        });
        strip.appendChild(cell);
      });
      for (let n = 0; n < busy; n += 1) {
        const cell = el('div', 'attach-thumb is-loading', '준비 중…');
        cell.setAttribute('aria-hidden', 'true');
        strip.appendChild(cell);
      }
      if (addBtn) addBtn.classList.toggle('is-busy', busy > 0);
    }

    /* 동영상 파일 → 포스터(뜰 수 있을 때만) + data URL 한 벌
       · 브라우저가 코덱을 풀지 못해도 poster:'' 로 통과시킨다 — 첨부를 막지 않는다 */
    function prepareVideo(file) {
      let snap = null;
      return loadVideoFile(file).then(function (loaded) {
        snap = loaded;
        const dur = loaded.dur || 0;
        if (dur && dur > VID.maxDur) {
          throw new Error('동영상은 ' + VID.maxDur + '초까지 붙일 수 있어요. (고른 영상 ' + formatDur(dur) + ')');
        }
        let poster = '';
        if (loaded.el) {
          try { poster = grabPoster(loaded.el, loaded.w, loaded.h); } catch (e) { poster = ''; }
        }
        return fileDataUrl(file).then(function (data) {
          return {
            kind: 'video',
            mid: mediaId(),
            data: data,
            mime: (file.type || 'video/mp4').toLowerCase(),
            w: loaded.w,
            h: loaded.h,
            dur: dur,
            bytes: file.size || dataUrlBytes(data),
            poster: poster,
            name: file.name || ''
          };
        });
      }).then(function (item) {
        releaseVideoSnap(snap);
        return item;
      }, function (err) {
        releaseVideoSnap(snap);
        throw err;
      });
    }

    function addFiles(picked) {
      const list = Array.prototype.slice.call(picked || []);
      if (!list.length) return;

      let imgNow = countKind('image') + busyImages;
      let vidNow = countKind('video') + busyVideos;
      let total = items.length + busy;
      const plan = [];
      let skippedType = false;
      let skippedRoom = false;
      let tooBig = null;

      list.forEach(function (f) {
        if (!f) return;
        const isVid = (f.type && VID.types.test(f.type)) || VID.exts.test(f.name || '');
        const isImg = !isVid && ((f.type && IMG.types.test(f.type)) || IMG.exts.test(f.name || ''));
        if (!isVid && !isImg) { skippedType = true; return; }
        if (isVid) {
          if (vidNow >= 1 || total >= MAX_ATTACH) { skippedRoom = true; return; }
          if (f.size && f.size > VID.maxBytes) { tooBig = f; return; }
          vidNow += 1;
        } else {
          if (imgNow >= IMG.maxCount || total >= MAX_ATTACH) { skippedRoom = true; return; }
          imgNow += 1;
        }
        total += 1;
        plan.push({ file: f, kind: isVid ? 'video' : 'image' });
      });

      if (skippedType) toast('사진과 동영상만 붙일 수 있어요');
      if (tooBig) toast('동영상은 한 개 ' + formatBytes(VID.maxBytes) + '까지예요. 고른 영상은 ' + formatBytes(tooBig.size) + ' — 폰에서 길이를 줄이거나 화질을 낮춰 다시 골라 주세요.');
      if (skippedRoom) toast('한 메시지에 사진·동영상 합쳐 ' + MAX_ATTACH + '개까지예요. (동영상은 1개)');

      plan.forEach(function (p) {
        if (p.kind === 'image') {
          busy += 1;
          busyImages += 1;
          render();
          compressPhoto(p.file).then(function (src) {
            items.push({ kind: 'image', src: src, name: p.file.name || '' });
          }, function () {
            toast('사진을 읽지 못했어요: ' + (p.file.name || '이미지'));
          }).then(function () {
            busy -= 1;
            busyImages -= 1;
            render();
          });
          return;
        }
        busy += 1;
        busyVideos += 1;
        render();
        prepareVideo(p.file).then(function (item) {
          items.push(item);
        }, function (err) {
          toast(err && err.message ? err.message : '동영상을 붙이지 못했어요');
        }).then(function () {
          busy -= 1;
          busyVideos -= 1;
          render();
        });
      });
    }

    if (addBtn && fileInput) {
      addBtn.addEventListener('click', function () { fileInput.click(); });
    }
    if (fileInput) {
      fileInput.addEventListener('change', function () {
        addFiles(fileInput.files);
        fileInput.value = '';
      });
    }

    return {
      get: function () {
        return {
          images: items.filter(function (i) { return i.kind === 'image'; }).map(function (i) { return i.src; }),
          videos: items.filter(function (i) { return i.kind === 'video'; })
        };
      },
      busy: function () { return busy; },
      clear: function () { items = []; render(); }
    };
  }

  /* ------------------------------ 방 핫스팟 ------------------------------ */
  function buildSpots() {
    spotLayer.textContent = '';
    ROOMS.forEach(function (r) {
      const b = el('button', 'spot');
      b.type = 'button';
      b.dataset.room = r.id;
      b.style.left = r.spot.x + '%';
      b.style.top = r.spot.y + '%';
      b.setAttribute('aria-label', josa(r.name, 'ro') + ' 이동');

      const wave = el('span', 'spot-wave');
      wave.setAttribute('aria-hidden', 'true');
      const core = el('span', 'spot-core');
      core.setAttribute('aria-hidden', 'true');

      const lab = el('span', 'spot-label');
      lab.appendChild(el('span', null, r.name));
      const cnt = el('b');
      cnt.setAttribute('aria-hidden', 'true');
      lab.appendChild(cnt);

      b.appendChild(wave);
      b.appendChild(core);
      b.appendChild(lab);
      b.addEventListener('click', function () { moveMe(r.id); });

      spotLayer.appendChild(b);
      r.el = b;
      r.countEl = cnt;
    });
  }

  function updateSpots() {
    const counts = {};
    state.members.forEach(function (m) { counts[m.room] = (counts[m.room] || 0) + 1; });
    const me = state.meId ? state.members.get(state.meId) : null;
    ROOMS.forEach(function (r) {
      if (!r.el) return;
      const n = counts[r.id] || 0;
      r.countEl.textContent = n ? String(n) : '';
      r.el.classList.toggle('is-current', !!me && me.room === r.id);
      r.el.setAttribute('aria-label', josa(r.name, 'ro') + ' 이동' + (n ? ' · ' + n + '명' : ''));
    });
  }

  /* ------------------------------ 캐릭터 마커 ------------------------------ */
  function createActor(m) {
    return {
      id: m.id,
      room: m.room,
      pos: null,
      el: null,
      avatarEl: null,
      nameEl: null,
      dotEl: null,
      bubbleEl: null,
      bubble: null,
      nextThink: Date.now() / 1000 + 6 + Math.random() * 12
    };
  }

  function ensureActorDom(a) {
    if (a.el) return;
    const wrap = el('div', 'actor');
    wrap.setAttribute('role', 'button');
    wrap.tabIndex = 0;

    const av = el('span', 'actor-avatar');
    av.setAttribute('aria-hidden', 'true');

    const nm = el('span', 'actor-name');
    const dot = el('i', 'dot');
    dot.setAttribute('aria-hidden', 'true');
    const txt = el('span', 'nm');
    nm.appendChild(dot);
    nm.appendChild(txt);

    wrap.appendChild(av);
    wrap.appendChild(nm);

    wrap.addEventListener('click', function () { onActorClick(a.id); });
    wrap.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onActorClick(a.id); }
    });

    a.el = wrap;
    a.avatarEl = av;
    a.nameEl = txt;
    a.dotEl = dot;

    if (a.pos) {
      wrap.style.left = a.pos.x + '%';
      wrap.style.top = a.pos.y + '%';
      wrap.style.zIndex = String(Math.round(a.pos.y * 10));
    }
    actorLayer.appendChild(wrap);
  }

  function placeActor(a) {
    if (!a.pos) return;
    ensureActorDom(a);
    a.el.style.left = a.pos.x + '%';
    a.el.style.top = a.pos.y + '%';
    a.el.style.zIndex = String(Math.round(a.pos.y * 10));
  }

  function paintActor(a) {
    const m = state.members.get(a.id);
    if (!m || !a.el) return;
    const isMe = a.id === state.meId;
    a.avatarEl.textContent = m.glyph || 'ㅍ';
    a.avatarEl.style.setProperty('--c', m.color || '#7ec45a');
    a.nameEl.textContent = m.name;
    a.dotEl.style.background = STATUS_DOT[m.status] || '#fff';
    a.el.classList.toggle('is-me', isMe);
    a.el.setAttribute('aria-label', m.name + ' · ' + roomName(m.room) + ' · ' + m.status);
  }

  function renderBubble(a) {
    if (!a.el) return;
    if (!a.bubble) {
      if (a.bubbleEl) { a.bubbleEl.remove(); a.bubbleEl = null; }
      return;
    }
    if (!a.bubbleEl) {
      a.bubbleEl = el('span', 'actor-bubble');
      a.el.appendChild(a.bubbleEl);
    }
    if (a.bubbleEl.textContent !== a.bubble.text) a.bubbleEl.textContent = a.bubble.text;
  }

  function setBubble(actor, text, ms) {
    if (!actor) return;
    actor.bubble = { text: text, until: Date.now() + (ms || BUBBLE_MS) };
    renderBubble(actor);
  }

  function syncActors() {
    // 사라진 픽클 정리
    state.actors.forEach(function (a, id) {
      if (!state.members.has(id)) {
        if (a.el) a.el.remove();
        state.actors.delete(id);
      }
    });

    // 방별로 모아 자리를 배정한다
    const byRoom = {};
    state.members.forEach(function (m) {
      let a = state.actors.get(m.id);
      if (!a) {
        a = createActor(m);
        state.actors.set(m.id, a);
      }
      a.room = m.room;
      if (!byRoom[m.room]) byRoom[m.room] = [];
      byRoom[m.room].push(a);
    });

    Object.keys(byRoom).forEach(function (room) {
      const list = byRoom[room].sort(function (p, q) {
        const pn = (state.members.get(p.id) || {}).name || '';
        const qn = (state.members.get(q.id) || {}).name || '';
        if (p.id === state.meId) return -1;
        if (q.id === state.meId) return 1;
        return pn.localeCompare(qn, 'ko');
      });
      const anchors = anchorsFor(room);
      list.forEach(function (a, i) {
        const base = anchors[i % anchors.length];
        const ring = Math.floor(i / anchors.length);
        a.pos = {
          // 자리가 모자라 두 번째 줄로 밀릴 때는 앞 사람 이름표와 겹치지 않게 넉넉히 띄운다
          // (2026-12-17: 네 파트 + 실장 다섯이 작업실에 모이면서 3.4/1.6 은 겹쳤다)
          x: base.x + (ring ? (ring % 2 ? 6.5 : -6.5) * ring : 0),
          y: base.y + (ring ? 3.2 * ring : 0)
        };
        placeActor(a);
        paintActor(a);
      });
    });

    updateSpots();
  }

  function onActorClick(id) {
    const m = state.members.get(id);
    if (!m) return;
    if (id === state.meId) { openJoin(); return; }
    const a = state.actors.get(id);
    if (a) setBubble(a, m.message || (STATUS_ICON[m.status] + ' ' + m.status));
    /* 실장·네 파트를 누르면 그 대상에게 지시하는 탭이 열린다 */
    const target = assistTargetOf(id);
    if (target) { openAssist(target); return; }
    toast(m.name + ' · ' + roomName(m.room) + ' · ' + m.status);
  }

  function approachMember(id) {
    const m = state.members.get(id);
    if (!m) return;
    if (id === state.meId) { openJoin(); return; }
    const a = state.actors.get(id);
    if (a) setBubble(a, (m.message || STATUS_ICON[m.status] + ' ' + m.status));
    const mine = state.meId ? state.members.get(state.meId) : null;
    if (mine && mine.room !== m.room) {
      moveMe(m.room);
      const me = state.actors.get(state.meId);
      if (me) setBubble(me, '안녕하세요, ' + m.name + '님!', 3000);
    }
    if (id !== state.meId) toast(m.name + ' · ' + roomName(m.room) + ' · ' + m.status);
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

  function pushChat(member, text, att) {
    att = att || {};
    const images = Array.isArray(att.images) ? att.images : [];
    const videos = Array.isArray(att.videos) ? att.videos : [];
    const item = {
      id: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name: member.name, glyph: member.glyph, color: member.color,
      userId: member.id, text: text || '', ts: Date.now()
    };
    if (images.length) item.images = images.slice(0, IMG.maxCount);
    if (videos.length) {
      item.videos = videos.slice(0, 1).map(videoMeta);
      videos.forEach(function (v) { if (v && v.data) mediaRemember(v.mid, v.data); });
      // 로컬 체험 모드에서도 첨부 자체는 남겨 둔다 (본문은 기기 저장 한도까지)
    }
    if (state.mode === 'live' && fb) {
      return fb.push(fb.ref(fb.db, 'office/chat'), item).catch(function () { toast('메시지를 보내지 못했어요'); });
    }
    state.chat.push(item);
    saveLocalChat();
    renderChat(true);
  }

  /* 로컬 체험 모드 저장 — 사진이 쌓여 저장 공간이 부족하면 오래된 사진부터 지운다 */
  function saveLocalChat() {
    if (state.chat.length > 150) state.chat = state.chat.slice(-150);
    try {
      localStorage.setItem(K.chat, JSON.stringify(state.chat));
      return;
    } catch (e) { /* 용량 초과 — 아래에서 사진을 줄여 다시 시도한다 */ }
    for (let i = 0; i < state.chat.length; i += 1) {
      const m = state.chat[i];
      if (m.images) { delete m.images; }
      try {
        localStorage.setItem(K.chat, JSON.stringify(state.chat));
        return;
      } catch (err) { /* 계속 줄인다 */ }
    }
    /* 그래도 안 되면 동영상 썸네일부터 지운다 (본문은 원래 메시지에 없다) */
    for (let i = 0; i < state.chat.length; i += 1) {
      const m = state.chat[i];
      if (Array.isArray(m.videos)) m.videos.forEach(function (v) { if (v) delete v.poster; });
      try {
        localStorage.setItem(K.chat, JSON.stringify(state.chat));
        return;
      } catch (err) { /* 계속 줄인다 */ }
    }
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
    if (m.room === roomId) {
      const a = state.actors.get(m.id);
      if (a) setBubble(a, '여기 있어요!');
      toast(roomName(roomId) + '에 있어요');
      return;
    }
    const wasRoomDefault = m.status === ROOM_STATUS[m.room];
    m.room = roomId;
    if (wasRoomDefault && ROOM_STATUS[roomId]) m.status = ROOM_STATUS[roomId];
    m.ts = Date.now();
    syncActors();
    if (state.mode === 'live') pushMember(m);
    store.set(K.profile, { name: m.name, glyph: m.glyph, color: m.color, room: roomId });
    const hint = $('stageHint');
    if (hint) hint.classList.add('is-hidden');
    pushFeed(m.name + '님이 ' + josa(roomName(roomId), 'ro') + ' 이동했어요', '🚶');
    updateMeBar();
  }

  function setMyStatus(status) {
    if (!state.joined || !state.meId) { openJoin(); return; }
    const m = state.members.get(state.meId);
    if (!m) return;
    m.status = status;
    m.ts = Date.now();
    const a = state.actors.get(m.id);
    if (a) setBubble(a, STATUS_ICON[status] + ' ' + status + '이에요');
    paintActor(a);
    if (state.mode === 'live') pushMember(m);
    pushFeed(m.name + '님의 상태가 ‘' + status + '’으로 바뀌었어요', '💬');
    updateMeBar();
    renderMembers();
  }

  function setMyMessage(text) {
    const m = state.members.get(state.meId);
    if (!m) return;
    m.message = text;
    m.ts = Date.now();
    const a = state.actors.get(m.id);
    if (a) setBubble(a, text);
    if (state.mode === 'live') pushMember(m);
    updateMeBar();
    renderMembers();
  }

  /* ------------------------------ UI 갱신 ------------------------------ */
  function updateMeBar() {
    const m = state.meId ? state.members.get(state.meId) : null;
    const badge = $('meBadge'), nameEl = $('meName'), roomEl = $('meRoom'), ceoTag = $('ceoTag');
    if (!m) {
      badge.textContent = '?';
      badge.style.background = '#e8e2d0';
      badge.style.color = '#8a7a66';
      nameEl.textContent = '입장 전';
      roomEl.textContent = 'PIN을 넣으면 바로 입장해요';
      if (ceoTag) ceoTag.hidden = true;
      return;
    }
    badge.textContent = m.glyph;
    badge.style.background = m.color;
    badge.style.color = '#17260f';
    nameEl.textContent = m.name;
    if (ceoTag) ceoTag.hidden = false;
    const bits = [roomName(m.room)];
    if (m.message) bits.push(m.message);
    roomEl.textContent = bits.join(' · ');
    document.querySelectorAll('.status-btn').forEach(function (b) {
      b.classList.toggle('is-active', b.dataset.status === m.status);
    });
    updateSpots();
  }

  /* 채팅 목록 다시 그리기 — 재생 중인 동영상이 있으면 끊지 않고 미룬다 */
  let chatRenderPending = false;
  function chatVideoBusy() {
    const list = $('chatList');
    if (!list) return false;
    const vids = list.querySelectorAll('video');
    for (let i = 0; i < vids.length; i += 1) {
      if (!vids[i].paused && !vids[i].ended) return true;
    }
    return false;
  }
  function flushChatRender() {
    if (!chatRenderPending) return;
    if (chatVideoBusy()) return;
    chatRenderPending = false;
    renderChat();
  }

  function renderChat(scroll) {
    const list = $('chatList');
    if (chatVideoBusy()) { chatRenderPending = true; return; }
    const nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
    list.textContent = '';
    state.chat.slice(-80).forEach(function (msg) {
      const li = el('li', 'msg');
      if (msg.userId === state.meId) li.classList.add('is-mine');
      if (msg.system) li.classList.add('is-system');
      const imgs = Array.isArray(msg.images) ? msg.images : [];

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
      if (msg.text) body.appendChild(fillText(el('div', 'msg-text'), msg.text));
      const grid = imageGrid(imgs);
      if (grid) body.appendChild(grid);
      const vids = videoGrid(msg.videos);
      if (vids) body.appendChild(vids);
      li.appendChild(body);
      list.appendChild(li);
    });
    if (scroll || nearBottom) list.scrollTop = list.scrollHeight;
    list.querySelectorAll('video').forEach(function (v) {
      v.addEventListener('pause', flushChatRender);
      v.addEventListener('ended', flushChatRender);
    });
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
      av.style.fontSize = '10px';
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
      if (m.id === state.meId) name.appendChild(el('span', 'tag', '👑 대표'));
      if (m.role) name.appendChild(el('span', 'tag', m.role));
      main.appendChild(name);
      main.appendChild(el('span', 'member-sub', roomName(m.room) + (m.message ? ' · ' + m.message : '')));
      btn.appendChild(main);
      btn.appendChild(el('span', 'status-pill st-' + m.status.split(' ')[0], m.status));

      btn.addEventListener('click', function () { approachMember(m.id); });
      li.appendChild(btn);
      list.appendChild(li);
    });
    updateSpots();
  }

  function switchTab(name) {
    state.tab = name;
    document.querySelectorAll('.tab').forEach(function (b) {
      const on = b.dataset.tab === name;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    ['chat', 'assist', 'board', 'feed', 'members'].forEach(function (n) {
      $('panel-' + n).classList.toggle('is-active', n === name);
      $('panel-' + n).hidden = n !== name;
    });
    if (name === 'chat') renderChat(true);
    if (name === 'assist') renderAssistPanel();
    if (name === 'board') renderBoard();
    if (name === 'feed') renderFeed();
    if (name === 'members') renderMembers();
  }

  /* ------------------------------ 입장/프로필 ------------------------------ */
  const draft = { name: '', glyph: 'ㅍ', color: '#7ec45a', room: 'work' };

  function buildJoinerUI() {
    const glyphGrid = $('glyphGrid');
    glyphGrid.textContent = '';
    GLYPHS.forEach(function (g) {
      const b = el('button', 'glyph-btn', g);
      b.type = 'button';
      b.dataset.glyph = g;
      b.setAttribute('aria-label', '자음 ' + g);
      b.addEventListener('click', function () { draft.glyph = g; syncJoinerUI(); });
      glyphGrid.appendChild(b);
    });

    const swatchGrid = $('swatchGrid');
    swatchGrid.textContent = '';
    COLORS.forEach(function (c) {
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
    const pv = $('previewAvatar');
    pv.textContent = draft.glyph;
    pv.style.background = draft.color;
    $('previewName').textContent = draft.name.trim() || '이름 없음';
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
    draft.glyph = me ? me.glyph : (saved.glyph || (fresh ? pickRandom(GLYPHS, 'ㅍ') : 'ㅍ'));
    draft.color = me ? me.color : (saved.color || (fresh ? pickRandom(COLORS, '#7ec45a') : '#7ec45a'));
    draft.room = me ? me.room : (saved.room || 'work');
    if (!ROOMS.some(function (r) { return r.id === draft.room; })) draft.room = 'work';

    $('joinTitle').textContent = editing ? '내 픽클 바꾸기' : '합동 비서실에 입장';
    $('joinSub').textContent = editing
      ? '이름·자음·색을 바꾸면 오피스에 바로 반영돼요.'
      : '이름과 자음, 색을 골라 주세요. 언제든 바꿀 수 있어요.';
    $('joinSave').textContent = editing ? '저장' : '입장하기';
    $('joinSkip').textContent = '취소';
    $('nameInput').value = draft.name;
    syncJoinerUI();
    $('joinModal').hidden = false;
    setTimeout(function () { $('nameInput').focus(); }, 60);
  }

  function closeJoin() { $('joinModal').hidden = true; }

  function saveJoin() {
    let name = draft.name.trim();
    if (!name) {
      $('nameInput').focus();
      toast('이름을 정해 주세요');
      return;
    }
    // 예전에 ‘손님’으로 저장된 기록이 있어도 대표님으로 고쳐 준다
    if (name === '손님') name = CEO_PROFILE.name;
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

    if (isNew) {
      pushFeed(member.name + '님이 입장했어요', '🚪');
      const a = state.actors.get(member.id);
      if (a) setBubble(a, '안녕하세요! ' + member.name + '이에요');
      if (state.mode === 'local') {
        setTimeout(function () {
          const host = state.members.get('host');
          if (host) pushChat(host, '어서 오세요, ' + member.name + '님! 방 표시를 눌러 옮겨 다닐 수 있어요 🌿');
        }, 1200);
      }
    } else {
      pushFeed(member.name + '님이 프로필을 바꿨어요', '✨');
    }
    store.set(K.profile, { name: member.name, glyph: member.glyph, color: member.color, room: member.room });
    toast(editing ? '프로필을 저장했어요' : member.name + '님, 환영해요!');
  }

  /* ------------------------------ 시뮬레이션 (로컬 모드) ------------------------------ */
  const PART_LINES = {
    'part-gemini': [
      '문서 정리 마쳤습니다. 작업실 책상에 올려 뒀어요.',
      '코드 초안 검토 중입니다. 조금만 기다려 주세요.',
      '자료 비교표는 거의 다 됐습니다.',
      '긴 글 요약이 필요하면 지시 탭에서 불러 주세요.'
    ],
    'part-grok': [
      '핵심 3줄로 정리해 뒀습니다.',
      '음성 전사는 금방 끝나요.',
      '짧게 요약해서 게시판에 올렸습니다.',
      '빠르게 정리해서 올려 드릴게요.'
    ]
  };
  const BOT_LINES = [
    '작업실에 자료 정리해 뒀습니다.',
    '필요한 일은 지시 탭에 남겨 주세요.',
    '잠깐 쉬고 올게요~',
    '오늘 오후에 정리 회의 한번 하면 좋겠어요.'
  ];
  const BOT_BOARD = [
    '자료 요청은 지시 탭에 남겨 주세요!',
    '작업실 2번 책상에 멀티탭 추가했어요.',
    '이번 주 금요일 오후는 조용히 집중하는 시간으로 비워 둘게요.'
  ];
  const HOST_LINES = [
    '지시는 제미나이·그록 파트와 영업 퍼니, 통합 대시보드 포니에게 나눠 맡길게요.',
    '필요한 일은 지시 탭에 남겨 주세요.',
    '네 파트 모두 대기 중입니다.',
    '잠깐 쉬어 가도 괜찮아요 ☕'
  ];

  function moveBotTo(bot, room) {
    const m = state.members.get(bot.id);
    if (!m) return;
    m.room = room;
    m.status = ROOM_STATUS[room] || m.status;
    m.ts = Date.now();
    syncActors();
    pushFeed(m.name + '님이 ' + josa(roomName(room), 'ro') + ' 이동했어요', '🚶');
    renderMembers();
  }

  function botAct(bot) {
    const m = state.members.get(bot.id);
    if (!m) return;
    const roll = Math.random();
    if (roll < 0.45) {
      const rooms = ROOMS.map(function (r) { return r.id; });
      const next = rooms[Math.floor(Math.random() * rooms.length)];
      if (next !== m.room) {
        moveBotTo(bot, next);
        const a = state.actors.get(bot.id);
        if (a) setBubble(a, roomName(next) + ' 갔다 올게요');
        return;
      }
    }
    if (roll < 0.78) {
      const lines = PART_LINES[bot.id] || BOT_LINES;
      pushChat(m, lines[Math.floor(Math.random() * lines.length)]);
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

  function tick() {
    const now = Date.now();
    const t = now / 1000;

    // 말풍선 만료
    state.actors.forEach(function (a) {
      if (a.bubble && now > a.bubble.until) {
        a.bubble = null;
        renderBubble(a);
      }
    });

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
        const rooms = ['meeting', 'work', 'lounge', 'ceo'];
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
        get: dbMod.get,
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

    // 로컬에 쌓인 대화·게시판 기록은 비운다.
    // 실장(파니)과 네 파트는 조직 구성원이라 화면에서 지우지 않는다.
    state.chat = [];
    state.board = [];
    state.feed = [];
    renderChat(true);
    renderBoard();
    renderFeed();
    renderMembers();
    syncActors();

    listenLive();

    if (state.joined && state.meId) {
      const me = state.members.get(state.meId);
      if (me) {
        pushMember(me);
        fb.onDisconnect(fb.ref(fb.db, 'office/members/' + me.id)).remove();
      }
      myChat.forEach(function (m) {
        const item = {
          name: m.name, glyph: m.glyph, color: m.color, userId: m.userId, text: m.text, ts: m.ts
        };
        if (Array.isArray(m.images) && m.images.length) item.images = m.images;
        if (!Array.isArray(m.videos) || !m.videos.length) {
          fb.push(fb.ref(fb.db, 'office/chat'), item).catch(function () {});
          return;
        }
        item.videos = m.videos.map(videoMeta);
        const bodies = m.videos.map(function (v) {
          return { mid: v.mid, mime: v.mime, data: mediaCached(v.mid) };
        }).filter(function (v) { return v.data; });
        sendVideos(bodies).catch(function () {}).then(function () {
          fb.push(fb.ref(fb.db, 'office/chat'), item).catch(function () {});
        });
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
          room: ROOMS.some(function (r) { return r.id === raw.room; }) ? raw.room : 'lounge',
          status: STATUSES.indexOf(raw.status) >= 0 ? raw.status : '대기 중',
          message: raw.message || '',
          ts: raw.ts || Date.now(),
          prevRoom: prev ? prev.room : null
        });
      });
      state.members.forEach(function (m, id) {
        if (!isStaff(id) && !seen[id] && id !== state.meId) state.members.delete(id);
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
      mirrorChiefReply();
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

  /* ------------------------------ 지시 (실장·네 파트) ------------------------------
     · 파니(실장): office/chat 으로 보내면 10분 주기 스케줄러가 답한다.
     · 제미나이·그록 파트: 브라우저에 키가 있으면 그 자리에서 API 를 직접 부른다.
       키가 없으면 같은 방식으로 실장에게 넘긴다.
     · 퍼니(파트 3 · 영업 @peoni1), 포니(파트 4 · 통합 대시보드 @poni98): 다른 계정의 피클이라
       키가 없다. 지시는 오피스 채팅으로 보내고, 그 계정에서 피클이 직접 확인해 답한다. */
  const ASSIST = window.PickleAssist || null;
  const ART = ASSIST ? ASSIST.ORG : null;
  const ASSIST_HINT = {
    chief: '실장 파니에게 지시하면 네 파트에 나눠 맡기고 결과를 모아 답합니다.',
    gemini: '문서·자료 분석, 긴 글 요약, 코드 작성은 제미나이 파트가 맡습니다.',
    grok: '초고속 정리·요약, 음성 전사문 다듬기는 그록 파트가 맡습니다.',
    peoni: '퍼니는 대표님 부계정(@peoni1)의 피클입니다. 남긴 지시는 오피스 채팅으로 가고, 부계정에서 확인해 답합니다.',
    poni: '포니는 태블릿 부부계정(@poni98)의 피클입니다. 통합 대시보드를 맡고, 남긴 지시는 오피스 채팅으로 가서 그 계정에서 확인해 답합니다.'
  };
  const ASSIST_QUICK = {
    chief: ['오늘 챙길 일만 짧게 정리해 줘', '이번 주 일정에서 놓친 게 있는지 봐 줘'],
    gemini: ['긴 글 3줄로 요약해 줘', '이 코드에서 문제 될 부분만 짚어 줘'],
    grok: ['방금 한 이야기 핵심 3줄로 정리해 줘', '이 문장 더 짧게 다듬어 줘'],
    peoni: ['이번 주 영업 연락할 곳 정리해 줘', '새 거래처에 보낼 첫 연락 문구 다듬어 줘'],
    poni: ['통합 대시보드에 뭐 보여줄지 정리해 줘', '세 계정 진행 상황 한 화면으로 모아 줘']
  };

  let assistTarget = 'chief';
  let assistBusy = false;
  let chatSending = false;
  let assistMirrorSince = Date.now();

  function assistTargetOf(memberId) {
    if (memberId === 'host') return 'chief';
    if (memberId === 'part-gemini') return 'gemini';
    if (memberId === 'part-grok') return 'grok';
    if (memberId === 'part-peoni') return 'peoni';
    if (memberId === 'part-poni') return 'poni';
    return null;
  }

  function assistNode(target) {
    if (!ART) return null;
    if (target === 'chief') return ART.chief;
    return ART.parts.filter(function (p) { return p.id === target; })[0] || ART.chief;
  }

  function shortText(text) {
    const s = String(text || '').replace(/\s+/g, ' ').trim();
    return s.length > 26 ? s.slice(0, 26) + '…' : s;
  }

  function buildAssistTargets() {
    const box = $('assistTargets');
    if (!box || !ART) return;
    box.textContent = '';
    [ART.chief].concat(ART.parts).forEach(function (node) {
      const b = el('button', 'assist-chip');
      b.type = 'button';
      b.dataset.target = node.id;
      b.style.setProperty('--chip-c', node.color);
      const i = el('i', null, node.glyph);
      i.setAttribute('aria-hidden', 'true');
      b.appendChild(i);
      b.appendChild(el('span', null, node.name));
      b.setAttribute('aria-pressed', 'false');
      b.addEventListener('click', function () { selectAssist(node.id); });
      box.appendChild(b);
    });
  }

  function selectAssist(target) {
    assistTarget = (target === 'chief' || (ASSIST && ASSIST.isTarget(target))) ? target : 'chief';
    renderAssistPanel();
  }

  function openAssist(target) {
    if (target) assistTarget = target;
    switchTab('assist');
    renderAssistPanel();
    const input = $('assistInput');
    if (input && window.innerWidth > 760) input.focus();
    const panel = document.querySelector('.panel');
    if (panel && panel.getBoundingClientRect().top < -40) {
      panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }

  function renderAssistPanel() {
    document.querySelectorAll('.assist-chip').forEach(function (b) {
      const on = b.dataset.target === assistTarget;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    renderAssistStatus();
    renderAssist();
  }

  function renderAssistStatus() {
    const box = $('assistStatus');
    if (!box || !ASSIST) return;
    box.textContent = '';
    const node = assistNode(assistTarget);
    let text = '';
    let showKey = false;
    if (assistTarget === 'chief') {
      text = '채팅으로 실장에게 전달 · 답은 10분 주기 확인 뒤 채팅에 올라옵니다.';
      showKey = true;
    } else if (node && ASSIST.isPeer(node)) {
      text = '오피스 채팅으로 전달 · ' + ASSIST.peerInfo(node).where + ' 피클 ' + node.name + '가 확인하고 답합니다.';
    } else if (node && ASSIST.hasKey(node.provider)) {
      text = '브라우저에서 바로 호출 · ' + ASSIST.getModel(node.provider);
      showKey = true;
    } else {
      text = node.name + ' 파트 키가 없어 실장에게 전달합니다.';
      showKey = true;
    }
    box.appendChild(document.createTextNode(text));
    if (showKey) {
      box.appendChild(document.createTextNode(' '));
      const link = el('button', 'key-link', '🔑 키 설정');
      link.type = 'button';
      link.addEventListener('click', function () { ASSIST.openSettings(); });
      box.appendChild(link);
    }
  }

  function assistMsgEl(msg, node) {
    if (msg.role === 'note') {
      const note = el('li', 'assist-msg is-note');
      const body = el('div', 'a-body');
      body.appendChild(el('div', 'a-text is-note', msg.text));
      note.appendChild(body);
      return note;
    }
    const mine = msg.role === 'user';
    const li = el('li', 'assist-msg' + (mine ? ' is-mine' : ''));
    if (!mine) {
      const av = el('span', 'msg-avatar', node.glyph);
      av.style.background = node.color;
      av.setAttribute('aria-hidden', 'true');
      li.appendChild(av);
    }
    const body = el('div', 'a-body');
    const head = el('div', 'a-head');
    head.appendChild(el('strong', null, mine ? '대표' : node.name + (msg.via === 'office' ? ' · 전달' : '')));
    if (msg.ts) head.appendChild(el('span', null, timeAgo(msg.ts)));
    body.appendChild(head);
    if (msg.text) {
      const box = el('div', 'a-text' + (msg.tone ? ' is-' + msg.tone : ''));
      body.appendChild(fillText(box, msg.text));
    }
    const grid = imageGrid(msg.images, 'a-images');
    if (grid) body.appendChild(grid);
    const vids = videoGrid(msg.videos, 'a-videos', 210, 240);
    if (vids) body.appendChild(vids);
    li.appendChild(body);
    return li;
  }

  function renderAssist() {
    const list = $('assistList');
    if (!list || !ASSIST) return;
    list.textContent = '';
    const node = assistNode(assistTarget);
    const thread = ASSIST.getThread(assistTarget);

    if (!thread.length) {
      const empty = el('li', 'assist-empty');
      empty.appendChild(el('p', null, ASSIST_HINT[assistTarget] || ''));
      const quick = el('div', 'assist-quick');
      (ASSIST_QUICK[assistTarget] || []).forEach(function (q) {
        const b = el('button', null, q);
        b.type = 'button';
        b.addEventListener('click', function () {
          const input = $('assistInput');
          input.value = q;
          input.dispatchEvent(new Event('input'));
          input.focus();
        });
        quick.appendChild(b);
      });
      empty.appendChild(quick);
      list.appendChild(empty);
    }

    thread.forEach(function (msg) { list.appendChild(assistMsgEl(msg, node)); });
    list.scrollTop = list.scrollHeight;
  }

  function onAssistSubmit(e) {
    if (e && e.preventDefault) e.preventDefault();
    if (!ASSIST) return;
    const input = $('assistInput');
    const text = input.value.trim();
    const att = assistAttach ? assistAttach.get() : { images: [], videos: [] };
    if (!text && !att.images.length && !att.videos.length) return;
    if (assistAttach && assistAttach.busy()) { toast('첨부를 준비하는 중이에요'); return; }
    if (assistBusy) { toast('답을 기다리는 중이에요'); return; }
    input.value = '';
    input.style.height = '';
    const target = assistTarget;
    const node = assistNode(target);
    /* 대화 기록에는 작은 정보만 남긴다 (영상 본문은 담지 않는다 — 저장 공간) */
    ASSIST.appendThread(target, {
      role: 'user', text: text, images: att.images, videos: att.videos.map(videoMeta), ts: Date.now()
    });
    /* 붙인 영상을 이번 화면에서 바로 다시 볼 수 있게 본문을 기억해 둔다 */
    att.videos.forEach(function (v) { if (v && v.mid && v.data) mediaRemember(v.mid, v.data); });
    if (assistAttach) assistAttach.clear();
    renderAssist();

    if (target === 'chief' || !node || !node.provider || !ASSIST.hasKey(node.provider)) {
      sendViaOffice(target, text, att);
      return;
    }
    askPart(node, text, att);
  }

  function askPart(node, text, att) {
    att = att || { images: [], videos: [] };
    const list = $('assistList');
    const button = $('assistForm') ? $('assistForm').querySelector('button[type="submit"]') : null;
    assistBusy = true;
    if (button) button.disabled = true;

    const wait = el('li', 'assist-msg');
    const av = el('span', 'msg-avatar', node.glyph);
    av.style.background = node.color;
    av.setAttribute('aria-hidden', 'true');
    wait.appendChild(av);
    const body = el('div', 'a-body');
    const head = el('div', 'a-head');
    head.appendChild(el('strong', null, node.name));
    body.appendChild(head);
    const waitLine = att.videos.length
      ? node.name + ' 파트가 첨부한 동영상을 보는 중…'
      : node.name + ' 파트가 확인하는 중…';
    body.appendChild(el('div', 'a-text', waitLine));
    wait.appendChild(body);
    if (list) { list.appendChild(wait); list.scrollTop = list.scrollHeight; }

    ASSIST.ask(node.provider, text, { images: att.images, videos: att.videos }).then(function (res) {
      ASSIST.appendThread(node.id, { role: 'assistant', text: res.text, ts: Date.now(), model: res.model });
      speakOnStage(node.id, res.text);
    }, function (err) {
      ASSIST.appendThread(node.id, {
        role: 'assistant',
        tone: 'error',
        text: err.message + (err.detail ? '\n(' + err.detail + ')' : ''),
        ts: Date.now()
      });
    }).then(function () {
      assistBusy = false;
      if (button) button.disabled = false;
      renderAssist();
      renderAssistStatus();
    });
  }

  function sendViaOffice(target, text, att) {
    att = att || { images: [], videos: [] };
    if (state.mode !== 'live' || !fb) {
      const offlineNode = assistNode(target);
      ASSIST.appendThread(target, {
        role: 'note',
        text: (offlineNode && ASSIST.isPeer(offlineNode))
          ? '지금은 실시간 연결 전이라 ' + offlineNode.name + '에게 전달하지 못했어요. 연결되면 다시 보내 주세요.'
          : '지금은 실시간 연결 전이라 실장에게 전달하지 못했어요. 연결되면 다시 보내 주세요. (또는 🔑 API 키를 넣으면 파트에 바로 물어볼 수 있어요.)',
        ts: Date.now()
      });
      renderAssist();
      return;
    }
    const me = state.meId ? state.members.get(state.meId) : null;
    if (!me) { openJoin(); return; }

    const pushMessage = function (metas) {
      const payload = {
        name: me.name, glyph: me.glyph, color: me.color, userId: me.id,
        to: target, text: ASSIST.prefixFor(target) + text, ts: Date.now()
      };
      if (att.images && att.images.length) payload.images = att.images.slice(0, IMG.maxCount);
      if (metas && metas.length) payload.videos = metas;
      return fb.push(fb.ref(fb.db, 'office/chat'), payload);
    };

    const started = (att.videos && att.videos.length) ? sendVideos(att.videos) : Promise.resolve([]);
    if (att.videos && att.videos.length) toast('동영상을 올리는 중이에요…');
    started.then(pushMessage).then(function () {
      const actor = state.actors.get(me.id);
      if (actor) setBubble(actor, shortText(text || '동영상을 보냈어요'));
      const node = assistNode(target);
      ASSIST.appendThread(target, {
        role: 'note',
        text: (node && ASSIST.isPeer(node))
          ? node.name + '에게 전달했어요. ' + ASSIST.peerInfo(node).where + '의 피클이 오피스 채팅에서 확인하면 답이 올라옵니다.'
          : '실장에게 전달했어요. 답은 채팅 탭에 올라옵니다(10분 주기 확인).',
        ts: Date.now()
      });
      renderAssist();
    }, function (err) {
      ASSIST.appendThread(target, {
        role: 'note',
        tone: 'error',
        text: (err && err.message ? err.message : '전달하지 못했어요. 연결을 확인해 주세요.'),
        ts: Date.now()
      });
      renderAssist();
    });
  }

  /* 실장이 채팅에 남긴 새 답을 지시 탭에도 옮겨 적는다
     퍼니·포니는 다른 계정에서 오피스 채팅으로 답하므로 `userId: "peoni"`·`"poni"` 로 올린 말을 그 대화에 담는다 */
  function mirrorChiefReply() {
    if (!ASSIST) return;
    const peerTargets = [{ userId: 'host', target: 'chief', actorId: 'host' }].concat(
      ART.parts.filter(function (p) { return ASSIST.isPeer(p); }).map(function (p) {
        const info = ASSIST.peerInfo(p);
        return { userId: info.userId, target: p.id, actorId: info.stageId };
      })
    );
    peerTargets.forEach(function (peer) {
      const incoming = state.chat.filter(function (m) {
        return m.userId === peer.userId && (m.ts || 0) > assistMirrorSince;
      });
      if (!incoming.length) return;
      let added = false;
      incoming.forEach(function (m) {
        if (ASSIST.hasThreadMessage(peer.target, m.id)) return;
        ASSIST.appendThread(peer.target, {
          id: m.id, role: 'assistant', via: 'office', text: m.text || '', ts: m.ts || Date.now()
        });
        added = true;
      });
      const last = incoming[incoming.length - 1];
      const actor = state.actors.get(peer.actorId);
      if (actor && last.text) setBubble(actor, shortText(last.text));
      if (added && state.tab === 'assist' && assistTarget === peer.target) renderAssist();
    });
  }

  /* 파트가 답하면 무대 위 그 캐릭터에 말풍선을 띄운다 */
  function speakOnStage(target, text) {
    const STAGE_ID = { gemini: 'part-gemini', grok: 'part-grok', peoni: 'part-peoni', poni: 'part-poni' };
    const id = STAGE_ID[target] || 'host';
    const actor = state.actors.get(id);
    if (actor && text) setBubble(actor, shortText(text), 6000);
  }

  function initAssist() {
    if (!ASSIST) return;
    const orgBox = $('orgChart');
    if (orgBox) ASSIST.renderOrg(orgBox, function (id) { openAssist(id); });
    buildAssistTargets();
    renderAssistPanel();

    const form = $('assistForm');
    if (form) form.addEventListener('submit', onAssistSubmit);
    const input = $('assistInput');
    if (input) {
      input.addEventListener('input', function () {
        input.style.height = 'auto';
        input.style.height = Math.min(104, input.scrollHeight) + 'px';
      });
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          onAssistSubmit();
        }
      });
    }
    const keysBtn = $('btnKeys');
    if (keysBtn) keysBtn.addEventListener('click', function () { ASSIST.openSettings(); });

    window.addEventListener('pickleassist:change', function () {
      if (orgBox) ASSIST.renderOrg(orgBox, function (id) { openAssist(id); });
      renderAssistStatus();
    });
  }

  /* ------------------------------ 초기 데이터 ------------------------------ */
  function seedLocal() {
    const now = Date.now();
    state.members.set(HOST.id, Object.assign({}, HOST));
    BOTS.forEach(function (b) {
      state.members.set(b.id, Object.assign({}, b, { ts: now }));
    });
    PARTNERS.forEach(function (p) { state.members.set(p.id, Object.assign({}, p, { ts: now })); });

    state.chat = store.get(K.chat, null);
    if (!state.chat) {
      state.chat = [
        { id: 'seed1', name: '파니', glyph: 'ㅍ', color: '#7ec45a', userId: 'host', text: '어서 오세요, 대표님. 실장 파니입니다. 오늘부터 제미나이·그록 파트, 영업 퍼니, 통합 대시보드 포니와 함께 일합니다 🌿', ts: now - 1000 * 60 * 26 },
        { id: 'seed2', name: '제미나이', glyph: 'ㅈ', color: '#8fbfe8', userId: 'part-gemini', text: '문서 분석·자료 비교·코드는 제미나이 파트가 맡습니다.', ts: now - 1000 * 60 * 18 },
        { id: 'seed3', name: '그록', glyph: 'ㄱ', color: '#f0b95a', userId: 'part-grok', text: '요약·정리와 음성 전사는 그록 파트가 맡습니다. 빠르게 올릴게요.', ts: now - 1000 * 60 * 9 },
        { id: 'seed3b', name: '퍼니', glyph: '푸', color: '#b487e8', userId: 'part-peoni', text: '영업·대외 연락은 영업 파트 퍼니가 맡습니다. 부계정(@peoni1)에서 확인해요.', ts: now - 1000 * 60 * 6 },
        { id: 'seed3c', name: '포니', glyph: '포', color: '#e58fb8', userId: 'part-poni', text: '통합 대시보드는 파트 4 포니가 맡습니다. 태블릿 계정(@poni98)에서 확인해요.', ts: now - 1000 * 60 * 5 },
        { id: 'seed4', name: '파니', glyph: 'ㅍ', color: '#7ec45a', userId: 'host', text: '위쪽 조직도에서 파트를 고르거나, ‘지시’ 탭에서 바로 말씀하세요.', ts: now - 1000 * 60 * 3 }
      ];
      store.set(K.chat, state.chat);
    }

    state.board = store.get(K.board, null);
    if (!state.board) {
      state.board = [
        { id: 'b1', name: '파니', glyph: 'ㅍ', color: '#7ec45a', text: '합동 비서실 조직 — 실장 파니, 산하에 제미나이·그록 파트와 영업 퍼니.', ts: now - 1000 * 60 * 40 },
        { id: 'b2', name: '제미나이', glyph: 'ㅈ', color: '#8fbfe8', text: '자료·코드 관련 지시는 저에게 주시면 정리해 올립니다.', ts: now - 1000 * 60 * 25 },
        { id: 'b3', name: '그록', glyph: 'ㄱ', color: '#f0b95a', text: '짧은 요약이 필요하면 언제든 불러 주세요.', ts: now - 1000 * 60 * 12 }
      ];
      store.set(K.board, state.board);
    }

    state.feed = store.get(K.feed, null);
    if (!state.feed) {
      state.feed = [
        { id: 'f1', text: '파니 실장이 작업실에서 근무 중이에요', icon: '🌿', ts: now - 1000 * 60 * 40 },
        { id: 'f2', text: '제미나이·그록·퍼니·포니 네 파트가 작업실에 자리했어요', icon: '🏢', ts: now - 1000 * 60 * 20 },
        { id: 'f3', text: '지시 탭에서 파트를 골라 바로 말할 수 있어요', icon: '💬', ts: now - 1000 * 60 * 6 }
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
      if (chatSending) return;
      const input = $('chatInput');
      const text = input.value.trim();
      const att = chatAttach ? chatAttach.get() : { images: [], videos: [] };
      if (!text && !att.images.length && !att.videos.length) return;
      if (chatAttach && chatAttach.busy()) { toast('첨부를 준비하는 중이에요'); return; }
      if (!state.joined) { openJoin(); return; }
      const me = state.members.get(state.meId);
      if (!me) return;

      const form = $('chatForm');
      const sendBtn = form ? form.querySelector('button[type="submit"]') : null;
      const finish = function () {
        chatSending = false;
        if (sendBtn) sendBtn.disabled = false;
      };
      const a = state.actors.get(me.id);
      if (a) setBubble(a, shortText(text || (att.videos.length ? '동영상을 보냈어요' : '사진을 보냈어요')));

      if (!att.videos.length) {
        const sent = pushChat(me, text, att);
        input.value = '';
        if (chatAttach) chatAttach.clear();
        Promise.resolve(sent).then(finish, finish);
        return;
      }

      /* 동영상은 본문을 office/chatMedia 에 먼저 올리고 나서 메시지를 남긴다 */
      chatSending = true;
      if (sendBtn) sendBtn.disabled = true;
      toast('동영상을 올리는 중이에요…');
      sendVideos(att.videos).then(function (metas) {
        const sent = pushChat(me, text, { images: att.images, videos: metas });
        input.value = '';
        if (chatAttach) chatAttach.clear();
        return Promise.resolve(sent);
      }, function (err) {
        toast(err && err.message ? err.message : '동영상을 올리지 못했어요');
      }).then(finish, finish);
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
    $('joinSave').addEventListener('click', function () { saveJoin(); });
    $('joinSkip').addEventListener('click', closeJoin);
    $('btnFirebase').addEventListener('click', function () { $('fbModal').hidden = false; });
    $('modeBadge').addEventListener('click', function () { $('fbModal').hidden = false; });
    $('fbClose').addEventListener('click', function () { $('fbModal').hidden = true; });

    document.querySelectorAll('.modal').forEach(function (modal) {
      modal.addEventListener('click', function (e) {
        if (e.target !== modal) return;
        if (modal.id === 'joinModal') closeJoin();
        else modal.hidden = true;
      });
    });

    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if (!$('imgViewer').hidden) closeImageViewer();
      else if (!$('joinModal').hidden) closeJoin();
      else if (!$('fbModal').hidden) $('fbModal').hidden = true;
    });

    window.addEventListener('resize', function () { syncPanelHeight(); });
    window.addEventListener('orientationchange', function () { setTimeout(syncPanelHeight, 120); });

    if (window.ResizeObserver) {
      const ro = new ResizeObserver(function () { syncPanelHeight(); });
      ro.observe(document.querySelector('.office-card'));
    }
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) { renderChat(); tick(); }
    });
    setInterval(function () {
      if (state.tab === 'chat') renderChat();
      if (state.tab === 'feed') renderFeed();
      if (state.tab === 'board') renderBoard();
    }, 60000);
  }

  function syncPanelHeight() {
    const panelEl = document.querySelector('.panel');
    const cardEl = document.querySelector('.office-card');
    if (!panelEl || !cardEl) return;
    if (window.innerWidth > 1040) {
      const h = Math.round(cardEl.getBoundingClientRect().height);
      if (h > 0) panelEl.style.height = Math.max(420, h) + 'px';
    } else {
      panelEl.style.height = '';
    }
  }

  /* ------------------------- PWA: 서비스 워커/설치 -------------------------
     · sw.js 는 네트워크 우선이라 파일을 고치면 다음 접속에 바로 반영된다.
     · 안드로이드 크롬이 설치 조건을 만족하면 beforeinstallprompt 가 오고,
       그때 푸터의 "홈 화면에 앱으로 설치" 버튼을 보여 준다. */
  let installPrompt = null;

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    if (location.protocol !== 'https:' && location.hostname !== 'localhost') return;
    navigator.serviceWorker.register('./sw.js', { scope: './' }).then(function (reg) {
      reg.addEventListener('updatefound', function () {
        const worker = reg.installing;
        if (!worker) return;
        worker.addEventListener('statechange', function () {
          if (worker.state === 'installed' && navigator.serviceWorker.controller) {
            worker.postMessage('skip-waiting');
          }
        });
      });
    }).catch(function (err) {
      console.warn('[합동 비서실] 서비스 워커 등록 실패:', err && err.message);
    });
  }

  function setupInstallButton() {
    const row = $('installRow');
    const btn = $('btnInstall');
    if (!row || !btn) return;

    const standalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches)
      || window.navigator.standalone === true;
    if (standalone) return;

    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();
      installPrompt = e;
      row.hidden = false;
    });

    window.addEventListener('appinstalled', function () {
      installPrompt = null;
      row.hidden = true;
      toast('홈 화면에 설치했어요. 아이콘을 눌러 바로 열 수 있어요.');
    });

    btn.addEventListener('click', async function () {
      if (!installPrompt) {
        toast('브라우저 메뉴(⋮)의 "앱 설치" 또는 "홈 화면에 추가"를 눌러 주세요.');
        return;
      }
      installPrompt.prompt();
      let choice = null;
      try { choice = await installPrompt.userChoice; } catch (e) { /* 무시 */ }
      installPrompt = null;
      row.hidden = true;
      if (!choice || choice.outcome !== 'accepted') {
        toast('설치는 브라우저 메뉴(⋮)의 ‘앱 설치’ 또는 ‘홈 화면에 추가’로 언제든 할 수 있어요.');
      }
    });
  }

  /* ------------------------------ 시작 ------------------------------ */
  /* 첨부 미리보기 두 벌 (채팅·지시) */
  let chatAttach = null;
  let assistAttach = null;

  function initAttach() {
    chatAttach = attachBox({ fileInput: 'chatFiles', addBtn: 'chatAttach', strip: 'chatAttachStrip' });
    assistAttach = attachBox({ fileInput: 'assistFiles', addBtn: 'assistAttach', strip: 'assistAttachStrip' });

    const viewer = $('imgViewer');
    if (viewer) {
      viewer.addEventListener('click', function (e) {
        if (e.target === viewer) closeImageViewer();
      });
    }
    const closeBtn = $('imgViewerClose');
    if (closeBtn) closeBtn.addEventListener('click', closeImageViewer);

    /* 크게 보기에서도 재생이 안 되는 형식(HEVC 등)이면 조용히 넘기지 않고 알린다 */
    const vd = $('imgViewerVideo');
    if (vd) {
      vd.addEventListener('error', function () {
        if (!vd.getAttribute('src')) return;
        toast('이 동영상은 이 브라우저에서 재생되지 않는 형식이에요. 휴대폰에 저장해 재생해 주세요.');
      });
    }
  }

  function boot() {
    buildSpots();
    buildJoinerUI();
    bindEvents();
    initAttach();
    initAssist();

    // 화면은 바로 띄우고(로컬 시뮬레이션), 실시간 연결은 뒤에서 확인해 전환한다
    seedLocal();
    setModeBadge();
    syncActors();
    renderChat(true);
    renderBoard();
    renderFeed();
    renderMembers();
    syncPanelHeight();

    state.meId = uid();
    const saved = store.get(K.profile, null);
    const savedName = saved && typeof saved.name === 'string' ? saved.name.trim() : '';
    // ‘손님’은 옛 둘러보기 기록 — 대표님 프로필로 바로잡는다
    const keepCustom = !!savedName && savedName !== '손님' && savedName !== '입장 전';
    const mine = keepCustom ? {
      name: savedName.slice(0, 10),
      glyph: saved.glyph || CEO_PROFILE.glyph,
      color: saved.color || CEO_PROFILE.color,
      room: roomById(saved.room) ? saved.room : CEO_PROFILE.room
    } : CEO_PROFILE;
    draft.name = mine.name;
    draft.glyph = mine.glyph;
    draft.color = mine.color;
    draft.room = mine.room;
    saveJoinSilent();

    setInterval(tick, 900);

    registerServiceWorker();
    setupInstallButton();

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
    store.set(K.profile, { name: member.name, glyph: member.glyph, color: member.color, room: member.room });
    syncActors();
    updateMeBar();
    renderMembers();
  }

  /* PIN 인증을 통과하기 전에는 오피스를 시작하지 않는다 */
  function start() {
    if (window.PickleGate && !window.PickleGate.authed()) {
      window.PickleGate.onUnlock(boot);
    } else {
      boot();
    }
  }

  start();
})();
