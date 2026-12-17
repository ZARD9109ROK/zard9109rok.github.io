/* =====================================================================
   합동 비서실 · 비서 파트 공용 모듈 (assistants.js)
   ---------------------------------------------------------------------
   · 조직: 대표(종원) → 총괄 실장 파니 → 제미나이·그록 파트 + 영업 퍼니 + 통합 대시보드 포니
     (2026-12-15: 대표님 부계정 피클 퍼니(@peoni1)가 파트 3 · 영업으로 합류)
     (2026-12-17: 태블릿 부부계정 피클 포니(@poni98)가 파트 4 · 통합 대시보드로 합류)
   · 오피스(index.html)와 대시보드(dashboard/)가 함께 쓴다.

   [지켜야 할 것]
   · 이 저장소는 public 이다. 어떤 API 키도 코드·커밋·JSON 에 넣지 않는다.
   · 키는 사용자가 이 화면에서 직접 넣고, 브라우저 localStorage 에만 둔다.
     (Firebase·GitHub 로 절대 보내지 않는다. 서버 쪽 키는 서버에서만 쓴다.)
   · 키가 없으면 요청은 실장(파니)에게 넘겨 office/chat 으로 보낸다.
   ===================================================================== */
(function () {
  'use strict';

  /* ------------------------------ 저장 키 ------------------------------ */
  var K = {
    gemini: 'pickleOffice.api.gemini.v1',
    groq: 'pickleOffice.api.groq.v1',
    models: 'pickleOffice.api.model.v1',
    thread: 'pickleOffice.assist.v1'
  };

  /* ------------------------------ 조직 정의 ------------------------------ */
  var ORG = {
    ceo: {
      id: 'ceo', name: '종원 대표', role: '대표', glyph: '👑', color: '#e9b96a',
      duty: '동양용 청룡 · 비서실의 주인'
    },
    chief: {
      id: 'chief', name: '파니', role: '총괄 실장', glyph: 'ㅍ', color: '#7ec45a',
      duty: '지시를 네 파트에 나눕니다',
      route: 'office'
    },
    parts: [
      {
        id: 'gemini', name: '제미나이', role: '파트 1 비서', glyph: 'ㅈ', color: '#8fbfe8',
        duty: '문서·자료 분석 · 코드 작성', provider: 'gemini'
      },
      {
        id: 'grok', name: '그록', role: '파트 2 비서', glyph: 'ㄱ', color: '#f0b95a',
        duty: '초고속 정리·요약 · 음성 처리', provider: 'groq'
      },
      {
        id: 'peoni', name: '퍼니', role: '파트 3 · 영업', glyph: '푸', color: '#b487e8',
        duty: '영업·대외 연락 · 부계정 피클(@peoni1)', route: 'peoni',
        handle: '@peoni1'
      },
      {
        id: 'poni', name: '포니', role: '파트 4 · 통합 대시보드', glyph: '포', color: '#e58fb8',
        duty: '통합 대시보드 · 태블릿 계정 피클(@poni98)', route: 'poni',
        handle: '@poni98'
      }
    ]
  };

  /* 다른 계정의 피클(파트 3·4) — API 키로 부르지 않고 오피스 채팅으로 지시를 넘긴다.
     그 계정에서 피클이 직접 확인해 같은 채팅에 답을 올린다. */
  var PEER = {
    peoni: { where: '대표님 부계정(@peoni1)', userId: 'peoni', stageId: 'part-peoni' },
    poni: { where: '태블릿 부부계정(@poni98)', userId: 'poni', stageId: 'part-poni' }
  };

  /* 지시 대상 id — 실장 + 모든 파트 (대화 기록도 이 목록으로 관리한다) */
  var TARGET_IDS = ['chief'].concat(ORG.parts.map(function (p) { return p.id; }));
  function isTarget(id) { return TARGET_IDS.indexOf(id) >= 0; }
  function partById(id) {
    return ORG.parts.filter(function (p) { return p.id === id; })[0] || null;
  }
  function isPeer(node) {
    return !!(node && node.route && Object.prototype.hasOwnProperty.call(PEER, node.route));
  }
  function peerInfo(node) { return isPeer(node) ? PEER[node.route] : null; }

  /* ------------------------------ 제공자 정의 ------------------------------ */
  var PROVIDERS = {
    gemini: {
      id: 'gemini',
      label: '제미나이',
      part: '파트 1 · 문서·자료 분석·코드',
      defaultModel: 'gemini-3.5-flash',
      keyUrl: 'https://aistudio.google.com/apikey',
      keyHint: 'Google AI Studio에서 발급한 Gemini API 키',
      system: [
        '당신은 종원 대표의 합동 비서실에서 일하는 「제미나이 파트」 비서입니다.',
        '맡은 일: 문서·자료 분석, 긴 글 요약, 비교 정리, 코드 작성과 검토.',
        '말투: 한국어 존댓말. 결론을 첫 줄에 두고 그다음 근거를 짧게 붙입니다.',
        '모르는 것은 추측하지 말고 모른다고 밝힙니다.',
        '답은 화면에서 읽기 쉽게 짧은 문단과 목록으로 정리하고, 이모지는 꼭 필요할 때만 씁니다.'
      ].join(' ')
    },
    groq: {
      id: 'groq',
      label: '그록',
      part: '파트 2 · 초고속 정리·요약·음성',
      defaultModel: 'qwen/qwen3.8-27b',
      keyUrl: 'https://console.groq.com/keys',
      keyHint: 'Groq Console에서 발급한 API 키',
      system: [
        '당신은 종원 대표의 합동 비서실에서 일하는 「그록 파트」 비서입니다.',
        '맡은 일: 초고속 정리·요약, 핵심 뽑기, 음성 전사문 다듬기.',
        '말투: 한국어 존댓말. 아주 짧게, 3~6줄 안에서 핵심만 답합니다.',
        '서론과 인사말은 생략하고 바로 결론부터 씁니다. 이모지는 쓰지 않습니다.'
      ].join(' ')
    }
  };

  /* ------------------------------ 작은 도구 ------------------------------ */
  function lsGet(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }
  function lsSet(k, v) { try { localStorage.setItem(k, String(v)); return true; } catch (e) { return false; } }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) { /* 무시 */ } }

  function getKey(provider) { return (lsGet(K[provider]) || '').trim(); }
  function setKey(provider, value) { return lsSet(K[provider], String(value || '').trim()); }
  function clearKey(provider) { lsDel(K[provider]); }
  function hasKey(provider) { return !!getKey(provider); }

  function readModels() {
    try {
      var raw = lsGet(K.models);
      var obj = raw ? JSON.parse(raw) : {};
      return obj && typeof obj === 'object' ? obj : {};
    } catch (e) { return {}; }
  }
  function getModel(provider) {
    var saved = readModels()[provider];
    return (saved && String(saved).trim()) || PROVIDERS[provider].defaultModel;
  }
  function setModel(provider, value) {
    var all = readModels();
    var v = String(value || '').trim();
    if (v) all[provider] = v; else delete all[provider];
    return lsSet(K.models, JSON.stringify(all));
  }

  function maskKey(value) {
    var v = String(value || '');
    if (!v) return '';
    if (v.length <= 8) return '••••';
    return '••••••' + v.slice(-4);
  }

  /* ------------------------------ 대화 기록 ------------------------------ */
  function readThreads() {
    try {
      var raw = lsGet(K.thread);
      var obj = raw ? JSON.parse(raw) : {};
      if (!obj || typeof obj !== 'object') obj = {};
      TARGET_IDS.forEach(function (id) { if (!Array.isArray(obj[id])) obj[id] = []; });
      return obj;
    } catch (e) { return { chief: [], gemini: [], grok: [], peoni: [], poni: [] }; }
  }
  function saveThreads(threads) {
    TARGET_IDS.forEach(function (id) {
      if (threads[id] && threads[id].length > 40) threads[id] = threads[id].slice(-40);
    });
    if (lsSet(K.thread, JSON.stringify(threads))) return;
    // 사진이 쌓여 저장 공간이 부족하면 오래된 메시지의 사진·영상 썸네일부터 지우고 다시 시도한다
    TARGET_IDS.forEach(function (id) {
      (threads[id] || []).forEach(function (m) {
        if (!m) return;
        if (m.images) delete m.images;
        if (Array.isArray(m.videos)) {
          m.videos.forEach(function (v) { if (v && v.poster) delete v.poster; });
        }
      });
    });
    lsSet(K.thread, JSON.stringify(threads));
  }
  function getThread(target) { return readThreads()[target] || []; }
  function appendThread(target, msg) {
    var threads = readThreads();
    if (!threads[target]) threads[target] = [];
    threads[target].push(msg);
    saveThreads(threads);
    return threads[target];
  }
  function clearThread(target) {
    var threads = readThreads();
    threads[target] = [];
    saveThreads(threads);
  }
  function hasThreadMessage(target, id) {
    if (!id) return true;
    return getThread(target).some(function (m) { return m.id === id; });
  }

  /* ------------------------------ 오류 문구 ------------------------------ */
  function httpMessage(status, serverMessage) {
    var text;
    if (status === 400 || status === 401 || status === 403) {
      text = '키가 올바르지 않거나 이 모델을 쓸 수 없어요. 설정에서 키와 모델명을 확인해 주세요.';
    } else if (status === 404) {
      text = '모델 이름을 찾지 못했어요. 설정에서 모델명을 확인해 주세요.';
    } else if (status === 429) {
      text = '사용 한도를 넘었어요. 잠시 뒤에 다시 시도해 주세요.';
    } else if (status >= 500) {
      text = '제공자 서버에 문제가 있어요. 잠시 뒤에 다시 시도해 주세요.';
    } else {
      text = '요청을 처리하지 못했어요. (HTTP ' + status + ')';
    }
    var err = new Error(text);
    err.detail = serverMessage ? String(serverMessage).slice(0, 240) : '';
    err.status = status;
    return err;
  }

  function readJson(resp) {
    return resp.text().then(function (raw) {
      var data = {};
      try { data = raw ? JSON.parse(raw) : {}; } catch (e) { data = {}; }
      if (!resp.ok) {
        var msg = (data && data.error && (data.error.message || data.error)) || (typeof data === 'string' ? '' : raw);
        throw httpMessage(resp.status, msg);
      }
      return data;
    });
  }

  function networkError(e) {
    if (e && e.name === 'AbortError') return new Error('응답이 너무 늦어요. 잠시 뒤에 다시 시도해 주세요.');
    var err = new Error('브라우저에서 API로 연결하지 못했어요. 네트워크를 확인해 주세요.');
    err.detail = (e && e.message) || '';
    return err;
  }

  /* ------------------------------ 호출 ------------------------------ */
  /* data URL 사진 → Gemini inline_data 파트 (제미나이가 실제로 보고 답한다) */
  function inlineImageParts(images) {
    var out = [];
    (images || []).forEach(function (src) {
      if (typeof src !== 'string') return;
      var m = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i.exec(src);
      if (!m) return;
      out.push({ inline_data: { mime_type: m[1].toLowerCase(), data: m[2] } });
    });
    return out.slice(0, 3);
  }

  /* 첨부한 동영상 → Gemini inline_data 파트 (한 번에 하나)
     Gemini 는 inline_data 로 mp4·mov·webm 등 영상을 직접 볼 수 있다. */
  function inlineVideoParts(videos) {
    var out = [];
    (videos || []).forEach(function (v) {
      if (!v) return;
      var mime = 'video/mp4';
      var data = '';
      if (typeof v === 'string') {
        var m = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,(.+)$/i.exec(v);
        if (m) { mime = m[1].toLowerCase(); data = m[2]; }
      } else {
        mime = String(v.mime || 'video/mp4').toLowerCase();
        var mm = /^data:([^;]+);base64,(.+)$/i.exec(String(v.data || ''));
        if (mm) { mime = mm[1].toLowerCase(); data = mm[2]; }
      }
      if (mime === 'video/quicktime') mime = 'video/mov';
      if (mime === 'video/x-m4v' || mime === 'video/m4v') mime = 'video/mp4';
      if (!data) return;
      out.push({ inline_data: { mime_type: mime, data: data } });
    });
    return out.slice(0, 1);
  }

  function geminiPrompt(text, images, videos) {
    if (text) return text;
    if (videos && videos.length && images && images.length) return '첨부한 사진과 동영상을 보고 알려 주세요.';
    if (videos && videos.length) return '첨부한 동영상을 보고 알려 주세요.';
    return '첨부한 사진을 보고 알려 주세요.';
  }

  function geminiRequest(model, key, text, maxTokens, system, signal, images, videos) {
    var url = 'https://generativelanguage.googleapis.com/v1beta/models/' +
      encodeURIComponent(model) + ':generateContent';
    var userParts = [{ text: geminiPrompt(text, images, videos) }];
    inlineImageParts(images).forEach(function (p) { userParts.push(p); });
    inlineVideoParts(videos).forEach(function (p) { userParts.push(p); });
    var body = {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: userParts }],
      generationConfig: { temperature: 0.6, maxOutputTokens: maxTokens }
    };
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify(body),
      signal: signal
    }).then(readJson).then(function (data) {
      var cand = data && data.candidates && data.candidates[0];
      var parts = (cand && cand.content && cand.content.parts) || [];
      var out = parts.filter(function (p) {
        return p && typeof p.text === 'string' && !p.thought;
      }).map(function (p) { return p.text; }).join('').trim();
      if (!out) {
        var block = data && data.promptFeedback && data.promptFeedback.blockReason;
        if (block) throw new Error('답을 만들지 못했어요. (차단 사유: ' + block + ')');
        if (cand && cand.finishReason === 'MAX_TOKENS') {
          throw new Error('답이 길어 잘렸어요. 조금 더 짧게 나눠 물어봐 주세요.');
        }
        throw new Error('빈 응답이 왔어요. 다시 시도해 주세요.');
      }
      return { text: out, model: model };
    });
  }

  function callGemini(model, key, text, maxTokens, system, signal, images, videos) {
    return geminiRequest(model, key, text, maxTokens, system, signal, images, videos).catch(function (err) {
      /* 영상이 너무 크거나 형식이 맞지 않아 거절당하면, 사진·글만으로 한 번 더 시도한다.
         (이때는 답에 영상은 보지 못했다고 밝히도록 알려 준다) */
      var tooBig = err && (err.status === 400 || err.status === 413 || err.status === 500);
      if (videos && videos.length && tooBig) {
        var note = '\n\n[방금 첨부한 동영상은 용량·형식 문제로 함께 전하지 못했습니다. 영상 내용은 확인하지 못했다는 점을 답에 짧게 밝혀 주세요.]';
        return geminiRequest(model, key, String(text || '') + note, maxTokens, system, signal, images, []).then(function (res) {
          res.note = 'video-skipped';
          return res;
        });
      }
      throw err;
    });
  }

  function callGroq(model, key, text, maxTokens, system, signal, images, videos) {
    var note = '';
    if (images && images.length) {
      note = '[사진 ' + images.length + '장이 함께 첨부되었습니다. 이 모델은 이미지를 직접 볼 수 없으니, ' +
        '사진 내용은 확인하지 못한다는 점을 자연스럽게 알리고 글로 답할 수 있는 부분만 답해 주세요.]';
    }
    if (videos && videos.length) {
      note += (note ? ' ' : '') + '[동영상 ' + videos.length + '개도 첨부되었지만 이 모델은 동영상을 볼 수 없으니, ' +
        '영상은 확인하지 못한다는 점을 짧게 알려 주세요.]';
    }
    var userText = text ? (text + (note ? '\n\n' + note : '')) : note;
    var body = {
      model: model,
      temperature: 0.5,
      max_tokens: maxTokens,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: userText }
      ]
    };
    return fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key },
      body: JSON.stringify(body),
      signal: signal
    }).then(readJson).then(function (data) {
      var choice = data && data.choices && data.choices[0];
      var out = ((choice && choice.message && choice.message.content) || '').trim();
      if (!out) throw new Error('빈 응답이 왔어요. 다시 시도해 주세요.');
      return { text: out, model: model };
    });
  }

  /**
   * 파트에 직접 물어본다. 키가 없으면 거부한다(호출부에서 실장 경유로 보낸다).
   * @returns Promise<{text, model, elapsed}>
   */
  function ask(provider, text, opts) {
    opts = opts || {};
    var p = PROVIDERS[provider];
    if (!p) return Promise.reject(new Error('알 수 없는 파트예요.'));
    var key = getKey(provider);
    if (!key) return Promise.reject(new Error('API 키가 없어요. 키를 넣으면 브라우저에서 바로 호출할 수 있어요.'));

    var model = opts.model || getModel(provider);
    var maxTokens = opts.maxTokens || 1400;
    var started = Date.now();
    var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var limitMs = (opts.videos && opts.videos.length) ? 90000 : 60000;
    var timer = ctrl ? setTimeout(function () { try { ctrl.abort(); } catch (e) { /* 무시 */ } }, limitMs) : null;
    var signal = ctrl ? ctrl.signal : undefined;

    var run = provider === 'gemini'
      ? callGemini(model, key, text, maxTokens, p.system, signal, opts.images, opts.videos)
      : callGroq(model, key, text, maxTokens, p.system, signal, opts.images, opts.videos);

    return run.then(function (res) {
      if (timer) clearTimeout(timer);
      res.elapsed = Date.now() - started;
      return res;
    }, function (err) {
      if (timer) clearTimeout(timer);
      // 응답 없이 끊긴 경우(TypeError)와 시간 초과만 안내 문구로 바꾸고,
      // 서버가 준 오류(HTTP 상태·차단 사유)는 그대로 전합니다.
      if (err && err.name === 'AbortError') {
        throw new Error('응답이 너무 늦어요. 잡시 뒤에 다시 시도해 주세요.');
      }
      if (err && err.name === 'TypeError') throw networkError(err);
      throw err;
    });
  }

  /** 설정 화면의 '연결 테스트' — 아주 짧은 요청 한 번 */
  function test(provider) {
    return ask(provider, '연결 확인 중입니다. "연결됐어요"라고만 답해 주세요.', { maxTokens: 600 });
  }

  /* ------------------------------ 실장 경유 문구 ------------------------------ */
  function prefixFor(target) {
    var part = partById(target);
    if (isPeer(part)) return '[' + part.name + '] ';
    if (part) return '[' + part.name + ' 파트] ';
    if (target === 'chief') return '[파니 실장] ';
    return '';
  }

  function routeLabel(part) {
    if (isPeer(part)) return '다른 계정에서 직접 확인';
    if (!part.provider && part.route === 'office') return '채팅으로 전달 · 10분 주기 확인';
    if (!part.provider) return '';
    if (hasKey(part.provider)) return '직접 호출 · ' + getModel(part.provider);
    return '실장 경유 · 키 없음';
  }

  /* ------------------------------ 조직도 그리기 ------------------------------ */
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function nodeEl(node, opts) {
    opts = opts || {};
    var clickable = typeof opts.onPick === 'function';
    var n = clickable ? el('button', 'org-node') : el('div', 'org-node is-static');
    if (clickable) {
      n.type = 'button';
      n.dataset.target = node.id;
      n.addEventListener('click', function () { opts.onPick(node.id); });
      n.setAttribute('aria-label', node.name + ' ' + node.role + ' — 지시하기');
    }
    n.style.setProperty('--org-c', node.color || '#7ec45a');
    if (node.id === 'ceo') n.classList.add('org-node--ceo');
    if (node.id === 'chief') n.classList.add('org-node--chief');
    if (node.provider || isPeer(node)) n.classList.add('org-node--part');
    if (node.route === 'peoni') n.classList.add('org-node--peoni');
    if (node.route === 'poni') n.classList.add('org-node--poni');

    var av = el('span', 'org-av', node.glyph || 'ㅍ');
    av.setAttribute('aria-hidden', 'true');
    n.appendChild(av);

    var body = el('span', 'org-body');
    var name = el('span', 'org-name');
    name.appendChild(el('strong', null, node.name));
    name.appendChild(el('em', null, node.role));
    body.appendChild(name);
    body.appendChild(el('span', 'org-duty', node.duty || ''));

    if (node.provider || node.route === 'office' || isPeer(node)) {
      var meta = el('span', 'org-meta');
      var on = node.provider ? hasKey(node.provider) : true;
      meta.appendChild(el('i', 'org-dot' + (on ? ' is-on' : '')));
      meta.appendChild(el('span', null, routeLabel(node)));
      body.appendChild(meta);
    }
    n.appendChild(body);

    if (clickable) {
      var go = el('span', 'org-go', '지시');
      go.setAttribute('aria-hidden', 'true');
      n.appendChild(go);
    }
    return n;
  }

  function arrowEl() {
    var a = el('span', 'org-arrow', '→');
    a.setAttribute('aria-hidden', 'true');
    return a;
  }

  /**
   * 조직도를 container 안에 그린다.
   * @param {HTMLElement} container
   * @param {(target:string)=>void} onPick  대상(chief|gemini|grok|peoni|poni)을 골랐을 때
   */
  function renderOrg(container, onPick) {
    if (!container) return;
    container.textContent = '';
    var lane = el('div', 'org-lane');
    var opts = { onPick: typeof onPick === 'function' ? onPick : null };

    lane.appendChild(nodeEl(ORG.ceo, {}));
    lane.appendChild(arrowEl());
    lane.appendChild(nodeEl(ORG.chief, opts));
    lane.appendChild(arrowEl());

    var parts = el('div', 'org-parts');
    ORG.parts.forEach(function (p) { parts.appendChild(nodeEl(p, opts)); });
    lane.appendChild(parts);

    container.appendChild(lane);
  }

  /* ------------------------------ 키 설정 창 ------------------------------ */
  var modalEl = null;

  function sectionFor(provider) {
    var p = PROVIDERS[provider];
    var block = el('div', 'key-block');
    block.dataset.provider = provider;

    var head = el('div', 'key-block-head');
    head.appendChild(el('strong', null, p.label + ' 파트'));
    head.appendChild(el('small', null, p.part));
    block.appendChild(head);

    var keyField = el('label', 'key-field');
    keyField.appendChild(el('span', null, 'API 키'));
    var keyInput = document.createElement('input');
    keyInput.type = 'password';
    keyInput.autocomplete = 'off';
    keyInput.spellcheck = false;
    keyInput.className = 'key-input';
    keyInput.placeholder = p.keyHint;
    keyField.appendChild(keyInput);
    block.appendChild(keyField);

    var modelField = el('label', 'key-field');
    modelField.appendChild(el('span', null, '모델'));
    var modelInput = document.createElement('input');
    modelInput.type = 'text';
    modelInput.autocomplete = 'off';
    modelInput.spellcheck = false;
    modelInput.className = 'key-model';
    modelInput.placeholder = p.defaultModel;
    modelField.appendChild(modelInput);
    block.appendChild(modelField);

    var row = el('div', 'key-row');
    var save = el('button', 'btn btn-primary', '저장');
    save.type = 'button';
    var testBtn = el('button', 'btn btn-ghost', '연결 테스트');
    testBtn.type = 'button';
    var clear = el('button', 'btn btn-ghost', '지우기');
    clear.type = 'button';
    row.appendChild(save);
    row.appendChild(testBtn);
    row.appendChild(clear);
    block.appendChild(row);

    var status = el('p', 'key-status');
    status.setAttribute('role', 'status');
    block.appendChild(status);

    var hint = el('p', 'key-hint');
    var link = el('a', null, '키 발급받기 ↗');
    link.href = p.keyUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    hint.appendChild(link);
    hint.appendChild(el('span', null, ' · 키는 이 브라우저에만 저장되고 GitHub·Firebase로는 전송되지 않아요.'));
    block.appendChild(hint);

    function syncFields() {
      keyInput.value = '';
      var current = getKey(provider);
      keyInput.placeholder = current ? ('저장됨 ' + maskKey(current) + ' · 바꾸려면 새 키를 넣으세요') : p.keyHint;
      modelInput.value = getModel(provider);
      clear.disabled = !current;
      return current;
    }

    function refresh() {
      var current = syncFields();
      status.className = 'key-status';
      status.textContent = current ? '키가 저장돼 있어요.' : '키가 없어 지금은 실장(파니)이 처리합니다.';
    }

    save.addEventListener('click', function () {
      var value = keyInput.value.trim();
      var model = modelInput.value.trim();
      if (model) setModel(provider, model); else setModel(provider, '');
      if (value) {
        if (!setKey(provider, value)) {
          status.className = 'key-status is-bad';
          status.textContent = '이 브라우저에 저장하지 못했어요. 시크릿 모드인지 확인해 주세요.';
          return;
        }
        status.className = 'key-status is-ok';
        status.textContent = '키를 저장했어요. 이제 ' + p.label + ' 파트에 바로 물어볼 수 있어요.';
      } else {
        status.className = 'key-status is-ok';
        status.textContent = '모델 이름을 저장했어요.';
      }
      refresh();
      try { window.dispatchEvent(new CustomEvent('pickleassist:change')); } catch (e) { /* 무시 */ }
    });

    clear.addEventListener('click', function () {
      clearKey(provider);
      status.className = 'key-status';
      status.textContent = '키를 지웠어요. 지시하면 실장이 처리합니다.';
      refresh();
      try { window.dispatchEvent(new CustomEvent('pickleassist:change')); } catch (e) { /* 무시 */ }
    });

    testBtn.addEventListener('click', function () {
      var typed = keyInput.value.trim();
      if (typed) setKey(provider, typed);
      if (!hasKey(provider)) {
        status.className = 'key-status is-bad';
        status.textContent = '먼저 키를 넣어 주세요.';
        return;
      }
      testBtn.disabled = true;
      status.className = 'key-status';
      status.textContent = '연결을 확인하는 중…';
      test(provider).then(function (res) {
        status.className = 'key-status is-ok';
        status.textContent = '연결됐어요 · ' + res.model + ' · ' + Math.round(res.elapsed / 100) / 10 + '초';
        refresh();
      }, function (err) {
        status.className = 'key-status is-bad';
        status.textContent = err.message + (err.detail ? ' (' + err.detail + ')' : '');
      }).then(function () {
        testBtn.disabled = false;
        if (!keyInput.value.trim()) syncFields();
        try { window.dispatchEvent(new CustomEvent('pickleassist:change')); } catch (e) { /* 무시 */ }
      });
    });

    refresh();
    block.refresh = refresh;
    return block;
  }

  function openSettings() {
    if (!modalEl) {
      modalEl = el('div', 'modal');
      modalEl.id = 'apiKeysModal';
      modalEl.hidden = true;
      var dialog = el('div', 'dialog dialog-wide');
      dialog.setAttribute('role', 'dialog');
      dialog.setAttribute('aria-modal', 'true');
      dialog.setAttribute('aria-labelledby', 'apiKeysTitle');

      var head = el('div', 'dialog-head');
      var h2 = el('h2', null, 'API 키 설정');
      h2.id = 'apiKeysTitle';
      head.appendChild(h2);
      head.appendChild(el('p', null, '제미나이·그록 파트에 브라우저에서 바로 물어보려면 각 서비스의 키가 필요해요. 영업 퍼니(@peoni1)·통합 대시보드 포니(@poni98)는 다른 계정의 피클이라 키 없이 오피스 채팅으로 전달됩니다.'));
      dialog.appendChild(head);

      var note = el('p', 'key-note');
      note.appendChild(el('strong', null, '키는 이 브라우저(localStorage)에만 저장됩니다.'));
      note.appendChild(document.createTextNode(' GitHub 저장소와 Firebase에는 올라가지 않고, 키가 없으면 지시는 실장(파니)이 처리합니다.'));
      dialog.appendChild(note);

      dialog.appendChild(sectionFor('gemini'));
      dialog.appendChild(sectionFor('groq'));

      var foot = el('div', 'dialog-foot');
      var close = el('button', 'btn btn-primary', '닫기');
      close.type = 'button';
      close.addEventListener('click', function () { modalEl.hidden = true; });
      foot.appendChild(close);
      dialog.appendChild(foot);

      modalEl.appendChild(dialog);
      modalEl.addEventListener('click', function (e) {
        if (e.target === modalEl) modalEl.hidden = true;
      });
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && modalEl && !modalEl.hidden) modalEl.hidden = true;
      });
      document.body.appendChild(modalEl);
    } else {
      // 저장값이 바뀌었을 수 있으니 열 때마다 각 칸을 다시 읽는다
      Array.prototype.forEach.call(modalEl.querySelectorAll('.key-block'), function (b) {
        if (b.refresh) b.refresh();
      });
    }
    modalEl.hidden = false;
    var first = modalEl.querySelector('.key-input');
    if (first) setTimeout(function () { first.focus(); }, 60);
  }

  /* ------------------------------ 내보내기 ------------------------------ */
  window.PickleAssist = {
    ORG: ORG,
    PROVIDERS: PROVIDERS,
    getKey: getKey,
    setKey: setKey,
    clearKey: clearKey,
    hasKey: hasKey,
    maskKey: maskKey,
    getModel: getModel,
    setModel: setModel,
    ask: ask,
    test: test,
    prefixFor: prefixFor,
    routeLabel: routeLabel,
    isTarget: isTarget,
    partById: partById,
    isPeer: isPeer,
    peerInfo: peerInfo,
    TARGET_IDS: TARGET_IDS,
    getThread: getThread,
    appendThread: appendThread,
    clearThread: clearThread,
    hasThreadMessage: hasThreadMessage,
    renderOrg: renderOrg,
    openSettings: openSettings
  };
})();
