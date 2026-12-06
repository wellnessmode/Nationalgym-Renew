// 공통 Supabase 클라이언트
(function () {
  const cfg = window.NG_CONTRACT_CONFIG;
  function fail(msg) {
    document.body.innerHTML =
      '<div class="container"><div class="card">' +
      '<h2 class="error">설정 필요</h2><p>' + msg + '</p></div></div>';
    throw new Error(msg);
  }
  if (!cfg) fail('config.js 가 로드되지 않았습니다. config.example.js 참고하여 같은 폴더에 config.js 를 만들어 주세요.');
  if (!cfg.SUPABASE_URL || cfg.SUPABASE_URL.indexOf('YOUR-PROJECT') !== -1) {
    fail('config.js 의 SUPABASE_URL 을 실제 값으로 채워 주세요.');
  }
  if (!cfg.SUPABASE_ANON_KEY || cfg.SUPABASE_ANON_KEY === 'YOUR-ANON-KEY') {
    fail('config.js 의 SUPABASE_ANON_KEY 을 실제 값으로 채워 주세요.');
  }
  if (typeof supabase === 'undefined') {
    fail('Supabase JS SDK 가 로드되지 않았습니다.');
  }
  // ── 로그인 상태 유지 (로그인 화면의 체크박스) ─────────────────────────────
  //  로그인 정보는 예전과 똑같이 이 브라우저(localStorage)에 하나만 둔다 → 탭·화면끼리 늘 같은 로그인.
  //  - 체크(기본): 로그아웃을 누르기 전까지 유지 (브라우저를 껐다 켜도, 며칠 뒤 열어도).
  //  - 해제(공용 기기): 브라우저를 닫으면 로그아웃. 로그인에 성공했을 때 'ng_keep_login'='0' 과
  //    세션 쿠키(브라우저를 닫으면 사라짐)를 남겨 두고, 다음에 페이지를 열 때 쿠키가 없으면
  //    (= 브라우저를 닫았다 연 것) 아래에서 저장된 로그인을 지운다.
  //    · 크롬의 '시작할 때 이전 세션 이어서 열기'가 켜져 있거나 휴대폰 브라우저를 완전히 닫지 않으면
  //      쿠키가 남아 로그인이 이어질 수 있다(브라우저 동작).
  //    · 선택은 로그인에 '성공'했을 때만 바뀐다(틀린 비밀번호로는 아무것도 바뀌지 않음).
  //  예전부터 로그인돼 있던 기기는 표시가 없으므로 그대로 유지된다.
  var KEEP_KEY = 'ng_keep_login', ALIVE = 'ng_login_alive';
  var ref = '';
  try { ref = new URL(cfg.SUPABASE_URL).hostname.split('.')[0]; } catch (e) { /* 무시 */ }
  var AUTH_KEY = 'sb-' + ref + '-auth-token';   // supabase-js 기본 저장 이름 (바꾸면 모두 로그아웃되므로 그대로 둔다)
  function ls() { try { return window.localStorage || null; } catch (e) { return null; } }
  function lsGet(k) { var s = ls(); try { return s ? s.getItem(k) : null; } catch (e) { return null; } }
  function lsSet(k, v) { var s = ls(); try { if (s) s.setItem(k, v); } catch (e) { /* 저장 불가 */ } }
  function lsDel(k) { var s = ls(); try { if (s) s.removeItem(k); } catch (e) { /* 무시 */ } }
  function hasAlive() {
    try { return /(?:^|;\s*)ng_login_alive=1(?:;|$)/.test(document.cookie); } catch (e) { return true; }   // 못 읽으면 지우지 않는다
  }
  function setAlive() {
    // 만료일 없는 쿠키 = 브라우저를 닫으면 사라짐. 로그인 정보(localStorage)가 주소 경로와 무관하게 사이트 전체에서
    // 하나이므로 쿠키도 path=/ 로 맞춘다(북마크 주소의 대소문자가 달라도 같은 쿠키를 본다).
    try { document.cookie = ALIVE + '=1; path=/; SameSite=Lax' + (location.protocol === 'https:' ? '; Secure' : ''); } catch (e) { /* 무시 */ }
  }
  function keepLogin() { return lsGet(KEEP_KEY) !== '0'; }
  if (!keepLogin() && !hasAlive()) {
    // '유지 안 함'으로 로그인했고 그 뒤 브라우저를 닫았다 열었다 → 이 기기의 로그인을 지운다
    lsDel(AUTH_KEY); lsDel(AUTH_KEY + '-user'); lsDel(AUTH_KEY + '-code-verifier');
  }
  window.ngKeepLogin = keepLogin;
  // 로그인에 '성공한 직후' 호출: 이번 로그인을 이 기기에 계속 남길지
  window.ngSetKeepLogin = function (on) {
    if (on) { lsDel(KEEP_KEY); return; }
    setAlive();
    // 쿠키를 쓸 수 없는 브라우저에서는 '닫으면 로그아웃'을 지킬 수 없다 → 화면 이동마다 로그아웃되지 않도록 유지로 둔다
    if (hasAlive()) lsSet(KEEP_KEY, '0'); else lsDel(KEEP_KEY);
  };

  //  - autoRefreshToken: 접속용 토큰이 만료되기 전에 자동 갱신 → 켜 둔 화면도 끊기지 않음
  window.sb = supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
    auth: {
      persistSession: true,
      autoRefreshToken: true
    }
  });
})();
