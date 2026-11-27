# 합동 비서실 · 픽셀 오피스

픽클들이 함께 쓰는 작은 사무실을 픽셀 아트로 만든 정적 웹페이지입니다.
회의실 · 작업실 · 휴게실 세 개의 방에서 캐릭터가 걷고, 상태를 바꾸고, 채팅·게시판으로 이야기해요.

- 순수 HTML/CSS/JS (빌드 없음) → GitHub Pages **Deploy from a branch: main / (root)** 로 바로 열립니다.
- **Firebase Realtime Database에 연결되어 있어**, 접속한 사람들이 같은 오피스에서 실시간으로 만납니다.
- 개인정보(전화번호·주소·이메일) 없이 표시 이름만 쓰는 공개 페이지입니다.

## 파일

| 파일 | 설명 |
| --- | --- |
| `index.html` | 화면 구조 (오피스 맵, 사이드 패널, 입장 모달) |
| `style.css` | 픽셀 오피스 테마 스타일, 반응형 레이아웃 |
| `office-art.js` | 캔버스 픽셀 아트 렌더러 (방·가구·캐릭터) |
| `app.js` | 상태 관리, 이동/애니메이션, 채팅·게시판, Firebase 연동 |
| `firebase-config.js` | Firebase 프로젝트 설정 |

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

### 다른 프로젝트로 옮기기

1. <https://console.firebase.google.com> 에서 새 프로젝트 만들기
2. **빌드 → Realtime Database → 데이터베이스 만들기**
3. **프로젝트 설정 → 내 앱 → 웹 앱 추가** 후 `firebaseConfig` 값 복사
4. `firebase-config.js`의 값 교체 → 새로고침

## 사용

- **방 라벨 / 방 클릭** — 내 픽클이 그 방으로 걸어갑니다.
- **캐릭터 클릭** — 상태와 한마디를 말풍선으로 보여 줍니다. (내 캐릭터를 누르면 프로필 편집)
- **상태 버튼** — 대기 · 회의 · 작업 · 휴식 중 선택
- **한마디 남기기** — 내 상태 메시지 (멤버 목록과 말풍선에 표시)
- **채팅 / 게시판 / 활동 / 픽클들** — 오른쪽(모바일에서는 아래) 패널 탭
- **내 픽클** — 이름·자음·색·방 바꾸기

## 기술 메모

- Firebase v10 모듈러 SDK를 CDN(`www.gstatic.com/firebasejs/10.12.5`)에서 동적 import 합니다.
  화면은 로컬 데모 상태로 먼저 뜨고, `.info/connected`가 `true`가 되는 순간 자동으로
  공유 모드로 전환합니다. 연결이 늦거나 끊기면 로컬 모드로 계속 쓸 수 있고,
  나중에 연결되면 다시 공유 모드로 바뀝니다.
- 캐릭터 이동은 방 → 문 → 복도 → 문 → 방 경로를 따라 걷는 방식입니다.
- 픽셀 아트는 `office-art.js`가 384×232 논리 픽셀 캔버스에 그립니다 (CSS에서 확대, `image-rendering: pixelated`).
