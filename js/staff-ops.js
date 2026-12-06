// =============================================================================
// 직원 화면(admin.html / list.html) 공용 운영 보조 — 평소엔 아무것도 표시하지 않는다.
//
//  ① 로그인 실패 문구를 알아볼 수 있게 바꾼다.
//     2026-12-05: 시스템이 멈췄을 때 화면에 'Load failed' 만 떠서 직원이 비밀번호
//     문제로 오해하고 여러 비밀번호를 시도했다. (연결 실패는 비밀번호와 무관)
//
//  ② "시스템이 지금 응답하지 않습니다" 경고 (보조 수단)
//     서로 다른 두 곳에서 본 결과가 모두 '실패'일 때만 띄운다. 근거 없이 경고하지 않는다.
//       (가) 자동 점검 기록: .github/workflows/supabase-keepalive.yml 의 공개 실행 기록에서
//            가장 최근 점검이 실패했고 6시간 넘게 성공이 없다. (GitHub 쪽에서 본 결과)
//       (나) 지금 이 브라우저에서 서버에 직접 물어봐도 응답이 없다. (직원 기기에서 본 결과)
//            단, 이 기기의 인터넷이 안 되는 것과 구분하기 위해 ① 서버에 물어보고 ② 안 되면
//            지금 보고 있는 이 사이트(서버와 다른 곳)에는 닿는지 본 뒤 ③ 서버에 한 번 더 묻는다.
//            사이트에도 못 닿으면 기기 쪽 문제일 수 있으므로 판단을 보류한다(경고 없음).
//     (나)가 정상이면 절대 띄우지 않는다 → 복구 직후·점검 쪽 일시 오류에 오경보 없음.
//     경고가 떠 있는 동안에는 30초마다 서버에 다시 물어, 서버가 살아나면 경고가 스스로 사라진다.
//     한 번 직접 확인한 정지는 서버가 응답할 때까지 유지한다(점검 기록이 낡아도 저절로 꺼지지 않음).
//     화면을 계속 켜 두는 PC 도 10분마다 한 번 다시 본다.
//     서버가 4xx(접속 키 거부 등)로 답하면 '응답함'으로 본다 → 이 경고는 정지·장애(무응답·5xx)에만 뜬다.
//     확인이 진행 중일 때 다시 불리면(화면을 자주 오감) 새로 시작하지 않고 그 결과를 쓴다.
//     "점검 장치가 멈췄다"는 것은 직원이 조치할 수 없으므로 여기서 알리지 않는다.
//     그 감시는 매일 도는 점검 예약 작업(대표님 휴대폰 알림)이 맡는다 → CLAUDE.md 운영 상태.
//     GitHub 공개 기록은 로그인 없이 읽으며(IP당 시간당 60회 한도), 못 읽으면 판단을 보류한다.
//     비밀값·개인정보를 보내지 않는다.
// =============================================================================
(function () {
  'use strict';

  var REPO = 'wellnessmode/Nationalgym-Renew';
  var WORKFLOW = 'supabase-keepalive.yml';
  var WORKFLOW_URL = 'https://github.com/' + REPO + '/actions/workflows/' + WORKFLOW;
  var CACHE_KEY = 'ng_keepalive_watch_v2';

  // 아래 마커 사이는 DOM 의존이 없다 → node 로 그대로 테스트한다.
  // --- staff-ops-pure-start ---
  var HOUR = 3600000, DAY = 24 * HOUR;
  var FAILING_MS = 6 * HOUR;        // 3시간 간격 점검이 연속으로 성공하지 못한 시간
  var OK_RECHECK_MS = 3 * HOUR;     // 정상일 때 다시 묻는 간격 (점검 주기와 같게)
  var BAD_RECHECK_MS = 20 * 60000;  // 이상일 때·조회 실패 후 다시 묻는 간격 (공개 기록 조회 한도: IP당 시간당 60회)
  var CACHE_MAX_MS = 12 * HOUR;     // 이보다 오래된 관측은 화면 표시에 쓰지 않는다
  var CLOCK_SKEW_MS = 3 * HOUR;     // 기기 시계가 이만큼 어긋나 있으면 판단하지 않는다
  var BAD_CONCLUSIONS = { failure: 1, timed_out: 1, startup_failure: 1 };

  // 서버 응답 자체를 못 받은 경우(연결 실패)인지
  function isNetworkFailure(error) {
    if (!error) return false;
    if (error.status === 0) return true;
    return /load failed|failed to fetch|networkerror|network request failed|name_not_resolved/i
      .test(String(error.message || ''));
  }
  function loginErrorText(error) {
    var msg = String((error && error.message) || '');
    var status = error && typeof error.status === 'number' ? error.status : null;
    if (isNetworkFailure(error)) {
      return '전자계약서 시스템에 연결하지 못했습니다. (비밀번호 문제가 아닙니다)\n'
        + '① 휴대폰이면 와이파이를 끄고 데이터(LTE)로, PC면 인터넷 연결을 확인한 뒤 다시 시도해 보세요.\n'
        + '② 그래도 안 되면 대표님께 "전자계약서 접속이 안 됩니다"라고 알려 주세요.';
    }
    if (status !== null && status >= 500) {
      return '전자계약서 시스템이 잠시 응답하지 않습니다. 1~2분 뒤 다시 시도해 주세요.\n'
        + '계속되면 대표님께 알려 주세요.';
    }
    if (/invalid login credentials/i.test(msg) || (error && error.code === 'invalid_credentials')) {
      return '이메일 또는 비밀번호가 맞지 않습니다. 다시 확인해 주세요.';
    }
    if (/must provide|missing (email|password)|password.*required/i.test(msg)) {
      return '이메일과 비밀번호를 모두 입력해 주세요.';
    }
    if (status === 429 || /rate limit/i.test(msg)) {
      return '로그인 시도가 너무 많았습니다. 5분쯤 뒤에 다시 시도해 주세요.';
    }
    if (status === 401 || status === 403 || /api key/i.test(msg)) {
      return '시스템 설정에 문제가 있어 로그인할 수 없습니다. (비밀번호 문제가 아닙니다)\n'
        + '대표님께 이 문구를 그대로 전해 주세요: ' + (msg || ('오류 ' + status));
    }
    if (!msg) return '로그인하지 못했습니다. 잠시 후 다시 시도해 주세요.';
    return '로그인하지 못했습니다. 이메일과 비밀번호를 다시 확인해 주세요.\n'
      + '계속되면 대표님께 이 문구를 그대로 전해 주세요: ' + msg;
  }
  function toMs(iso) {
    var t = iso ? new Date(iso).getTime() : NaN;
    return isFinite(t) ? t : NaN;
  }
  // sig = { lastSuccess, lastRunAt, lastConclusion, clockSkew }  (시각은 ISO 문자열 또는 null)
  // asOf = 판정 기준 시각(ms, 보통 지금). 마지막으로 본 점검이 '실패'였다면 그 뒤 흐른 시간만큼
  //        '성공 없는 시간'도 늘어난 것으로 본다(기록을 다시 못 읽어도 경고가 늦지 않게).
  //        이 판정만으로는 경고하지 않는다. 최종 판단은 항상 서버 직접 확인이 한다 → shouldWarn.
  // 반환 state: 'ok' | 'failing'(점검이 계속 실패 중) | 'unknown'(판단 근거 없음)
  // 점검이 아예 돌지 않는 경우는 'ok' 로 본다(실패를 본 적이 없으므로 경고 근거가 아니다).
  function keepaliveVerdict(sig, asOf) {
    sig = sig || {};
    if (sig.clockSkew) return { state: 'unknown' };
    var okT = toMs(sig.lastSuccess), runT = toMs(sig.lastRunAt);
    if (isNaN(okT) && isNaN(runT)) return { state: 'unknown' };
    // 가장 최근 완료 실행이 성공이면 그것이 최신 성공이다(성공 목록 조회가 뒤처진 경우 대비)
    if (sig.lastConclusion === 'success' && !isNaN(runT) && (isNaN(okT) || runT > okT)) okT = runT;
    if (!isNaN(okT) && asOf < okT - HOUR) return { state: 'unknown' };   // 기기 시계가 뒤로 감
    if (!isNaN(runT) && asOf < runT - HOUR) return { state: 'unknown' };
    var sinceOk = isNaN(okT) ? Infinity : asOf - okT;
    if (sinceOk <= FAILING_MS) return { state: 'ok' };
    if (BAD_CONCLUSIONS[sig.lastConclusion] && !isNaN(runT) && asOf - runT <= DAY) return { state: 'failing' };
    return { state: 'ok' };
  }
  function isBad(state) { return state === 'failing'; }
  // cache = { at: 관측 시각, sig, tried: 마지막 조회 시도 시각 }
  function cacheUsable(cache, nowMs) {          // 화면 표시에 써도 되는 관측인가
    if (!cache || typeof cache.at !== 'number' || !cache.sig) return false;
    var age = nowMs - cache.at;
    return age >= 0 && age <= CACHE_MAX_MS;
  }
  function cacheIsFresh(cache, nowMs) {         // 다시 조회하지 않아도 되는가
    if (!cacheUsable(cache, nowMs)) return false;
    var bad = isBad(keepaliveVerdict(cache.sig, nowMs).state);
    return nowMs - cache.at < (bad ? BAD_RECHECK_MS : OK_RECHECK_MS);
  }
  // 서버 확인 요청에 돌아온 상태코드 → '서버가 응답하는가'.
  //   5xx 는 응답 없음과 같게 본다(복구 중·장애 → 로그인·발송이 안 됨).
  //   4xx(특히 401·403 = 접속 키 거부)는 서버가 살아 있는 것이다 → 경고 대상이 아니다.
  //   그 경우 로그인 화면이 "시스템 설정 문제"로 따로 안내하고, 매일 점검이 대표님께 '접속 키 바뀜'으로 알린다.
  //   (정지·복구 안내를 띄우면 원인을 잘못 짚게 되고, 키를 고친 뒤에도 열어 둔 화면에 경고가 남는다)
  function statusMeansAnswered(status) {
    return typeof status === 'number' && status >= 200 && status < 500;
  }
  // 서버 직접 확인의 세 단계 결과 → 최종 답 (true 응답함 / false 응답 없음 / null 확인 불가)
  //   first: 서버 1차 확인 · deviceOnline: 이 기기가 지금 이 사이트에는 닿는가 · second: 서버 2차 확인
  //   와이파이만 붙고 인터넷이 안 되는 기기를 '서버 응답 없음'으로 오해하지 않기 위한 것.
  function combineProbes(first, deviceOnline, second) {
    if (first === true) return true;
    if (first !== false) return null;
    if (deviceOnline !== true) return null;       // 기기 쪽 통신 문제일 수 있음 → 판단 보류
    if (second === true) return true;             // 잠깐 끊긴 것이었음
    return second === false ? false : null;
  }
  // 점검 기록 판정 + 지금 서버 직접 확인 결과(true 응답함 / false 응답 없음 / null 확인 불가) → 경고 여부
  function shouldWarn(state, serverAnswers) {
    return isBad(state) && serverAnswers === false;   // 두 곳에서 본 결과가 모두 실패일 때만
  }
  // 화면에 다는 링크는 이 저장소의 실행 기록 주소일 때만 쓴다(캐시 값 변조 대비)
  function safeRunUrl(u) {
    return /^https:\/\/github\.com\/wellnessmode\/Nationalgym-Renew\/actions\/runs\/\d+$/.test(String(u || '')) ? String(u) : null;
  }
  // 로그인 외 화면(목록 조회·저장 등)의 오류 문구. 직원이 스스로 풀 수 있는 경우만 한글 안내로 바꾸고
  // 나머지는 원문 유지(대표님께 그대로 전달할 수 있게).
  //   httpStatus: 응답 상태코드(있으면). 조회·저장 오류 객체에는 상태코드가 들어 있지 않아 호출부가 따로 넘긴다.
  function generalErrorText(error, prefix, httpStatus) {
    if (isNetworkFailure(error)) {
      return '전자계약서 시스템에 연결하지 못했습니다. 인터넷 연결을 확인하고 잠시 뒤 다시 시도해 주세요.\n'
        + '계속되면 대표님께 "전자계약서 접속이 안 됩니다"라고 알려 주세요.';
    }
    var msg = String((error && error.message) || '');
    var code = String((error && error.code) || '');
    var status = typeof httpStatus === 'number' ? httpStatus
      : (error && typeof error.status === 'number' ? error.status : null);
    // 서버가 5xx 로 답했거나(복구 직후 준비 중 포함), 앞단이 오류 페이지(HTML)로 답함 → 시스템 쪽 일시 문제
    // (영문·HTML 원문을 화면에 쏟지 않는다)
    if ((status !== null && status >= 500) || /<!doctype|<html[\s>]/i.test(msg) || /^PGRST00[0-3]$/.test(code)
        || /^error code: 5\d\d$/i.test(msg.trim())) {
      return '전자계약서 시스템이 잠시 응답하지 않습니다. 1~2분 뒤 다시 시도해 주세요.\n'
        + '계속되면 대표님께 알려 주세요.';
    }
    // 로그인이 풀린 채 요청한 경우(같은 계정을 다른 기기에서 로그아웃 · 오래 열어 둔 화면) 또는 권한 밖의 작업
    if (code === '42501' || /^PGRST30[1-3]$/.test(code) || status === 401
        || /row-level security|jwt expired|invalid jwt/i.test(msg)) {
      return '로그인이 풀렸거나 이 계정으로는 할 수 없는 작업입니다.\n'
        + '화면을 새로고침한 뒤 다시 로그인해서 시도해 주세요.\n'
        + '그래도 안 되면 대표님께 이 문구를 그대로 전해 주세요: ' + (msg || code || '권한 오류');
    }
    return (prefix || '') + (msg || '알 수 없는 오류');
  }
  // GitHub 응답의 X-RateLimit-Reset(초) 은 서버 시각 기준 1시간 이내의 미래 → 기기 시계 검증에 쓴다
  function clockLooksWrong(resetEpochSec, nowMs) {
    var r = Number(resetEpochSec);
    if (!isFinite(r) || r <= 0) return false;    // 헤더가 없으면 검증 생략
    return Math.abs(nowMs - r * 1000) > CLOCK_SKEW_MS;
  }
  // --- staff-ops-pure-end ---

  window.ngLoginErrorText = loginErrorText;
  window.ngErrorText = generalErrorText;
  window.ngShowLoginError = function (el, error) {
    if (!el) return;
    try { if (window.console && console.warn) console.warn('[login]', error); } catch (e) { /* 무시 */ }
    el.style.whiteSpace = 'pre-line';     // 안내 문구의 줄바꿈 표시
    el.textContent = loginErrorText(error);
  };

  // ── 경고 배너 ──────────────────────────────────────────────────────────────
  function cfg() { return window.NG_CONTRACT_CONFIG || {}; }
  function dashboardUrl() {
    var m = /^https:\/\/([a-z0-9]+)\.supabase\.co\/?$/i.exec(String(cfg().SUPABASE_URL || ''));
    return 'https://supabase.com/dashboard' + (m ? '/project/' + m[1] : '');
  }
  function el(tag, text, css, cls) {
    var e = document.createElement(tag);
    if (text) e.textContent = text;
    if (css) e.style.cssText = css;
    if (cls) e.className = cls;
    return e;
  }
  function linkBtn(text, href) {
    var a = el('a', text, 'margin:0 8px 6px 0;', 'btn-ghost');
    a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer';
    return a;
  }
  function render(show, sig) {
    var old = document.getElementById('ng-ops-banner');
    if (show && old) return;      // 이미 떠 있으면 그대로 둔다(30초마다 다시 그려 깜빡이지 않게)
    if (old) old.remove();
    if (!show) return;

    var box = el('div', '', 'background:var(--err-bg,#fdecea);border:1px solid var(--err,#c0392b);', 'card no-print');
    box.id = 'ng-ops-banner';
    box.setAttribute('role', 'alert');
    box.appendChild(el('p', '⚠️ 전자계약서 시스템이 지금 응답하지 않습니다',
      'margin:0 0 6px;font-weight:700;color:var(--ink-900,#0b0d10);'));
    box.appendChild(el('p', '로그인·계약 발송이 안 됩니다. 비밀번호나 휴대폰 문제가 아니니, 대표님께 이 화면을 보여 주세요.',
      'margin:0 0 10px;font-size:14px;color:var(--ink-700,#2b3036);'));
    box.appendChild(el('p', '아래는 대표님용입니다. "관리 화면"에서 프로젝트가 Paused(일시정지)로 보이면 '
      + 'Restore project 를 눌러 주세요. 몇 분 뒤 이 경고가 사라집니다. 그렇지 않으면 "원인 보기"에 '
      + '조치 방법이 한글로 나옵니다.',
      'margin:0 0 8px;padding-top:8px;border-top:1px dashed var(--ink-200,#cfd6de);', 'muted small'));
    box.appendChild(linkBtn('관리 화면 열기 (대표님용)', dashboardUrl()));
    box.appendChild(linkBtn('원인 보기 (대표님용)', safeRunUrl(sig && sig.lastRunUrl) || WORKFLOW_URL));
    var host = document.querySelector('.container') || document.body;
    host.insertBefore(box, host.firstChild);
  }

  // ── (나) 지금 서버에 직접 확인 ─────────────────────────────────────────────
  var PROBE_MS = 8000;        // 응답을 기다리는 한도
  var RETRY_WAIT_MS = 3000;   // 1차에서 응답이 없을 때 2차 확인까지 기다리는 시간
  var RECHECK_MS = 30000;     // 경고가 떠 있는(또는 판단을 보류한) 동안 다시 확인하는 간격
  var WATCH_EVERY_MS = 10 * 60000;   // 켜 둔 화면에서 점검 기록을 다시 보는 간격

  // 응답을 받았는가 → true / false. judge(상태코드) 가 없으면 상태코드와 무관하게 '닿았는지'만 본다.
  function timedFetch(url, opts, judge) {
    return new Promise(function (resolve) {
      var done = false, ctl = null, timer = null;
      function fin(v) { if (done) return; done = true; clearTimeout(timer); resolve(v); }
      try {
        if (typeof AbortController === 'function') { ctl = new AbortController(); opts.signal = ctl.signal; }
        timer = setTimeout(function () { try { if (ctl) ctl.abort(); } catch (e) { /* 무시 */ } fin(false); }, PROBE_MS);
        fetch(url, opts).then(function (r) { fin(judge ? !!judge(r.status) : true); }, function () { fin(false); });
      } catch (e) { fin(false); }
    });
  }
  function probeServerOnce() {
    var base = String(cfg().SUPABASE_URL || '').replace(/\/+$/, '');
    var key = String(cfg().SUPABASE_ANON_KEY || '');
    if (!/^https:\/\//.test(base) || !key) return Promise.resolve(null);     // 확인 불가 → 판단 보류
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return Promise.resolve(null);  // 기기가 오프라인
    return timedFetch(base + '/auth/v1/health', { headers: { apikey: key }, cache: 'no-store', credentials: 'omit' }, statusMeansAnswered);
  }
  // 이 기기가 인터넷에 닿는가: 지금 보고 있는 이 사이트의 작은 파일을 새로 받아 본다(서버와 다른 곳)
  function probeSite() {
    var u;
    try {
      u = new URL('config.js', window.location.href);
      if (!/^https?:$/.test(u.protocol)) return Promise.resolve(null);
      u.search = '?ngcheck=' + Date.now();
    } catch (e) { return Promise.resolve(null); }
    return timedFetch(u.href, { cache: 'no-store', credentials: 'omit' }, null);
  }
  function later(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }
  function probeServer() {
    return probeServerOnce().then(function (first) {
      if (first !== false) return first;
      return probeSite().then(function (online) {
        if (online !== true) return combineProbes(first, online, null);
        return later(RETRY_WAIT_MS).then(probeServerOnce).then(function (second) {
          return combineProbes(first, online, second);
        });
      });
    });
  }
  var seq = 0, recheckTimer = null;
  // 이 화면이 직접 '서버 응답 없음'을 확인했고 그 뒤로 서버 응답을 아직 못 봤는가.
  // 참이면 점검 기록이 낡아도(하루 넘게 켜 둔 화면, 기록을 다시 못 읽는 상황) 경고를 유지한다.
  // 서버가 한 번이라도 응답하면 거짓으로 돌아간다.
  var confirmedDown = false;
  var lastSig = null;
  var probing = false;        // 서버 확인이 진행 중인가 (최대 약 20초)
  function stopRecheck() { if (recheckTimer !== null) { clearTimeout(recheckTimer); recheckTimer = null; } }
  // 진행 중인 판단을 모두 무효로 하고 경고를 내린다
  function standDown() { seq++; probing = false; stopRecheck(); render(false); }
  function decide(sig) {
    if (sig) lastSig = sig;
    var suspect = confirmedDown || isBad(keepaliveVerdict(sig, Date.now()).state);
    if (!suspect) { standDown(); return; }
    // 이미 확인 중이면 그 결과를 쓴다. 화면을 자주 오가도(탭 복귀마다 다시 불림) 진행 중인 확인을
    // 버리고 새로 시작하지 않는다 → 서버가 느리게 무응답일 때도 판단이 끝난다.
    if (probing) return;
    var mine = ++seq;
    stopRecheck();
    probing = true;
    var p;
    try { p = probeServer(); } catch (e) { probing = false; return; }
    p.then(function (answers) {
      if (mine !== seq) return;                       // 그 사이 무효가 됨(standDown)
      probing = false;
      if (answers === true) { confirmedDown = false; render(false); return; }   // 서버가 응답함 → 경고 내림
      if (answers === false) confirmedDown = true;
      render(shouldWarn('failing', answers), lastSig);
      // 경고가 떠 있거나 판단을 보류한 동안: 잠시 뒤 다시 확인 → 서버가 살아나면 경고가 스스로 사라진다
      recheckTimer = setTimeout(function () {
        recheckTimer = null;
        if (mine !== seq) return;
        if (document.hidden) return;                  // 안 보는 탭은 쉰다(다시 보면 아래 visibilitychange 가 확인)
        decide(lastSig);
      }, RECHECK_MS);
    }, function () { if (mine === seq) probing = false; });   // 확인 자체가 실패: 다음 계기에 다시 한다
  }

  // ── (가) 자동 점검 기록 조회 (GitHub 공개 API, 로그인 불필요) ──────────────
  // 저장소를 못 쓰는 브라우저(차단 설정·일부 인앱 브라우저)에서도 조회 간격 제한이 풀리지 않도록 메모리에도 둔다
  var memCache = null;
  function readCache() {
    var v = null;
    try { v = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); } catch (e) { v = null; }
    return (v && typeof v === 'object') ? v : memCache;
  }
  function writeCache(v) {
    memCache = v;
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(v)); } catch (e) { /* 저장 불가 환경: 무시 */ }
  }
  function latestRun(status) {
    var url = 'https://api.github.com/repos/' + REPO + '/actions/workflows/' + WORKFLOW
      + '/runs?per_page=1&status=' + status;
    return fetch(url, { headers: { Accept: 'application/vnd.github+json' }, referrerPolicy: 'no-referrer',
                        credentials: 'omit', cache: 'no-store' })
      .then(function (r) {
        if (!r.ok) throw new Error('github ' + r.status);
        var reset = r.headers.get('x-ratelimit-reset');
        return r.json().then(function (j) {
          return { run: (j && j.workflow_runs && j.workflow_runs[0]) || null, reset: reset };
        });
      });
  }
  function fetchSignals() {
    return Promise.all([latestRun('success'), latestRun('completed')]).then(function (a) {
      var ok = a[0].run, last = a[1].run;
      return {
        lastSuccess: ok ? (ok.run_started_at || ok.created_at || null) : null,
        lastRunAt: last ? (last.run_started_at || last.created_at || null) : null,
        lastConclusion: last ? (last.conclusion || null) : null,
        lastRunUrl: last ? (last.html_url || null) : null,
        clockSkew: clockLooksWrong(a[0].reset || a[1].reset, Date.now())
      };
    });
  }
  function watch() {
    if (typeof fetch !== 'function' || typeof Promise !== 'function') return;
    var now = Date.now();
    var cache = readCache();
    var usable = cacheUsable(cache, now);
    // 실제로 본 적 있는 기록(12시간 이내)이 있을 때만 판단한다. 없으면 아무것도 띄우지 않는다.
    // 단, 이 화면이 직접 확인한 정지는 서버가 응답할 때까지 유지한다.
    if (usable) decide(cache.sig);
    else if (confirmedDown) decide(lastSig);
    else standDown();
    if (cacheIsFresh(cache, now)) return;
    // 기기가 오프라인이면 기록을 읽으러 가지 않는다(어차피 실패한다).
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    // GitHub 가 거절했을 때(요청 한도 등) 페이지를 열 때마다 다시 묻지 않도록 20분 간격을 둔다.
    var prevTried = (cache && typeof cache.tried === 'number') ? cache.tried : 0;
    if (now - prevTried >= 0 && now - prevTried < BAD_RECHECK_MS) return;
    var keep = { at: usable ? cache.at : 0, sig: usable ? cache.sig : null };
    writeCache({ at: keep.at, sig: keep.sig, tried: now });

    fetchSignals().then(function (sig) {
      var t = Date.now();
      writeCache({ at: t, sig: sig, tried: t });
      decide(sig);
    }).catch(function (e) {
      // 조회 실패: 판단 보류 — 근거 없이 경고를 내지 않는다.
      // GitHub 에 닿지도 못한 실패(인터넷이 아직 안 붙음 — 절전에서 막 깨어난 PC 등)는 위 20분 간격을
      // 소모하지 않게 되돌린다 → 인터넷이 돌아오면 바로 다시 읽는다. (닿지 못한 요청은 한도에도 안 잡힌다)
      if (isNetworkFailure(e)) {
        var c = readCache();
        if (c && c.tried === now) writeCache({ at: c.at, sig: c.sig, tried: prevTried });
      }
    });
  }
  function safeWatch() { try { watch(); } catch (e) { /* 감시는 부가 기능: 어떤 오류도 화면 동작을 막지 않는다 */ } }

  safeWatch();
  // 탭을 오래 열어 두는 PC: 다시 볼 때·인터넷이 다시 붙었을 때·뒤로가기로 돌아왔을 때 확인
  // (GitHub 조회 간격 제한은 위 캐시·tried 가 건다)
  try {
    document.addEventListener('visibilitychange', function () { if (!document.hidden) safeWatch(); });
    window.addEventListener('online', safeWatch);
    window.addEventListener('pageshow', function (e) { if (e && e.persisted) safeWatch(); });
    // 하루 종일 화면을 켜 두는 데스크 PC: 탭을 떠나지 않아도 10분마다 한 번 확인한다.
    // (평소엔 캐시가 유효해 통신이 없다. 공개 기록 재조회는 정상 3시간·이상 20분 간격으로만 나간다)
    setInterval(function () { if (!document.hidden) safeWatch(); }, WATCH_EVERY_MS);
  } catch (e) { /* 무시 */ }
})();
