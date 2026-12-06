// js/staff-ops.js 순수 함수 단위 테스트 (마커 사이를 그대로 잘라 실행).  실행: node tests/staff-ops/unit.js
const fs = require('fs'), assert = require('assert');
const src = fs.readFileSync(require('path').join(__dirname, '../../js/staff-ops.js'), 'utf8');
const a = src.indexOf('// --- staff-ops-pure-start ---'), b = src.indexOf('// --- staff-ops-pure-end ---');
assert(a > 0 && b > a, 'markers');
const F = new Function(src.slice(a, b) + '\nreturn {isNetworkFailure,loginErrorText,keepaliveVerdict,cacheUsable,cacheIsFresh,shouldWarn,safeRunUrl,generalErrorText,clockLooksWrong,combineProbes,statusMeansAnswered,HOUR,DAY};')();
let n = 0; const ok = (c, m) => { assert(c, m); n++; console.log('  ✓ ' + m); };
const H = F.HOUR, T = Date.parse('2026-12-06T06:00:00Z'), iso = ms => new Date(ms).toISOString();
const V = (sig, asOf) => F.keepaliveVerdict(sig, asOf).state;

console.log('[판정]');
ok(V({ lastSuccess: iso(T - 1 * H), lastRunAt: iso(T - 1 * H), lastConclusion: 'success' }, T) === 'ok', '1시간 전 성공 → ok');
ok(V({ lastSuccess: iso(T - 20 * H), lastRunAt: iso(T - 1 * H), lastConclusion: 'failure' }, T) === 'failing', '20시간 성공 없음 + 최근 실패 → failing');
ok(V({ lastSuccess: iso(T - 5.9 * H), lastRunAt: iso(T - 1 * H), lastConclusion: 'failure' }, T) === 'ok', '실패했지만 성공이 6시간 이내 → 아직 ok');
ok(V({ lastSuccess: iso(T - 5.9 * H), lastRunAt: iso(T - 1 * H), lastConclusion: 'failure' }, T + 0.2 * H) === 'failing', '같은 기록을 12분 뒤 기준으로 보면 failing (시간이 흐른 만큼 반영)');
ok(V({ lastSuccess: iso(T - 5.3 * 24 * H), lastRunAt: iso(T - 5.3 * 24 * H), lastConclusion: 'success' }, T) === 'ok', '점검이 5일째 안 도는 중(마지막이 성공) → ok');
ok(V({ lastSuccess: iso(T - 40 * H), lastRunAt: iso(T - 30 * H), lastConclusion: 'failure' }, T) === 'ok', '마지막 실패가 하루보다 오래됨 → 근거 부족, ok');
ok(V({ lastSuccess: null, lastRunAt: null, lastConclusion: null }, T) === 'unknown', '기록 없음 → unknown');
ok(V({ lastSuccess: iso(T - 20 * H), lastRunAt: iso(T - 1 * H), lastConclusion: 'failure', clockSkew: true }, T) === 'unknown', '기기 시계 어긋남 → unknown');
ok(V({ lastSuccess: iso(T + 3 * H), lastRunAt: iso(T + 3 * H), lastConclusion: 'success' }, T) === 'unknown', '기록이 기기 시각보다 미래 → unknown');
ok(V({ lastSuccess: iso(T - 20 * H), lastRunAt: iso(T - 1 * H), lastConclusion: 'success' }, T) === 'ok', '성공 목록이 뒤처져도 최근 완료가 성공이면 ok');
for (const c of ['timed_out', 'startup_failure']) ok(V({ lastSuccess: iso(T - 20 * H), lastRunAt: iso(T - 1 * H), lastConclusion: c }, T) === 'failing', c + ' 도 실패로 본다');
ok(V({ lastSuccess: iso(T - 20 * H), lastRunAt: iso(T - 1 * H), lastConclusion: 'cancelled' }, T) === 'ok', '취소된 실행은 실패 근거가 아님');

console.log('[검토 지적 C — 경고가 최대 3시간 늦던 문제]');
{ // 09:17 성공, 12:17 실패, 15:10 관측(5h53m → ok). 15:18 에 다시 열면?
  const s = Date.parse('2026-12-06T00:17:00Z');   // 09:17 KST
  const sig = { lastSuccess: iso(s), lastRunAt: iso(s + 3 * H), lastConclusion: 'failure' };
  const obs = s + 5 * H + 53 * 60e3, cache = { at: obs, sig, tried: obs };
  ok(V(sig, obs) === 'ok', '관측 시각(5시간 53분)에는 ok');
  ok(V(sig, obs + 8 * 60e3) === 'failing', '8분 뒤 페이지를 열면 failing 으로 판정 → 서버 직접 확인으로 넘어감');
  ok(F.cacheIsFresh(cache, obs + 5 * 60e3) === true, '6시간 전에는 재조회 안 함(요청 낭비 없음)');
  ok(F.cacheIsFresh(cache, obs + 20 * 60e3) === false, 'failing 이 된 뒤에는 20분 간격으로 GitHub 재조회');
  ok(F.cacheIsFresh({ at: obs + 15 * 60e3, sig, tried: 0 }, obs + 20 * 60e3) === true, 'failing 상태에서도 20분 안에는 재조회 안 함');
}

console.log('[캐시]');
const okSig = { lastSuccess: iso(T - 1 * H), lastRunAt: iso(T - 1 * H), lastConclusion: 'success' };
ok(F.cacheUsable(null, T) === false && F.cacheIsFresh(null, T) === false, '캐시 없음');
ok(F.cacheUsable({ at: T - 11.9 * H, sig: okSig }, T) && !F.cacheUsable({ at: T - 12.1 * H, sig: okSig }, T), '12시간까지만 사용');
ok(!F.cacheUsable({ at: T + 60e3, sig: okSig }, T), '미래 시각 캐시는 사용 안 함');
ok(!F.cacheUsable({ at: T, sig: null }, T) && !F.cacheUsable({ at: 'x', sig: okSig }, T), '형식이 깨진 캐시');
ok(F.cacheIsFresh({ at: T - 2 * H, sig: okSig }, T) && !F.cacheIsFresh({ at: T - 3.1 * H, sig: okSig }, T), '정상 기록은 3시간 간격으로 재조회');

console.log('[서버 직접 확인 3단계 — 검토 지적 B: 기기 통신 문제를 서버 탓으로 오해]');
ok(F.combineProbes(true, null, null) === true, '1차에 응답 → 응답함');
ok(F.combineProbes(null, null, null) === null, '1차 확인 불가(오프라인 표시) → 보류');
ok(F.combineProbes(false, false, null) === null, '서버 무응답 + 이 사이트에도 못 닿음 → 기기 문제일 수 있어 보류');
ok(F.combineProbes(false, null, null) === null, '서버 무응답 + 사이트 확인 불가 → 보류');
ok(F.combineProbes(false, true, true) === true, '서버 무응답 → 사이트는 닿음 → 2차에 응답 → 응답함(잠깐 끊김)');
ok(F.combineProbes(false, true, false) === false, '서버 2회 무응답 + 사이트는 닿음 → 응답 없음');
ok(F.combineProbes(false, true, null) === null, '2차 확인 불가 → 보류');
ok(F.shouldWarn('failing', false) === true, '점검 실패 중 + 서버 응답 없음 → 경고');
ok(!F.shouldWarn('failing', true) && !F.shouldWarn('failing', null) && !F.shouldWarn('ok', false) && !F.shouldWarn('unknown', false), '그 밖의 조합은 경고 없음');

console.log('[서버 확인에 돌아온 상태코드 해석 — 3차 검토 지적]');
ok([200, 204, 301, 400, 401, 403, 404, 429].every(c => F.statusMeansAnswered(c) === true), '2xx~4xx 는 "서버가 응답함" (401·403 = 접속 키 거부도 서버는 살아 있음 → 정지 경고 대상 아님)');
ok([500, 502, 503, 504, 540].every(c => F.statusMeansAnswered(c) === false), '5xx 는 "응답 없음"과 같게 봄 (복구 중·장애)');
ok([0, undefined, null, NaN, '200'].every(c => F.statusMeansAnswered(c) === false), '숫자가 아니거나 0 이면 응답으로 치지 않음');

console.log('[로그인 오류 문구]');
const L = F.loginErrorText;
for (const m of ['Load failed', 'Failed to fetch', 'NetworkError when attempting to fetch resource.']) ok(L({ name: 'AuthRetryableFetchError', status: 0, message: m }).includes('비밀번호 문제가 아닙니다'), `연결 실패(${m})`);
ok(L({ message: 'TypeError: Load failed' }).includes('연결하지 못했습니다'), 'status 없이 메시지만 있어도 연결 실패');
ok(L({ status: 400, code: 'invalid_credentials', message: 'Invalid login credentials' }) === '이메일 또는 비밀번호가 맞지 않습니다. 다시 확인해 주세요.', '틀린 비밀번호');
ok(!L({ status: 400, code: 'invalid_credentials', message: 'Invalid login credentials' }).includes('연결'), '틀린 비밀번호를 연결 문제로 말하지 않음');
ok(L({ status: 429, code: 'over_request_rate_limit', message: 'Request rate limit reached' }).includes('너무 많았습니다'), '시도 과다');
ok(L({ status: 503, message: '{}' }).includes('잠시 응답하지 않습니다'), '5xx');
ok(L({ status: 401, message: 'Invalid API key' }).includes('시스템 설정') && L({ status: 401, message: 'Invalid API key' }).includes('Invalid API key'), '키 거부 → 대표님께 전달할 원문 포함');
ok(L({ status: 400, message: 'missing email or phone' }).includes('모두 입력'), '빈 칸');
ok(L(null).includes('로그인하지 못했습니다') && L(undefined).includes('로그인하지 못했습니다') && L({}).includes('로그인하지 못했습니다'), 'null/undefined/빈 객체');

console.log('[조회·저장 오류 문구 — 검토 지적 E]');
const G = F.generalErrorText;
ok(G({ message: 'TypeError: Failed to fetch' }, '저장 실패: ').startsWith('전자계약서 시스템에 연결하지 못했습니다'), '연결 실패');
const html = G({ message: '<!DOCTYPE html><html><head><title>502 Bad Gateway</title></head><body>…</body></html>' }, '저장 실패: ');
ok(html.includes('잠시 응답하지 않습니다') && !/<|DOCTYPE/.test(html), 'HTML 오류 페이지를 화면에 쏟지 않음');
ok(G({ status: 503, message: 'Service Unavailable' }, '').includes('잠시 응답하지 않습니다'), '5xx (오류 객체에 상태코드가 있는 경우)');
// ↓ 실제 조회·저장 오류 객체에는 상태코드가 없다(2차 검토 지적). 호출부가 세 번째 인자로 넘긴다.
const E5 = [
  [{ code: 'PGRST002', message: 'Could not query the database for the schema cache. Retrying.', details: null, hint: null }, 503, '복구 직후 준비 중(503 PGRST002)'],
  [{ code: 'PGRST001', message: 'Database client error. Retrying the connection.' }, 503, '503 PGRST001'],
  [{ message: 'An invalid response was received from the upstream server' }, 502, '앞단 502(JSON)'],
  [{ message: 'The upstream server is timing out' }, 504, '앞단 504(JSON)'],
  [{ message: 'error code: 502' }, 502, '앞단 502(글자만)'],
  [{ message: '' }, 500, '본문 없는 500'],
];
for (const [e, st, label] of E5) for (const pre of ['약관 조회 오류: ', '저장 실패: ', '']) {
  const r = G(e, pre, st); assert(r.includes('잠시 응답하지 않습니다') && !/[A-Za-z]{5,}/.test(r), label + ' / ' + pre + ' → ' + r);
}
n++; console.log('  ✓ 5xx 6종 × 화면 3곳 = 18가지 모두 한글 안내(영문 원문 없음)');
ok(G({ code: 'PGRST002', message: 'Could not query the database for the schema cache. Retrying.' }, '저장 실패: ').includes('잠시 응답하지 않습니다'), '상태코드를 못 받아도 서버 준비 중 코드(PGRST000~003)는 한글 안내');
ok(G({ message: 'error code: 502' }, '').includes('잠시 응답하지 않습니다'), '상태코드를 못 받아도 "error code: 5xx" 는 한글 안내');
{ const r = G({ message: 'Invalid API key', hint: 'Double check your Supabase `anon` or `service_role` API key.' }, '저장 실패: ', 401);
  ok(r.includes('새로고침') && r.includes('Invalid API key'), '401(접속 키 거부) → 재로그인 안내 + 대표님께 전할 원문'); }
ok(G({ code: '42501', message: 'new row violates row-level security policy for table "contracts"' }, '저장 실패: ', 403).includes('로그인이 풀렸거나'), '403 + 권한 오류');
ok(G({ code: '23505', message: 'duplicate key value violates unique constraint "x"' }, '저장 실패: ', 409) === '저장 실패: duplicate key value violates unique constraint "x"', '409 등 그 밖의 4xx 는 원문 유지');
ok(G({ code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' }, '저장 실패: ', 406).startsWith('저장 실패: JSON object'), '406 은 원문 유지');
const rls = G({ code: '42501', message: 'new row violates row-level security policy for table "contracts"' }, '저장 실패: ');
ok(rls.includes('로그인이 풀렸거나') && rls.includes('새로고침') && rls.includes('row-level security'), '로그인 풀림(권한 오류) → 재로그인 안내 + 전달용 원문');
ok(G({ code: 'PGRST301', message: 'JWT expired' }, '').includes('새로고침'), '로그인 만료');
ok(G({ code: 'PGRST303', message: 'JWT expired' }, '').includes('새로고침') && G({ message: 'invalid JWT: unable to parse' }, '').includes('새로고침'), '로그인 정보 오류 변형');
ok(G({ code: '23505', message: 'duplicate key value violates unique constraint' }, '저장 실패: ') === '저장 실패: duplicate key value violates unique constraint', '그 밖의 오류는 기존대로 원문 유지');
ok(G(null, '저장 실패: ') === '저장 실패: 알 수 없는 오류' && G({}, '') === '알 수 없는 오류', 'null/빈 객체');

console.log('[기타]');
ok(F.safeRunUrl('https://github.com/wellnessmode/Nationalgym-Renew/actions/runs/123') !== null, '정상 실행 기록 주소');
for (const u of ['javascript:alert(1)', 'https://github.com/evil/x/actions/runs/1', 'https://github.com/wellnessmode/Nationalgym-Renew/actions/runs/1?x=<script>', '', null]) ok(F.safeRunUrl(u) === null, '거부: ' + JSON.stringify(u));
ok(F.clockLooksWrong(Math.floor((T + 20 * 60e3) / 1000), T) === false && F.clockLooksWrong(Math.floor((T + 20 * 60e3) / 1000), T + 5 * H) === true && F.clockLooksWrong(null, T) === false, '기기 시계 검증');
console.log(`\n단위 테스트 ${n}개 통과 ✅`);
