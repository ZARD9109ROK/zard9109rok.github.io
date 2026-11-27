/* =====================================================================
   office-art.js — 합동 비서실 픽셀 아트 렌더러
   순수 캔버스 fillRect 만 사용하는 픽셀 드로잉 모듈.
   (앱에서 <script> 로 불러오면 window.OfficeArt 로 노출됩니다)
   ===================================================================== */
(function (global) {
  'use strict';

  const W = 384;   // 논리 픽셀 폭
  const H = 232;   // 논리 픽셀 높이

  /* ------------------------------- 팔레트 ------------------------------- */
  const C = {
    outside: '#141a29',
    outsideDot: '#1e263a',
    outline: '#3a2a25',
    outlineSoft: '#5a443a',
    wall: '#f3e3c7',
    wallTop: '#fdf1d8',
    wallShade: '#e4cfa9',
    trim: '#d8bd94',
    trimDark: '#b8976c',

    woodFloor: '#e7c8a0',
    woodFloorAlt: '#ddba90',
    woodLine: '#c79f72',
    workFloor: '#cdc1ab',
    workFloorAlt: '#c3b69f',
    workLine: '#b0a28a',
    loungeFloor: '#e9cda6',
    corridorFloor: '#d2b890',
    corridorAlt: '#c9ae84',
    corridorLine: '#b89a6d',

    wood: '#a26b44',
    woodDark: '#7a4c2d',
    woodLight: '#c88f5f',
    woodEdge: '#8a5735',

    teal: '#4f9a8b',
    tealDark: '#37756a',
    tealLight: '#79bfae',
    navy: '#4d5c7c',
    navyDark: '#384560',
    green: '#5cb05c',
    greenDark: '#3b7d42',
    greenLight: '#8fd07f',
    pot: '#c4693f',
    potDark: '#9a4d2c',

    white: '#fdf8ec',
    paper: '#f7efdb',
    ink: '#4a4038',
    pink: '#e98b9b',
    yellow: '#f3cd6c',
    blue: '#82b3d9',
    cream: '#fff6df',
    screen: '#2b3f63',
    screenGlow: '#8fe3f2',
    metal: '#b9bcc4',
    metalDark: '#8d919b'
  };

  /* ----------------------------- 기본 헬퍼 ----------------------------- */
  function px(ctx, x, y, w, h, color) {
    if (w <= 0 || h <= 0) return;
    const x0 = Math.round(x), y0 = Math.round(y);
    const x1 = Math.round(x + w), y1 = Math.round(y + h);
    ctx.fillStyle = color;
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
  }

  function shadow(ctx, x, y, w, h, a) {
    px(ctx, x, y, w, h, 'rgba(46,30,22,' + (a == null ? 0.16 : a) + ')');
  }

  function hexToRgb(hex) {
    let h = hex.replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    const n = parseInt(h, 16);
    return [n >> 16 & 255, n >> 8 & 255, n & 255];
  }

  function shade(hex, amt) {
    const c = hexToRgb(hex).map(function (v) {
      const n = amt >= 0 ? v + (255 - v) * amt : v * (1 + amt);
      return Math.max(0, Math.min(255, Math.round(n)));
    });
    return 'rgb(' + c[0] + ',' + c[1] + ',' + c[2] + ')';
  }

  /* ------------------------------ 건물 구조 ------------------------------ */
  const BUILDING = { x: 4, y: 10, w: 376, h: 214 };
  const FLOOR_TOP = 58;
  const ROOM_BOTTOM = 144;
  const CORRIDOR_TOP = 150;
  const CORRIDOR_BOTTOM = 216;

  const ROOMS = [
    { id: 'meeting', name: '회의실', emoji: '🗣️', x: 10, y: 10, w: 116, doorX: 68, tint: '#f0c98f' },
    { id: 'work', name: '작업실', emoji: '💻', x: 134, y: 10, w: 116, doorX: 192, tint: '#9dc4e0' },
    { id: 'lounge', name: '휴게실', emoji: '☕', x: 258, y: 10, w: 116, doorX: 316, tint: '#a9d49a' }
  ];

  function roomById(id) {
    for (let i = 0; i < ROOMS.length; i++) if (ROOMS[i].id === id) return ROOMS[i];
    return ROOMS[0];
  }

  /* --------------------------- 바닥 · 벽 그리기 --------------------------- */
  function drawBackWall(ctx, r) {
    // 벽 본체
    px(ctx, r.x, r.y, r.w, FLOOR_TOP - r.y, C.wall);
    // 천장 몰딩
    px(ctx, r.x, r.y, r.w, 4, C.trimDark);
    px(ctx, r.x, r.y + 4, r.w, 2, C.trim);
    // 벽 웃도리(하단 걸레받이)
    px(ctx, r.x, FLOOR_TOP - 7, r.w, 5, C.wallShade);
    px(ctx, r.x, FLOOR_TOP - 2, r.w, 2, C.trimDark);
    // 벽지 세로 무늬
    for (let x = r.x + 6; x < r.x + r.w - 4; x += 16) {
      px(ctx, x, r.y + 6, 1, FLOOR_TOP - r.y - 13, 'rgba(200,170,130,0.35)');
    }
    // 벽 위쪽 밝은 띠
    px(ctx, r.x, r.y + 6, r.w, 3, 'rgba(255,250,235,0.55)');
  }

  function drawWoodFloor(ctx, r) {
    px(ctx, r.x, FLOOR_TOP, r.w, ROOM_BOTTOM - FLOOR_TOP, C.woodFloor);
    // 마루 널
    let row = 0;
    for (let y = FLOOR_TOP; y < ROOM_BOTTOM; y += 9) {
      px(ctx, r.x, y, r.w, 1, C.woodLine);
      px(ctx, r.x, y + 1, r.w, 4, row % 2 ? C.woodFloorAlt : C.woodFloor);
      px(ctx, r.x, y + 5, r.w, 1, 'rgba(255,246,225,0.35)');
      const off = row % 2 ? 22 : 0;
      for (let x = r.x + off; x < r.x + r.w; x += 44) px(ctx, x, y + 1, 1, 8, C.woodLine);
      row++;
    }
    // 벽 그림자
    px(ctx, r.x, FLOOR_TOP, r.w, 3, 'rgba(90,60,40,0.16)');
    px(ctx, r.x, FLOOR_TOP + 3, r.w, 2, 'rgba(90,60,40,0.07)');
  }

  function drawCarpet(ctx, r) {
    px(ctx, r.x, FLOOR_TOP, r.w, ROOM_BOTTOM - FLOOR_TOP, C.workFloor);
    for (let y = FLOOR_TOP; y < ROOM_BOTTOM; y += 4) {
      for (let x = r.x + ((y / 4) % 2 ? 2 : 0); x < r.x + r.w; x += 4) {
        px(ctx, x, y, 2, 2, ((x + y) / 2) % 3 === 0 ? C.workFloorAlt : 'rgba(0,0,0,0.03)');
      }
    }
    px(ctx, r.x, FLOOR_TOP, r.w, 3, 'rgba(90,70,50,0.14)');
    px(ctx, r.x, FLOOR_TOP + 3, r.w, 2, 'rgba(90,70,50,0.06)');
  }

  function drawLoungeFloor(ctx, r) {
    px(ctx, r.x, FLOOR_TOP, r.w, ROOM_BOTTOM - FLOOR_TOP, C.loungeFloor);
    for (let y = FLOOR_TOP; y < ROOM_BOTTOM; y += 12) {
      px(ctx, r.x, y, r.w, 1, 'rgba(180,140,100,0.30)');
      for (let x = r.x + (y % 24 ? 20 : 0); x < r.x + r.w; x += 40) {
        px(ctx, x, y + 1, 1, 11, 'rgba(180,140,100,0.22)');
      }
    }
    px(ctx, r.x, FLOOR_TOP, r.w, 3, 'rgba(90,60,40,0.14)');
  }

  /* --------------------------- 가구 그리기 헬퍼 --------------------------- */
  function block(ctx, x, y, w, h, base, dark, light) {
    px(ctx, x, y, w, h, base);
    px(ctx, x, y + h - 2, w, 2, dark);
    if (light) px(ctx, x + 1, y + 1, w - 2, 1, light);
    px(ctx, x, y, w, 1, C.outline);
    px(ctx, x, y + h - 1, w, 1, C.outline);
    px(ctx, x, y, 1, h, C.outline);
    px(ctx, x + w - 1, y, 1, h, C.outline);
  }

  function plant(ctx, x, y, s) {
    // x,y = 화분 아래 왼쪽
    s = s || 1;
    const pw = 10 * s, ph = 8 * s;
    shadow(ctx, x - 1, y - 1, pw + 2, 3, 0.18);
    block(ctx, x, y - ph, pw, ph, C.pot, C.potDark, '#d98455');
    px(ctx, x, y - ph - 1, pw, 1, C.trimDark);
    // 잎
    const lx = x + 1, ly = y - ph - 2;
    const leaves = [
      [0, -6, 3, 6], [5, -8, 4, 8], [-2, -3, 4, 4], [7, -4, 4, 5], [2, -10, 4, 4]
    ];
    for (let i = 0; i < leaves.length; i++) {
      const L = leaves[i];
      px(ctx, lx + L[0] * s, ly + L[1] * s, L[2] * s, L[3] * s, i % 2 ? C.greenDark : C.green);
      px(ctx, lx + L[0] * s, ly + L[1] * s, 1, L[3] * s, C.greenLight);
    }
    px(ctx, lx + 3 * s, ly - 2 * s, 2 * s, 3 * s, C.green);
  }

  function mug(ctx, x, y, color) {
    px(ctx, x, y, 4, 4, color || C.white);
    px(ctx, x, y, 4, 1, C.metal);
    px(ctx, x + 4, y + 1, 1, 2, C.metal);
    px(ctx, x + 1, y + 1, 2, 1, 'rgba(90,60,40,0.5)');
  }

  function monitor(ctx, x, y, w, h, glow) {
    // 모니터 뒷다리
    px(ctx, x + w / 2 - 3, y + h, 6, 2, C.metalDark);
    px(ctx, x + w / 2 - 5, y + h + 2, 10, 2, C.metal);
    // 베젤
    block(ctx, x, y, w, h, '#3b4252', '#2a303d', '#5a6274');
    // 화면
    px(ctx, x + 2, y + 2, w - 4, h - 5, C.screen);
    const lines = [
      [3, 3, w - 12, 1], [3, 6, w - 16, 1], [3, 9, w - 9, 1]
    ];
    for (let i = 0; i < lines.length; i++) {
      px(ctx, x + lines[i][0], y + lines[i][1], lines[i][2], lines[i][3],
        glow ? C.screenGlow : 'rgba(143,227,242,0.55)');
    }
    px(ctx, x + 2, y + h - 4, w - 4, 1, 'rgba(143,227,242,0.25)');
  }

  function backChair(ctx, x, y, color) {
    // 테이블 뒤에 놓인 의자(등받이)
    px(ctx, x + 2, y - 8, 10, 8, color);
    px(ctx, x + 3, y - 9, 8, 1, color);
    px(ctx, x + 3, y - 8, 8, 1, 'rgba(255,255,255,0.18)');
    px(ctx, x + 1, y - 8, 1, 6, C.outline);
    px(ctx, x + 12, y - 8, 1, 6, C.outline);
    px(ctx, x + 2, y - 9, 10, 1, C.outline);
  }

  function officeChair(ctx, x, y, color) {
    // x,y = 의자 아래쪽 왼쪽
    shadow(ctx, x - 1, y - 1, 16, 3, 0.18);
    px(ctx, x + 1, y - 3, 14, 2, C.outline);
    px(ctx, x + 2, y - 5, 12, 3, color || C.navy);
    px(ctx, x + 3, y - 5, 9, 1, 'rgba(255,255,255,0.15)');
    px(ctx, x + 6, y - 9, 3, 4, C.metalDark);
    px(ctx, x, y - 9, 15, 4, color || C.navy);
    px(ctx, x, y - 10, 15, 1, C.outline);
  }

  /* -------------------------------- 회의실 -------------------------------- */
  function drawMeetingRoom(ctx, r) {
    drawBackWall(ctx, r);
    drawWoodFloor(ctx, r);

    /* 벽: 화이트보드 */
    shadow(ctx, 24, 52, 58, 3, 0.20);
    px(ctx, 22, 26, 58, 26, C.metalDark);
    px(ctx, 23, 27, 56, 24, C.white);
    px(ctx, 25, 30, 22, 1, '#8fa0b8');
    px(ctx, 25, 34, 30, 1, '#8fa0b8');
    px(ctx, 25, 38, 18, 1, '#8fa0b8');
    // 막대 그래프
    px(ctx, 48, 46, 24, 1, C.ink);
    px(ctx, 50, 41, 3, 5, '#d98b6f');
    px(ctx, 55, 37, 3, 9, '#6f9fd8');
    px(ctx, 60, 33, 3, 13, '#7fb27f');
    px(ctx, 65, 39, 3, 7, '#d9c06f');
    // 보드 받침
    px(ctx, 24, 50, 54, 2, C.metal);
    px(ctx, 49, 52, 4, 3, C.metalDark);

    /* 벽: 시계 */
    px(ctx, 95, 27, 15, 15, C.trimDark);
    px(ctx, 96, 28, 13, 1, C.white);
    px(ctx, 96, 29, 13, 11, C.white);
    px(ctx, 96, 40, 13, 1, C.white);
    px(ctx, 97, 29, 11, 1, 'rgba(255,255,255,0.8)');
    px(ctx, 102, 31, 1, 6, C.ink);
    px(ctx, 103, 36, 4, 1, C.ink);
    px(ctx, 101, 29, 1, 2, C.pink);
    px(ctx, 107, 38, 1, 1, C.ink);

    /* 벽: 포스트잇 */
    shadow(ctx, 84, 33, 8, 8, 0.18);
    px(ctx, 84, 30, 8, 8, C.yellow);
    px(ctx, 85, 32, 6, 1, 'rgba(120,90,50,0.45)');
    px(ctx, 85, 34, 4, 1, 'rgba(120,90,50,0.35)');
    px(ctx, 94, 36, 7, 7, C.pink);
    px(ctx, 95, 38, 5, 1, 'rgba(120,60,70,0.45)');

    /* 천장 조명 */
    px(ctx, 30, 14, 76, 4, '#e8e2d0');
    px(ctx, 32, 18, 72, 2, 'rgba(255,245,205,0.55)');
    px(ctx, 34, 20, 68, 2, 'rgba(255,245,205,0.20)');

    /* 회의 테이블 */
    shadow(ctx, 34, 108, 72, 6, 0.20);
    // 테이블 상판
    block(ctx, 34, 84, 68, 20, C.wood, C.woodDark, C.woodLight);
    px(ctx, 36, 86, 64, 9, C.woodLight);
    px(ctx, 36, 95, 64, 1, C.wood);
    px(ctx, 36, 86, 64, 1, 'rgba(255,235,200,0.35)');
    // 테이블 다리
    px(ctx, 38, 104, 5, 10, C.woodDark);
    px(ctx, 93, 104, 5, 10, C.woodDark);
    px(ctx, 38, 104, 1, 10, C.outline);
    px(ctx, 97, 104, 1, 10, C.outline);
    // 회의 소품
    px(ctx, 44, 90, 12, 5, C.paper);
    px(ctx, 44, 90, 12, 1, C.metalDark);
    px(ctx, 46, 92, 8, 1, '#9aa4b4');
    px(ctx, 82, 89, 10, 6, C.paper);
    px(ctx, 82, 89, 10, 1, C.metalDark);
    mug(ctx, 62, 88, C.white);
    mug(ctx, 70, 90, C.pink);
    // 프로젝터·노트
    px(ctx, 58, 82, 10, 3, C.metalDark);
    px(ctx, 59, 82, 8, 1, C.metal);
    // 의자(앞)
    officeChair(ctx, 42, 122, C.navy);
    officeChair(ctx, 78, 122, C.navy);
    // 의자(양옆)
    px(ctx, 27, 92, 7, 10, C.navyDark);
    px(ctx, 27, 92, 7, 1, C.outline);
    px(ctx, 26, 100, 9, 4, C.navy);
    px(ctx, 26, 104, 9, 1, C.outline);
    px(ctx, 102, 92, 7, 10, C.navyDark);
    px(ctx, 102, 92, 7, 1, C.outline);
    px(ctx, 101, 100, 9, 4, C.navy);
    px(ctx, 101, 104, 9, 1, C.outline);

    /* 화분 */
    plant(ctx, 110, 108, 1);

    /* 바닥 러그 */
    px(ctx, 28, 116, 82, 26, 'rgba(150,92,72,0.16)');
    px(ctx, 30, 118, 78, 22, 'rgba(190,130,100,0.18)');
    px(ctx, 30, 118, 78, 1, 'rgba(255,235,210,0.25)')
    px(ctx, 30, 139, 78, 1, 'rgba(90,50,40,0.15)');

    /* 문 */
    drawDoorway(ctx, r);
  }

  /* -------------------------------- 작업실 -------------------------------- */
  function drawWorkRoom(ctx, r) {
    drawBackWall(ctx, r);
    drawCarpet(ctx, r);

    /* 벽: 책장 */
    shadow(ctx, 138, 56, 38, 3, 0.18);
    block(ctx, 138, 26, 38, 30, C.wood, C.woodDark, C.woodLight);
    for (let i = 0; i < 3; i++) {
      const sy = 30 + i * 9;
      px(ctx, 140, sy + 7, 34, 1, C.woodDark);
      const books = ['#d97b7b', '#7b9ed9', '#d9c27b', '#7bd9a8', '#b07bd9', '#d99b7b'];
      let bx = 141;
      for (let b = 0; b < 5; b++) {
        const bw = 2 + (b * 7 + i * 3) % 3;
        const bh = 5 + (b * 5 + i) % 3;
        px(ctx, bx, sy + 7 - bh, bw, bh, books[(b + i * 2) % books.length]);
        bx += bw + 1;
        if (bx > 168) break;
      }
    }
    px(ctx, 138, 26, 38, 1, C.outline);

    /* 벽: 칸반 보드 */
    shadow(ctx, 184, 52, 56, 3, 0.18);
    px(ctx, 182, 26, 58, 24, C.trimDark);
    px(ctx, 183, 27, 56, 22, C.paper);
    px(ctx, 188, 30, 12, 1, '#9aa4b4');
    const notes = [
      [187, 33, C.yellow], [201, 33, C.pink], [215, 33, C.blue],
      [187, 40, C.pink], [201, 40, C.yellow], [215, 40, C.blue]
    ];
    for (let i = 0; i < notes.length; i++) {
      px(ctx, notes[i][0], notes[i][1], 11, 6, notes[i][2]);
      px(ctx, notes[i][0] + 1, notes[i][1] + 2, 8, 1, 'rgba(90,70,50,0.45)');
      px(ctx, notes[i][0] + 1, notes[i][1] + 4, 5, 1, 'rgba(90,70,50,0.30)');
    }

    /* 책상 1 */
    drawDesk(ctx, 138, 78, 44);
    monitor(ctx, 150, 60, 26, 18, true);
    px(ctx, 148, 90, 12, 5, C.paper);           // 서류
    px(ctx, 148, 90, 12, 1, C.metalDark);
    mug(ctx, 168, 88, C.white);
    officeChair(ctx, 152, 108, C.navy);

    /* 책상 2 */
    drawDesk(ctx, 196, 78, 44);
    monitor(ctx, 208, 60, 26, 18, true);
    px(ctx, 230, 88, 8, 6, C.paper);
    officeChair(ctx, 210, 108, C.navy);

    /* 화분 · 프린터 */
    plant(ctx, 240, 106, 1);

    /* 바닥 카펫 라인 */
    px(ctx, 146, 116, 92, 1, 'rgba(120,100,80,0.12)');
    drawDoorway(ctx, r);
  }

  function drawDesk(ctx, x, y, w) {
    // x,y = 상판 왼쪽 위
    shadow(ctx, x - 2, y + 14, w + 4, 4, 0.20);
    block(ctx, x, y, w, 14, C.wood, C.woodDark, C.woodLight);
    px(ctx, x + 1, y + 1, w - 2, 6, C.woodLight);
    px(ctx, x + 1, y + 7, w - 2, 1, C.wood);
    // 다리
    px(ctx, x + 1, y + 14, 3, 8, C.woodDark);
    px(ctx, x + w - 4, y + 14, 3, 8, C.woodDark);
    // 서랍
    px(ctx, x + w - 16, y + 4, 13, 8, C.woodEdge);
    px(ctx, x + w - 14, y + 6, 9, 1, C.woodDark);
  }

  /* -------------------------------- 휴게실 -------------------------------- */
  function drawLoungeRoom(ctx, r) {
    drawBackWall(ctx, r);
    drawLoungeFloor(ctx, r);

    /* 벽: 창문 */
    px(ctx, 288, 24, 46, 30, C.trimDark);
    px(ctx, 289, 25, 44, 28, '#89c4e8');
    // 석양 하늘
    const sky = ['#8fc3ea', '#a9cfe4', '#d8dcc2', '#f2d3a0', '#f5b98a'];
    for (let i = 0; i < sky.length; i++) px(ctx, 289, 25 + i * 5, 44, 5, sky[i]);
    px(ctx, 318, 32, 7, 7, '#ffe9a8');           // 해
    px(ctx, 296, 36, 22, 2, '#8aa88a');          // 산
    px(ctx, 302, 33, 10, 3, '#7d9c80');
    px(ctx, 292, 44, 38, 3, '#7c9a6e');          // 들판
    px(ctx, 288, 24, 46, 1, C.outline);
    px(ctx, 310, 25, 2, 28, C.metal);            // 창틀
    px(ctx, 289, 38, 44, 2, C.metal);
    // 커튼
    px(ctx, 284, 22, 5, 34, C.pink);
    px(ctx, 333, 22, 5, 34, C.pink);
    px(ctx, 284, 22, 5, 2, '#d97b8b');

    /* 벽: 액자 */
    px(ctx, 342, 26, 22, 18, C.woodDark);
    px(ctx, 343, 27, 20, 16, C.cream);
    px(ctx, 345, 33, 6, 8, C.green);
    px(ctx, 351, 30, 4, 11, C.teal);
    px(ctx, 355, 36, 6, 5, C.yellow);
    px(ctx, 343, 27, 20, 1, C.woodLight);

    /* 커피 스테이션 */
    shadow(ctx, 258, 100, 34, 4, 0.20);
    block(ctx, 258, 84, 32, 18, C.cream, '#d8cbb0', '#fffdf4');
    px(ctx, 259, 93, 30, 1, '#d8cbb0');
    px(ctx, 262, 95, 8, 5, 'rgba(150,120,90,0.25)');
    px(ctx, 259, 88, 30, 1, '#d8cbb0');
    // 커피머신
    block(ctx, 261, 62, 22, 22, '#4c5464', '#3a4150', '#697287');
    px(ctx, 263, 66, 18, 6, '#2b303b');
    px(ctx, 266, 67, 4, 3, '#e06c6c');   // 표시등
    px(ctx, 272, 67, 10, 1, 'rgba(255,255,255,0.25)');
    px(ctx, 264, 76, 16, 4, C.metal);    // 추출부
    mug(ctx, 269, 80, C.white);
    px(ctx, 281, 64, 2, 3, C.metal);
    // 컵 스택
    px(ctx, 286, 78, 3, 6, C.white);
    px(ctx, 289, 79, 3, 5, C.paper);
    px(ctx, 286, 78, 5, 1, C.metal);

    /* 소파 */
    shadow(ctx, 294, 106, 64, 4, 0.20);
    // 등받이
    block(ctx, 298, 80, 56, 16, C.teal, C.tealDark, C.tealLight);
    px(ctx, 301, 83, 50, 1, 'rgba(255,255,255,0.16)');
    // 쿠션
    px(ctx, 302, 86, 22, 9, C.tealLight);
    px(ctx, 326, 86, 22, 9, C.tealLight);
    px(ctx, 302, 86, 22, 1, '#a3d8c8');
    px(ctx, 326, 86, 22, 1, '#a3d8c8');
    // 좌석
    block(ctx, 296, 94, 60, 10, C.teal, C.tealDark, C.tealLight);
    px(ctx, 299, 96, 54, 3, 'rgba(255,255,255,0.12)');
    // 팔걸이 + 다리
    px(ctx, 292, 88, 6, 16, C.tealDark);
    px(ctx, 292, 88, 6, 2, C.teal);
    px(ctx, 354, 88, 6, 16, C.tealDark);
    px(ctx, 354, 88, 6, 2, C.teal);
    px(ctx, 300, 104, 4, 4, C.woodDark);
    px(ctx, 348, 104, 4, 4, C.woodDark);

    /* 커피 테이블 */
    shadow(ctx, 305, 116, 42, 4, 0.18);
    block(ctx, 306, 106, 40, 10, C.woodLight, C.wood, '#e0b183');
    px(ctx, 308, 107, 36, 1, 'rgba(255,240,210,0.5)');
    mug(ctx, 312, 104, C.white);
    px(ctx, 322, 105, 12, 5, C.paper);   // 잡지
    px(ctx, 322, 105, 12, 1, '#c9737d');
    px(ctx, 337, 109, 3, 3, C.yellow);
    px(ctx, 309, 116, 3, 4, C.woodDark);
    px(ctx, 340, 116, 3, 4, C.woodDark);

    /* 러그 */
    shadow(ctx, 291, 142, 74, 3, 0.12);
    px(ctx, 292, 118, 72, 26, '#c98d7f');
    px(ctx, 292, 118, 72, 2, '#b87a6c');
    px(ctx, 294, 121, 68, 20, '#dba394');
    px(ctx, 294, 124, 68, 3, 'rgba(255,245,235,0.30)');
    px(ctx, 294, 130, 68, 1, 'rgba(255,245,235,0.40)');
    px(ctx, 294, 136, 68, 3, 'rgba(255,245,235,0.30)');
    for (let x = 300; x < 360; x += 12) px(ctx, x, 121, 1, 20, 'rgba(160,100,90,0.16)');
    px(ctx, 292, 142, 72, 2, '#b87a6c');
    for (let x = 294; x < 364; x += 4) px(ctx, x, 144, 1, 2, '#b87a6c');

    /* 화분 */
    plant(ctx, 358, 106, 1);

    /* 바닥 스탠드 조명 */
    px(ctx, 271, 126, 3, 16, C.metalDark);
    px(ctx, 272, 126, 1, 16, C.metal);
    px(ctx, 267, 116, 11, 5, C.yellow);
    px(ctx, 265, 121, 15, 5, '#e8b968');
    px(ctx, 269, 114, 7, 2, '#fff0c8');
    px(ctx, 269, 119, 9, 2, 'rgba(255,248,210,0.9)');
    px(ctx, 266, 141, 13, 2, C.metalDark);
    px(ctx, 262, 142, 21, 2, 'rgba(255,240,190,0.10)');

    drawDoorway(ctx, r);
  }

  /* ---------------------------- 문 · 복도 · 외곽 ---------------------------- */
  function drawDoorway(ctx, r) {
    // 방 아래 벽(문이 난 자리)은 drawCorridor 쪽에서 그린다.
    // 문 안쪽 바닥 매트
    px(ctx, r.doorX - 12, ROOM_BOTTOM - 4, 24, 4, 'rgba(120,90,70,0.18)');
    // 문틀
    px(ctx, r.doorX - 13, ROOM_BOTTOM - 2, 2, 6, C.woodDark);
    px(ctx, r.doorX + 11, ROOM_BOTTOM - 2, 2, 6, C.woodDark);
    // 문 위 표시등
    px(ctx, r.doorX - 2, ROOM_BOTTOM - 1, 4, 2, 'rgba(255,240,180,0.9)');
  }

  function drawCorridor(ctx) {
    // 복도 바닥
    px(ctx, 10, CORRIDOR_TOP, 364, CORRIDOR_BOTTOM - CORRIDOR_TOP, C.corridorFloor);
    // 타일
    for (let y = CORRIDOR_TOP; y < CORRIDOR_BOTTOM; y += 12) {
      for (let x = 10 + ((y / 12) % 2 ? 12 : 0); x < 374; x += 24) {
        px(ctx, x, y, 24, 1, C.corridorLine);
        px(ctx, x, y, 1, 12, C.corridorLine);
        px(ctx, x + 1, y + 1, 23, 11, ((x + y) / 12) % 2 ? C.corridorAlt : C.corridorFloor);
      }
    }
    // 벽 그림자
    px(ctx, 10, CORRIDOR_TOP, 364, 4, 'rgba(70,48,32,0.18)');
    // 러너 러그
    shadow(ctx, 46, 202, 292, 4, 0.16);
    px(ctx, 46, 174, 292, 30, '#376f68');
    px(ctx, 48, 176, 288, 26, '#4f9a8b');
    px(ctx, 48, 177, 288, 3, '#6cb5a5');
    px(ctx, 48, 181, 288, 2, 'rgba(255,248,232,0.45)');
    px(ctx, 48, 190, 288, 2, 'rgba(255,248,232,0.45)');
    px(ctx, 48, 196, 288, 3, '#3a7a6e');
    for (let x = 58; x < 330; x += 26) px(ctx, x, 176, 2, 26, 'rgba(255,248,232,0.14)');

    // 문 앞 매트
    ROOMS.forEach(function (r) {
      px(ctx, r.doorX - 12, 152, 24, 5, '#b98f6b');
      px(ctx, r.doorX - 11, 152, 22, 1, '#d2ac86');
      px(ctx, r.doorX - 12, 156, 24, 1, 'rgba(70,48,32,0.25)');
    });

    // 정수기
    shadow(ctx, 9, 202, 22, 4, 0.2);
    block(ctx, 10, 180, 19, 22, C.metal, C.metalDark, '#e3e6ec');
    px(ctx, 11, 198, 17, 4, '#c9ccd4');
    // 물통
    px(ctx, 13, 170, 13, 10, '#a9d0ec');
    px(ctx, 14, 171, 11, 8, '#bfe0f5');
    px(ctx, 15, 172, 3, 6, 'rgba(255,255,255,0.65)');
    px(ctx, 13, 179, 13, 1, '#7fb0d8');
    px(ctx, 12, 168, 15, 2, '#8fb8d4');
    // 꼭지
    px(ctx, 15, 187, 3, 3, '#7fb0d8');
    px(ctx, 21, 187, 3, 3, '#e07f7f');

    // 자판기
    shadow(ctx, 354, 212, 22, 3, 0.22);
    block(ctx, 354, 166, 20, 46, '#c25f5f', '#9a4444', '#e07f7f');
    px(ctx, 357, 170, 14, 18, '#2b303b');
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 2; j++) {
        px(ctx, 359 + j * 5, 172 + i * 5, 4, 4, [C.yellow, C.blue, C.green, C.pink][(i + j) % 4]);
      }
    }
    px(ctx, 357, 191, 14, 3, '#2b303b');
    px(ctx, 358, 196, 12, 6, '#e8d7c0');
    px(ctx, 358, 196, 12, 1, C.woodDark);
    px(ctx, 361, 204, 6, 2, '#2b303b');

    // 복도 화분
    plant(ctx, 350, 214, 1);
  }

  function drawBuilding(ctx) {
    // 바깥 벽
    px(ctx, BUILDING.x, BUILDING.y, BUILDING.w, BUILDING.h, C.trim);
    // 좌우 벽
    px(ctx, BUILDING.x, BUILDING.y, 6, BUILDING.h, C.trim);
    px(ctx, BUILDING.x + BUILDING.w - 6, BUILDING.y, 6, BUILDING.h, C.trim);
    px(ctx, BUILDING.x, BUILDING.y, 6, BUILDING.h, 'rgba(0,0,0,0.08)');
    px(ctx, BUILDING.x + BUILDING.w - 6, BUILDING.y, 6, BUILDING.h, 'rgba(0,0,0,0.12)');
    // 방 사이 벽
    [126, 250].forEach(function (x) {
      px(ctx, x, BUILDING.y, 8, CORRIDOR_TOP - BUILDING.y, C.trim);
      px(ctx, x, BUILDING.y, 1, CORRIDOR_TOP - BUILDING.y, C.trimDark);
      px(ctx, x + 7, BUILDING.y, 1, CORRIDOR_TOP - BUILDING.y, 'rgba(0,0,0,0.10)');
    });
    // 방-복도 사이 벽 (문 자리는 비움)
    ROOMS.forEach(function (r) {
      px(ctx, r.x, ROOM_BOTTOM, r.w, CORRIDOR_TOP - ROOM_BOTTOM, C.trim);
      px(ctx, r.x, ROOM_BOTTOM, r.w, 1, C.trimDark);
      px(ctx, r.x, CORRIDOR_TOP - 2, r.w, 2, 'rgba(0,0,0,0.10)');
    });
    ROOMS.forEach(function (r) {
      // 문틈
      px(ctx, r.doorX - 12, ROOM_BOTTOM, 24, CORRIDOR_TOP - ROOM_BOTTOM, C.corridorFloor);
      px(ctx, r.doorX - 12, ROOM_BOTTOM, 24, 2, 'rgba(90,64,44,0.25)');
    });
    // 복도 아래 벽
    px(ctx, BUILDING.x, CORRIDOR_BOTTOM, BUILDING.w, BUILDING.y + BUILDING.h - CORRIDOR_BOTTOM, C.trim);
    px(ctx, BUILDING.x, CORRIDOR_BOTTOM, BUILDING.w, 2, C.trimDark);
    px(ctx, BUILDING.x, CORRIDOR_BOTTOM + 2, BUILDING.w, 2, 'rgba(0,0,0,0.06)');
    // 건물 테두리
    px(ctx, BUILDING.x, BUILDING.y, BUILDING.w, 1, 'rgba(255,250,235,0.35)');
    px(ctx, BUILDING.x - 1, BUILDING.y - 1, BUILDING.w + 2, 1, C.outline);
    px(ctx, BUILDING.x - 1, BUILDING.y - 1, 1, BUILDING.h + 2, C.outline);
    px(ctx, BUILDING.x - 1, BUILDING.y + BUILDING.h, BUILDING.w + 2, 1, C.outline);
    px(ctx, BUILDING.x + BUILDING.w, BUILDING.y - 1, 1, BUILDING.h + 2, C.outline);
  }

  /* ------------------------------- 캐릭터 ------------------------------- */
  const GLYPHS = {
    'ㄱ': ['#########', '......##.', '......##.', '......##.', '......##.', '......##.', '......##.', '......##.', '......##.'],
    'ㄴ': ['##.......', '##.......', '##.......', '##.......', '##.......', '##.......', '##.......', '##.......', '#########'],
    'ㄷ': ['#########', '##.......', '##.......', '##.......', '##.......', '##.......', '##.......', '##.......', '#########'],
    'ㄹ': ['#########', '......##.', '......##.', '......##.', '#########', '##.......', '##.......', '##.......', '#########'],
    'ㅁ': ['#########', '##.....##', '##.....##', '##.....##', '##.....##', '##.....##', '##.....##', '##.....##', '#########'],
    'ㅂ': ['##.....##', '##.....##', '##.....##', '#########', '##.....##', '##.....##', '##.....##', '#########', '.........'],
    'ㅅ': ['....#....', '...###...', '...###...', '..##.##..', '..##.##..', '.##...##.', '.##...##.', '##.....##', '##.....##'],
    'ㅇ': ['..#####..', '.#.....#.', '#.......#', '#.......#', '#.......#', '#.......#', '#.......#', '.#.....#.', '..#####..'],
    'ㅈ': ['#########', '.........', '....#....', '...###...', '..##.##..', '..##.##..', '.##...##.', '##.....##', '##.....##'],
    'ㅊ': ['...###...', '.........', '#########', '....#....', '...###...', '..##.##..', '.##...##.', '##.....##', '##.....##'],
    'ㅋ': ['#########', '......##.', '......##.', '#########', '......##.', '......##.', '......##.', '......##.', '......##.'],
    'ㅌ': ['#########', '##.......', '##.......', '#########', '##.......', '##.......', '##.......', '##.......', '#########'],
    'ㅍ': ['#########', '.##...##.', '.##...##.', '.##...##.', '.##...##.', '.##...##.', '.##...##.', '.##...##.', '#########'],
    'ㅎ': ['..#####..', '.........', '#########', '.........', '..#####..', '..#...#..', '..#...#..', '..#...#..', '..#####..']
  };

  const COLORS = [
    '#7ec45a', '#f0a4b8', '#8fbfe8', '#f5c76a', '#b39ddb',
    '#f0916c', '#6fc7b4', '#c9b07a', '#e8e2d0', '#8a8fa8'
  ];

  function bodySpan(i, h) {
    // i: 0..h-1, 둥근 모서리 폭 계산
    if (i === 0) return 6;
    if (i === 1) return 4;
    if (i === 2) return 2;
    if (i === h - 1) return 6;
    if (i === h - 2) return 3;
    if (i === h - 3) return 1;
    return 0;
  }

  function drawBodyMask(ctx, x, y, w, h, color, grow) {
    const g = grow || 0;
    for (let i = 0; i < h; i++) {
      const inset = bodySpan(i, h);
      px(ctx, x + Math.max(0, inset - g), y + i, w - 2 * Math.max(0, inset - g), 1, color);
    }
  }

  /* p: {x, y(발끝), color, glyph, dir, phase, walking, blink, status} */
  function drawPickle(ctx, p) {  // v2
    const color = p.color || '#7ec45a';
    const dark = shade(color, -0.45);
    const darker = shade(color, -0.65);
    const light = shade(color, 0.28);
    const BW = 20, BH = 18;
    const bob = p.walking ? (Math.floor(p.phase * 9) % 2 ? -1 : 0) : 0;
    const cx = Math.round(p.x);
    const fy = Math.round(p.y);
    const bx = cx - BW / 2;
    const by = fy - 3 - BH + bob;

    // 그림자
    shadow(ctx, cx - 7, fy - 2, 14, 3, 0.28);
    shadow(ctx, cx - 5, fy - 3, 10, 1, 0.16);

    // 발
    if (p.walking) {
      const f = Math.floor(p.phase * 9) % 2;
      px(ctx, cx - 7 + (f ? 1 : 0), fy - 4, 5, 3, darker);
      px(ctx, cx + 2 - (f ? 1 : 0), fy - 4, 5, 3, darker);
    } else {
      px(ctx, cx - 7, fy - 4, 5, 3, darker);
      px(ctx, cx + 2, fy - 4, 5, 3, darker);
      px(ctx, cx - 7, fy - 4, 5, 1, shade(color, -0.45));
      px(ctx, cx + 2, fy - 4, 5, 1, shade(color, -0.45));
    }

    // 몸통
    drawBodyMask(ctx, bx - 1, by - 1, BW + 2, BH + 2, C.outline, 0);
    drawBodyMask(ctx, bx, by, BW, BH, color, 0);
    // 아래 그늘
    for (let i = BH - 4; i < BH; i++) {
      const inset = bodySpan(i, BH);
      px(ctx, bx + inset, by + i, BW - inset * 2, 1, 'rgba(0,0,0,0.14)');
    }
    // 위쪽 하이라이트
    px(ctx, bx + 3, by + 2, 5, 2, light);
    px(ctx, bx + 2, by + 4, 2, 3, 'rgba(255,255,255,0.18)');
    // 옆 그늘
    px(ctx, bx + BW - 3, by + 4, 2, 10, 'rgba(0,0,0,0.10)');

    // 눈
    const eyeY = by + 3;
    if (p.blink || p.sleeping) {
      px(ctx, cx - 6, eyeY + 2, 3, 1, C.ink);
      px(ctx, cx + 3, eyeY + 2, 3, 1, C.ink);
    } else {
      px(ctx, cx - 6, eyeY, 3, 4, C.white);
      px(ctx, cx + 3, eyeY, 3, 4, C.white);
      const look = (p.dir || 0) > 0 ? 1 : (p.dir || 0) < 0 ? 0 : 1;
      px(ctx, cx - 6 + look, eyeY + 1, 2, 2, C.ink);
      px(ctx, cx + 3 + look, eyeY + 1, 2, 2, C.ink);
      px(ctx, cx - 6, eyeY, 1, 1, 'rgba(255,255,255,0.9)');
      px(ctx, cx + 3, eyeY, 1, 1, 'rgba(255,255,255,0.9)');
    }

    // 볼
    px(ctx, cx - 8, eyeY + 3, 1, 1, 'rgba(230,120,130,0.55)');
    px(ctx, cx + 7, eyeY + 3, 1, 1, 'rgba(230,120,130,0.55)');

    // 배지(자음)
    const g = GLYPHS[p.glyph] || GLYPHS['ㅍ'];
    const gx = cx - 4, gy = by + 8;
    // 둥근 배지
    px(ctx, gx - 2, gy - 1, 13, 11, 'rgba(60,40,35,0.35)');
    px(ctx, gx - 2, gy, 13, 9, C.cream);
    px(ctx, gx - 1, gy - 1, 11, 1, C.cream);
    px(ctx, gx - 1, gy + 9, 11, 1, C.cream);
    px(ctx, gx - 1, gy, 13, 1, '#fffdf6');
    for (let r = 0; r < 9; r++) {
      const row = g[r] || '';
      for (let c = 0; c < 9; c++) {
        if (row[c] === '#') px(ctx, gx + c, gy + r, 1, 1, shade(color, -0.62));
      }
    }

    // 상태 표시(머리 위)
    if (p.status === '회의 중') {
      px(ctx, cx + 9, by - 5, 8, 6, C.white);
      px(ctx, cx + 9, by - 5, 8, 1, C.outline);
      px(ctx, cx + 10, by - 3, 5, 1, C.ink);
      px(ctx, cx + 10, by - 1, 3, 1, C.ink);
      px(ctx, cx + 9, by + 1, 2, 2, C.white);
    } else if (p.status === '휴식 중') {
      px(ctx, cx + 9, by - 6, 4, 1, C.ink);
      px(ctx, cx + 11, by - 5, 1, 1, C.ink);
      px(ctx, cx + 10, by - 4, 4, 1, C.ink);
      px(ctx, cx + 13, by - 8, 3, 1, 'rgba(90,70,60,0.7)');
    } else if (p.status === '작업 중') {
      px(ctx, cx + 9, by - 4, 7, 5, C.ink);
      px(ctx, cx + 10, by - 3, 5, 3, C.screenGlow);
    }
  }

  /* ------------------------------- 씬 그리기 ------------------------------- */
  function drawBackground(ctx) {
    // 바깥
    px(ctx, 0, 0, W, H, C.outside);
    for (let y = 8; y < H; y += 14) {
      for (let x = (y / 14) % 2 ? 14 : 6; x < W; x += 14) {
        px(ctx, x, y, 2, 2, C.outsideDot);
      }
    }
    // 건물 그림자
    px(ctx, BUILDING.x + 5, BUILDING.y + 6, BUILDING.w, BUILDING.h, 'rgba(0,0,0,0.35)');

    drawBuilding(ctx);
    drawMeetingRoom(ctx, ROOMS[0]);
    drawWorkRoom(ctx, ROOMS[1]);
    drawLoungeRoom(ctx, ROOMS[2]);
    drawCorridor(ctx);

    // 방별 바닥 조명(따뜻한 빛)
    ROOMS.forEach(function (r) {
      px(ctx, r.x + 14, ROOM_BOTTOM - 10, r.w - 28, 3, 'rgba(255,236,180,0.10)');
    });
  }

  global.OfficeArt = {
    W: W, H: H, ROOMS: ROOMS, COLORS: COLORS, GLYPHS: Object.keys(GLYPHS),
    drawBackground: drawBackground,
    drawPickle: drawPickle,
    roomById: roomById,
    shade: shade
  };
})(typeof window !== 'undefined' ? window : this);
