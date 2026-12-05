/* =====================================================================
   합동 비서실 · 대표 전용 PIN 게이트
   ---------------------------------------------------------------------
   · 오피스(/)와 대시보드(/dashboard/)가 같이 쓰는 잠금 화면이다.
   · PIN은 코드에 평문으로 두지 않고 SHA-256 해시로만 비교한다.
   · 인증에 성공하면 localStorage('pickleOffice.auth.v1')에 상태를 남겨
     다음 방문·새로고침·PWA 재실행 때는 PIN을 다시 묻지 않는다.
   · 페이지 본문은 <head>의 작은 스크립트가 html.pin-locked 를 붙여
     인증 전에는 아예 보이지 않게 막는다. 이 파일은 그 잠금 화면을 그린다.
   ===================================================================== */
(function () {
  'use strict';

  var AUTH_KEY = 'pickleOffice.auth.v1';
  var PIN_SALT = 'pickle-office:ceo-pin:';
  /* SHA-256(salt + PIN) — PIN 자체는 코드에 두지 않는다 */
  var PIN_HASH = '90e37623c9b6e112c93e4b01f6a64b7e86f9f704b2f23800cc0d55dc36bea23b';

  var root = document.documentElement;

  function readAuth() {
    try {
      var raw = localStorage.getItem(AUTH_KEY);
      if (!raw) return false;
      var v = JSON.parse(raw);
      return !!(v && v.ok === true);
    } catch (e) { return false; }
  }

  function writeAuth() {
    try {
      localStorage.setItem(AUTH_KEY, JSON.stringify({ ok: true, v: 1, role: 'ceo', at: Date.now() }));
    } catch (e) { /* 저장할 수 없으면 이번 방문만 열린다 */ }
  }

  function clearAuth() {
    try { localStorage.removeItem(AUTH_KEY); } catch (e) { /* 무시 */ }
  }

  var authed = readAuth();
  var callbacks = [];
  var busy = false;
  var gateEl = null;

  /* ------------------------------ 스타일 ------------------------------ */
  var STYLE = [
    '#pinGate{position:fixed;inset:0;z-index:9999;display:grid;place-items:center;padding:20px;',
    'background:radial-gradient(900px 520px at 50% -8%,rgba(126,196,90,.16),transparent 62%),',
    'radial-gradient(720px 460px at 88% 108%,rgba(233,185,106,.14),transparent 68%),#0b1018;',
    'color:#f4efe2;font-family:"Galmuri11","Pretendard",system-ui,-apple-system,"Apple SD Gothic Neo","Malgun Gothic",sans-serif;',
    'opacity:1;transition:opacity .28s ease;overflow-y:auto}',
    '#pinGate.is-leaving{opacity:0;pointer-events:none}',
    '#pinGate *{box-sizing:border-box}',
    '#pinGate .sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}',
    '.pin-card{width:100%;max-width:360px;margin:auto;padding:28px 24px 22px;border-radius:24px;text-align:center;',
    'background:linear-gradient(170deg,rgba(31,42,60,.97),rgba(16,22,33,.99));',
    'border:1px solid rgba(233,185,106,.28);',
    'box-shadow:0 30px 80px rgba(0,0,0,.55),inset 0 1px 0 rgba(255,255,255,.06);',
    'animation:pinIn .34s cubic-bezier(.2,.9,.3,1)}',
    '@keyframes pinIn{from{opacity:0;transform:translateY(14px) scale(.98)}to{opacity:1;transform:none}}',
    '.pin-emblem{width:66px;height:66px;margin:0 auto 14px;display:grid;place-items:center;font-size:32px;line-height:1;',
    'border-radius:22px;background:linear-gradient(165deg,#2c3f55,#17202e);border:1px solid rgba(233,185,106,.35);',
    'box-shadow:0 12px 26px rgba(0,0,0,.4),inset 0 1px 0 rgba(255,255,255,.08)}',
    '.pin-kicker{margin:0 0 6px;font-size:10.5px;letter-spacing:.16em;color:#e9b96a}',
    '.pin-card h1{margin:0 0 8px;font-size:22px;letter-spacing:.02em;color:#fdf7e8}',
    '.pin-sub{margin:0 0 20px;font-size:12.5px;line-height:1.65;color:#a9b6c9}',
    '.pin-form{display:flex;flex-direction:column;gap:12px}',
    '.pin-input{width:100%;padding:14px 10px;text-align:center;font-family:inherit;font-size:26px;letter-spacing:.5em;text-indent:.5em;',
    'color:#fdf7e8;background:rgba(9,13,20,.8);border:1px solid rgba(150,168,200,.28);border-radius:14px;',
    'transition:border-color .16s,box-shadow .16s}',
    '.pin-input::placeholder{color:rgba(169,182,201,.35);letter-spacing:.5em}',
    '.pin-input:focus{outline:none;border-color:#7ec45a;box-shadow:0 0 0 3px rgba(126,196,90,.22)}',
    '.pin-submit{padding:13px 14px;font-family:inherit;font-size:13.5px;color:#17260f;border:0;border-radius:13px;cursor:pointer;',
    'background:linear-gradient(180deg,#9add72,#6fb84c);box-shadow:0 10px 22px rgba(90,170,70,.3);',
    'transition:transform .12s,filter .16s}',
    '.pin-submit:hover{filter:brightness(1.05)}',
    '.pin-submit:active{transform:translateY(1px)}',
    '.pin-submit[disabled]{opacity:.6;cursor:progress}',
    '.pin-msg{min-height:18px;margin:12px 0 0;font-size:11.5px;color:#f0a08f}',
    '.pin-msg.is-ok{color:#a5e085}',
    '.pin-foot{margin:14px 0 0;font-size:10.5px;line-height:1.6;color:#7f8da3}',
    '.pin-card.is-shake{animation:pinShake .38s cubic-bezier(.36,.07,.19,.97)}',
    '@keyframes pinShake{10%,90%{transform:translateX(-2px)}20%,80%{transform:translateX(4px)}30%,50%,70%{transform:translateX(-7px)}40%,60%{transform:translateX(7px)}}'
  ].join('');

  function injectStyle() {
    if (document.getElementById('pinGateStyle')) return;
    var s = document.createElement('style');
    s.id = 'pinGateStyle';
    s.textContent = STYLE;
    (document.head || root).appendChild(s);
  }

  /* ------------------------------ SHA-256 ------------------------------ */
  /* 기본은 Web Crypto. 보안 컨텍스트가 아닐 때만 아래 동기 구현을 쓴다. */
  function toHex(bytes) {
    var out = '';
    for (var i = 0; i < bytes.length; i++) {
      out += (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16);
    }
    return out;
  }

  function sha256Sync(ascii) {
    function rr(value, amount) { return (value >>> amount) | (value << (32 - amount)); }
    var mathPow = Math.pow;
    var maxWord = mathPow(2, 32);
    var result = '';
    var words = [];
    var asciiBitLength = ascii.length * 8;
    var hash = sha256Sync.h = sha256Sync.h || [];
    var k = sha256Sync.k = sha256Sync.k || [];
    var primeCounter = k.length;
    var isComposite = {};
    var i, j;
    for (var candidate = 2; primeCounter < 64; candidate++) {
      if (!isComposite[candidate]) {
        for (i = 0; i < 313; i += candidate) isComposite[i] = candidate;
        hash[primeCounter] = (mathPow(candidate, 0.5) * maxWord) | 0;
        k[primeCounter++] = (mathPow(candidate, 1 / 3) * maxWord) | 0;
      }
    }
    ascii += '\x80';
    while (ascii.length % 64 - 56) ascii += '\x00';
    for (i = 0; i < ascii.length; i++) {
      j = ascii.charCodeAt(i);
      if (j >> 8) return '';
      words[i >> 2] |= j << ((3 - i) % 4) * 8;
    }
    words[words.length] = (asciiBitLength / maxWord) | 0;
    words[words.length] = asciiBitLength;

    for (j = 0; j < words.length;) {
      var w = words.slice(j, j += 16);
      var oldHash = hash.slice(0, 8);
      for (i = 0; i < 64; i++) {
        var w15 = w[i - 15], w2 = w[i - 2];
        var a = hash[0], e = hash[4];
        var temp1 = hash[7]
          + (rr(e, 6) ^ rr(e, 11) ^ rr(e, 25))
          + ((e & hash[5]) ^ (~e & hash[6]))
          + k[i]
          + (w[i] = (i < 16) ? w[i] : (
            w[i - 16]
            + (rr(w15, 7) ^ rr(w15, 18) ^ (w15 >>> 3))
            + w[i - 7]
            + (rr(w2, 17) ^ rr(w2, 19) ^ (w2 >>> 10))
          ) | 0);
        var temp2 = (rr(a, 2) ^ rr(a, 13) ^ rr(a, 22))
          + ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
        hash = [(temp1 + temp2) | 0].concat(hash);
        hash[4] = (hash[4] + temp1) | 0;
      }
      for (i = 0; i < 8; i++) hash[i] = (hash[i] + oldHash[i]) | 0;
    }
    for (i = 0; i < 8; i++) {
      for (j = 3; j + 1; j--) {
        var b = (hash[i] >> (j * 8)) & 255;
        result += (b < 16 ? '0' : '') + b.toString(16);
      }
    }
    return result;
  }

  function sha256Hex(text) {
    var subtle = window.crypto && window.crypto.subtle;
    if (subtle && window.TextEncoder) {
      return subtle.digest('SHA-256', new TextEncoder().encode(text))
        .then(function (buf) { return toHex(new Uint8Array(buf)); })
        .catch(function () { return sha256Sync(text); });
    }
    return Promise.resolve(sha256Sync(text));
  }

  /* ------------------------------ 잠금 화면 ------------------------------ */
  function buildGate() {
    var wrap = document.createElement('div');
    wrap.id = 'pinGate';
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'true');
    wrap.setAttribute('aria-labelledby', 'pinTitle');
    wrap.innerHTML = [
      '<div class="pin-card" id="pinCard">',
      '  <div class="pin-emblem" aria-hidden="true">🐉</div>',
      '  <p class="pin-kicker">합동 비서실 · 대표 전용</p>',
      '  <h1 id="pinTitle">대표님 확인</h1>',
      '  <p class="pin-sub">대표님만 들어올 수 있는 비서실이에요.<br>4자리 PIN을 입력해 주세요.</p>',
      '  <form class="pin-form" id="pinForm" autocomplete="off" novalidate>',
      '    <label class="sr-only" for="pinInput">4자리 PIN</label>',
      '    <input id="pinInput" class="pin-input" type="password" inputmode="numeric" pattern="[0-9]*"',
      '           maxlength="4" autocomplete="off" autocapitalize="off" spellcheck="false"',
      '           enterkeyhint="go" placeholder="••••" aria-describedby="pinMsg">',
      '    <button class="pin-submit" id="pinSubmit" type="submit">입장</button>',
      '  </form>',
      '  <p class="pin-msg" id="pinMsg" role="status" aria-live="polite"></p>',
      '  <p class="pin-foot">PIN을 잊으셨다면 파니 실장에게 말씀해 주세요.</p>',
      '</div>'
    ].join('\n');
    return wrap;
  }

  function showGate() {
    injectStyle();
    root.classList.add('pin-locked');
    root.classList.remove('pin-open');
    if (!gateEl) {
      gateEl = buildGate();
      (document.body || root).appendChild(gateEl);
      bindGate();
    }
    gateEl.classList.remove('is-leaving');
    gateEl.hidden = false;
    setTimeout(function () {
      var input = document.getElementById('pinInput');
      if (input && !authed) input.focus();
    }, 60);
  }

  function hideGate() {
    if (!gateEl) return;
    gateEl.classList.add('is-leaving');
    var el = gateEl;
    setTimeout(function () {
      if (el && el.parentNode) el.parentNode.removeChild(el);
    }, 300);
    gateEl = null;
  }

  function shake(msg) {
    var card = document.getElementById('pinCard');
    var msgEl = document.getElementById('pinMsg');
    var input = document.getElementById('pinInput');
    if (msgEl) { msgEl.textContent = msg; msgEl.classList.remove('is-ok'); }
    if (card) {
      card.classList.remove('is-shake');
      void card.offsetWidth;
      card.classList.add('is-shake');
    }
    if (input) {
      input.value = '';
      input.focus();
    }
  }

  function unlock() {
    authed = true;
    writeAuth();
    root.classList.remove('pin-locked');
    root.classList.add('pin-open');
    hideGate();
    var pending = callbacks.slice();
    callbacks.length = 0;
    pending.forEach(function (fn) {
      try { fn(); } catch (e) { console.warn('[PIN] 시작 처리 실패:', e); }
    });
    try {
      document.dispatchEvent(new CustomEvent('pickle:unlock'));
    } catch (e) { /* 무시 */ }
  }

  function verify(value) {
    if (busy) return;
    if (!/^\d{4}$/.test(value)) {
      shake('숫자 4자리를 입력해 주세요.');
      return;
    }
    busy = true;
    var btn = document.getElementById('pinSubmit');
    var msgEl = document.getElementById('pinMsg');
    if (btn) btn.disabled = true;
    if (msgEl) { msgEl.textContent = '확인하는 중…'; msgEl.classList.remove('is-ok'); }

    sha256Hex(PIN_SALT + value).then(function (hash) {
      busy = false;
      if (btn) btn.disabled = false;
      if (hash === PIN_HASH) {
        if (msgEl) { msgEl.textContent = '확인됐어요. 들어가실게요.'; msgEl.classList.add('is-ok'); }
        unlock();
      } else {
        shake('PIN이 맞지 않아요. 다시 입력해 주세요.');
      }
    });
  }

  function bindGate() {
    var form = document.getElementById('pinForm');
    var input = document.getElementById('pinInput');
    if (form) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        verify(input ? input.value : '');
      });
    }
    if (input) {
      input.addEventListener('input', function () {
        var digits = input.value.replace(/\D/g, '').slice(0, 4);
        if (digits !== input.value) input.value = digits;
        if (digits.length === 4) verify(digits);
      });
    }
  }

  /* ------------------------------ 바깥 API ------------------------------ */
  window.PickleGate = {
    authed: function () { return authed; },
    key: AUTH_KEY,
    onUnlock: function (fn) {
      if (typeof fn !== 'function') return;
      if (authed) { fn(); return; }
      callbacks.push(fn);
    },
    lock: function () {
      clearAuth();
      authed = false;
      try { location.reload(); } catch (e) { showGate(); }
    }
  };

  /* 헤더의 잠금 버튼 (두 페이지 공통) */
  function bindLockButtons() {
    var buttons = document.querySelectorAll('[data-pin-lock]');
    for (var i = 0; i < buttons.length; i++) {
      if (buttons[i].dataset.pinLockBound) continue;
      buttons[i].dataset.pinLockBound = '1';
      buttons[i].addEventListener('click', function (e) {
        e.preventDefault();
        window.PickleGate.lock();
      });
    }
  }

  /* ------------------------------ 시작 ------------------------------ */
  try {
    injectStyle();
    if (!authed) {
      showGate();
    } else {
      root.classList.remove('pin-locked');
      root.classList.add('pin-open');
    }

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', bindLockButtons);
    } else {
      bindLockButtons();
    }
  } catch (err) {
    /* 잠금 화면을 그리지 못해 화면이 비는 것보다는, 열어 두고 사이트를 쓴다 */
    console.warn('[PIN] 잠금 화면을 그리지 못했습니다:', err);
    authed = true;
    root.classList.remove('pin-locked');
    root.classList.add('pin-open');
    var pending = callbacks.slice();
    callbacks.length = 0;
    pending.forEach(function (fn) {
      try { fn(); } catch (e) { /* 무시 */ }
    });
  }
})();
