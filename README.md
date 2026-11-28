# 합동 비서실 · 3D 미니어처 오피스

픽클들이 함께 쓰는 작은 사무실을 **아이소메트릭 3D 미니어처(디오라마)** 로 만든 정적 웹페이지입니다.
회의실 · 작업실 · 대표실 · 휴게실 · 입구 다섯 자리를 오가며, 상태를 바꾸고, 채팅·게시판으로 이야기해요.

- 순수 HTML/CSS/JS (빌드 없음) → GitHub Pages **Deploy from a branch: main / (root)** 로 바로 열립니다.
- **Firebase Realtime Database에 연결되어 있어**, 접속한 사람들이 같은 오피스에서 실시간으로 만납니다.
- 개인정보(전화번호·주소·이메일) 없이 표시 이름만 쓰는 공개 페이지입니다.

## 오피스 아트

`office-bg.png`(1200×1200) / `office-bg.webp` — 부드러운 오후 빛의 3D 미니어처 오피스.

| 자리 | 내용 |
| --- | --- |
| 회의실 (좌상단) | 유리벽, 원형 회의 테이블, 민트 의자, 벽면 모니터 |
| 대표실 (우상단) | 대표 책상·책장·큰 창, **파란 청룡**이 앉아 있음 |
| 작업실 (중앙) | **화이트 상판 + 매트 블랙 프레임** 4인 데스크, **페르시안 고양이** 4마리가 노트북 작업 중 |
| 휴게실 (우하단) | 곡선 라운지 소파, 커피 테이블, 플로어 램프, 창 |
| 입구 (좌하단) | 도어와 현관, 화분 |

## 파일

| 파일 | 설명 |
| --- | --- |
| `index.html` | 화면 구조 (오피스 무대, 사이드 패널, 입장 모달) |
| `style.css` | 3D 무대·마커·패널 스타일, 반응형 레이아웃 |
| `app.js` | 방/좌표 데이터, 마커 이동, 상태·채팅·게시판, Firebase 연동 |
| `firebase-config.js` | Firebase 프로젝트 설정 |
| `office-bg.png` / `.webp` | 3D 오피스 이미지 (webp 우선, png 대체) |

## 무대 구조

무대는 `office-bg` 이미지 위에 두 개의 층을 얹습니다.

- `.spots` — 방 핫스팟(초록 점). 누르면 내 픽클이 그 방으로 이동합니다.
- `.actors` — 접속한 픽클 마커(자음 아바타 + 이름표 + 상태 점). 방마다 정해 둔 자리(anchor)에 차례로 앉습니다.

좌표는 모두 **이미지 기준 퍼센트**라서 화면 크기가 달라져도 이미지의 가구 위치에 그대로 붙습니다
(`app.js` 상단 `ROOMS`의 `spot` / `anchors`).

## 실시간 연결 (기본)

`firebase-config.js`의 설정으로 아래 프로젝트에 연결됩니다.

- 프로젝트: `pickle-office-428f6`
- Realtime Database: `https://pickle-office-428f6-default-rtdb.firebaseio.com`
- 데이터 위치: `office/members`, `office/chat`, `office/board`, `office/feed`

배지가 **실시간 연결됨**이면 정상입니다. 오프라인이거나 접속이 막히면 자동으로
**로컬 체험 모드**(그 기기에서만 동작)로 넘어갑니다.

### 데이터 구조

```
office/
  members/{uid}   { name, glyph, color, room, status, message, ts }
  chat/{pushId}   { name, glyph, color, userId, text, ts }
  board/{pushId}  { name, glyph, color, text, ts }
  feed/{pushId}   { text, icon, ts }
```

- `room` 값: `meeting` · `work` · `ceo` · `lounge` · `entrance`
- 접속 중인 픽클은 `members`에 있고, 접속이 끊기면 `onDisconnect`로 자동 삭제됩니다.
- `apiKey`는 비밀번호가 아니라 프로젝트 식별자라 공개 페이지에 포함해도 됩니다.
  실제 접근 제어는 Realtime Database **규칙**이 담당합니다.

### ⚠️ 규칙(보안) 안내

이 데이터베이스는 **테스트 모드**로 만들어져 **2026-12-28까지** 누구나 읽고 쓸 수 있습니다.
그 이후에도 페이지를 쓰려면 Firebase 콘솔 → Realtime Database → 규칙에서 직접 정해야 합니다.

```json
{
  "rules": {
    "office": { ".read": true, ".write": true }
  }
}
```

위 규칙은 공개 데모용입니다. 중요한 내용이나 개인정보는 이 페이지에 올리지 마세요.
운영용이라면 Firebase Authentication(익명 로그인)과 함께 규칙을 좁히는 걸 권합니다.

## 사용

- **방 핫스팟(초록 점)** — 내 픽클이 그 방으로 이동합니다. 옆 숫자는 그 방에 있는 픽클 수예요.
- **픽클 마커** — 누르면 상태와 한마디를 말풍선으로 보여 줍니다. (내 마커를 누르면 프로필 편집)
- **상태 버튼** — 대기 · 회의 · 작업 · 휴식 중 선택
- **한마디 남기기** — 내 상태 메시지 (멤버 목록과 말풍선에 표시)
- **채팅 / 게시판 / 활동 / 픽클들** — 오른쪽(모바일에서는 아래) 패널 탭
- **내 픽클** — 이름·자음·색·방 바꾸기

## 기술 메모

- Firebase v10 모듈러 SDK를 CDN(`www.gstatic.com/firebasejs/10.12.5`)에서 동적 import 합니다.
  화면은 로컬 데모 상태로 먼저 뜨고, `.info/connected`가 `true`가 되는 순간 자동으로
  공유 모드로 전환합니다.
- 마커 이동은 CSS `transition`(left/top 0.85s)으로 부드럽게 이어집니다.
- 이미지 위 좌표는 이미지와 무대가 같은 정사각형(`aspect-ratio: 1 / 1`)이라 별도 계산 없이 맞습니다.
