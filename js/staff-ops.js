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
//     (나)가 정상이면 절대 띄우지 않는다 → 복구 직후·점검 쪽 일시 오류에 오경보 없음.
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
  var BAD_RECHECK_MS = 10 * 60000;  // 이상일 때·조회 실패 후 다시 묻는 간격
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
  // asOf = 이 기록을 관측한 시각(ms). 관측 시점 기준으로만 판정한다(이후를 추정하지 않는다).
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
    var bad = isBad(keepaliveVerdict(cache.sig, cache.at).state);
    return nowMs - cache.at < (bad ? BAD_RECHECK_MS : OK_RECHECK_MS);
  }
  // 점검 기록 판정 + 지금 서버 직접 확인 결과(true 응답함 / false 응답 없음 / null 확인 불가) → 경고 여부
  function shouldWarn(state, serverAnswers) {
    return isBad(state) && serverAnswers === false;   // 두 곳에서 본 결과가 모두 실패일 때만
  }
  // 화면에 다는 링크는 이 저장소의 실행 기록 주소일 때만 쓴다(캐시 값 변조 대비)
  function safeRunUrl(u) {
    return /^https:\/\/github\.com\/wellnessmode\/Nationalgym-Renew\/actions\/runs\/\d+$/.test(String(u || '')) ? String(u) : null;
  }
  // 로그인 외 화면(목록 조회·저장 등)의 오류 문구. 연결 실패만 한글 안내로 바꾸고 나머지는 원문 유지.
  function generalErrorText(error, prefix) {
    if (isNetworkFailure(error)) {
      return '전자계약서 시스템에 연결하지 못했습니다. 인터넷 연결을 확인하고 잠시 뒤 다시 시도해 주세요.\n'
        + '계속되면 대표님께 "전자계약서 접속이 안 됩니다"라고 알려 주세요.';
    }
    return (prefix || '') + String((error && error.message) || '알 수 없는 오류');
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
  function probeServer() {
    var base = String(cfg().SUPABASE_URL || '').replace(/\/+$/, '');
    var key = String(cfg().SUPABASE_ANON_KEY || '');
    if (!/^https:\/\//.test(base) || !key) return Promise.resolve(null);     // 확인 불가 → 판단 보류
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return Promise.resolve(null);  // 기기가 오프라인
    var ctl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); }, 8000);
    return fetch(base + '/auth/v1/health', { headers: { apikey: key }, cache: 'no-store', credentials: 'omit',
                                             signal: ctl ? ctl.signal : undefined })
      .then(function (r) { return r.ok; }, function () { return false; })
      .then(function (ok) { clearTimeout(timer); return ok; });
  }
  var seq = 0;
  function decide(sig, asOf) {
    var mine = ++seq;
    var state = keepaliveVerdict(sig, asOf).state;
    if (!isBad(state)) { render(false); return; }
    probeServer().then(function (answers) {
      if (mine !== seq) return;                       // 더 새로운 판단이 진행 중
      render(shouldWarn(state, answers), sig);
    });
  }

  // ── (가) 자동 점검 기록 조회 (GitHub 공개 API, 로그인 불필요) ──────────────
  function readCache() {
    try { return JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); } catch (e) { return null; }
  }
  function writeCache(v) {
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
    if (usable) decide(cache.sig, cache.at); else render(false);  // 관측한 적 있는 이상만 표시(추정 금지)
    if (cacheIsFresh(cache, now)) return;
    // 조회 실패가 이어질 때(요청 한도·오프라인) 페이지를 열 때마다 다시 묻지 않도록 10분 간격
    if (cache && typeof cache.tried === 'number' && now - cache.tried >= 0 && now - cache.tried < BAD_RECHECK_MS) return;
    writeCache({ at: usable ? cache.at : 0, sig: usable ? cache.sig : null, tried: now });

    fetchSignals().then(function (sig) {
      var t = Date.now();
      writeCache({ at: t, sig: sig, tried: t });
      decide(sig, t);
    }).catch(function () { /* 조회 실패: 판단 보류 — 근거 없이 경고를 내지 않는다 */ });
  }
  function safeWatch() { try { watch(); } catch (e) { /* 감시는 부가 기능: 어떤 오류도 화면 동작을 막지 않는다 */ } }

  safeWatch();
  // 탭을 오래 열어 두는 PC: 다시 볼 때마다 확인 (간격 제한은 위 캐시·tried 가 건다)
  try {
    document.addEventListener('visibilitychange', function () { if (!document.hidden) safeWatch(); });
  } catch (e) { /* 무시 */ }
})();
