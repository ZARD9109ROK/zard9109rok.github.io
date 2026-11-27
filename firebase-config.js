/* =====================================================================
   firebase-config.js — 실시간 공유 설정
   ---------------------------------------------------------------------
   아래 값이 채워져 있으면 페이지가 Firebase Realtime Database에
   자동으로 연결되어, 접속한 사람들이 같은 오피스에서 만납니다.
   연결에 실패하면(오프라인·차단) 자동으로 로컬 체험 모드로 동작합니다.

   · 프로젝트: pickle-office-428f6
   · 데이터베이스: https://pickle-office-428f6-default-rtdb.firebaseio.com
   · 데이터 위치: office/members, office/chat, office/board, office/feed

   참고
   - 웹 앱의 apiKey는 비밀번호가 아니라 프로젝트 식별자라 공개 페이지에
     포함해도 됩니다. 실제 접근 제어는 Realtime Database 규칙이 담당합니다.
   - 이 프로젝트의 데이터베이스는 ‘테스트 모드’(2026-12-28까지)라
     누구나 읽고 쓸 수 있습니다. 그 이후에도 쓰려면 Firebase 콘솔에서
     규칙을 직접 정하고, 중요한 내용은 올리지 마세요.
   - 다른 프로젝트로 옮길 때는 아래 값만 바꾸면 됩니다.
   ===================================================================== */

window.FIREBASE_CONFIG = {
  apiKey: 'AIzaSyCRNmrsxsSO0MIA-Tuw3ApRdTh5mBPi9Fg',
  authDomain: 'pickle-office-428f6.firebaseapp.com',
  databaseURL: 'https://pickle-office-428f6-default-rtdb.firebaseio.com',
  projectId: 'pickle-office-428f6',
  storageBucket: 'pickle-office-428f6.firebasestorage.app',
  messagingSenderId: '873027588164',
  appId: '1:873027588164:web:2ff7ed5cbafbea596aac11'
};
