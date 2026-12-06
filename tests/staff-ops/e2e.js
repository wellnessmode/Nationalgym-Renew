// 직원 화면 브라우저 테스트: 실제 admin.html/list.html + 실제 supabase-js 를 Chromium 에서 실행.
// 외부 통신은 전부 가로채 상황을 재현한다 (실서버·실 GitHub 로 나가지 않음). 약 5분 걸린다.
//
// 준비(1회): supabase-js 묶음 파일을 받아 이 폴더에 supabase-umd.js 로 둔다(저장소에는 넣지 않는다 → .gitignore).
//   cd "$(mktemp -d)" && npm pack @supabase/supabase-js@2 && tar xzf supabase-supabase-js-*.tgz \
//     && cp package/dist/umd/supabase.js <저장소>/tests/staff-ops/supabase-umd.js
// 실행: node tests/staff-ops/e2e.js      (playwright 는 작업 환경에 설치된 것을 쓴다)
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');

const ROOT = path.join(__dirname, '../..');
const HERE = __dirname;
if (!fs.existsSync(path.join(HERE, 'supabase-umd.js'))) { console.error('supabase-umd.js 가 없습니다. 이 파일 맨 위의 "준비" 를 먼저 실행하세요.'); process.exit(2); }
const UMD = fs.readFileSync(path.join(HERE, 'supabase-umd.js'));
const SHOTS = path.join(require('os').tmpdir(), 'ng-staff-ops-shots'); fs.mkdirSync(SHOTS, { recursive: true });
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
const CACHE_KEY = 'ng_keepalive_watch_v2';
const SB_KEY = 'sb-fcawftihhpccsqvawbxi-auth-token';

const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' });
  res.end(fs.readFileSync(p));
});

const H = 3600e3, D = 24 * H;
const ago = ms => new Date(Date.now() - ms).toISOString();
const run = (ms, conclusion) => ({ id: 1, run_started_at: ago(ms), created_at: ago(ms), conclusion, status: 'completed',
  html_url: 'https://github.com/wellnessmode/Nationalgym-Renew/actions/runs/123' });
const CORS = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
const ghHeaders = () => Object.assign({}, CORS, { 'access-control-expose-headers': 'X-RateLimit-Reset',
  'x-ratelimit-reset': String(Math.floor((Date.now() + 20 * 60e3) / 1000)) });
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
function fakeSession(expiresInSec) {
  const exp = Math.floor(Date.now() / 1000) + expiresInSec;
  const user = { id: '00000000-0000-0000-0000-0000000000aa', aud: 'authenticated', role: 'authenticated',
    email: 'ptgolf@nationalgym.kr', app_metadata: { branches: ['피티앤골프 3호점'] }, user_metadata: {} };
  return { access_token: [b64({ alg: 'HS256', typ: 'JWT' }), b64({ sub: user.id, exp, role: 'authenticated', app_metadata: user.app_metadata }), 'sig'].join('.'),
    token_type: 'bearer', expires_in: expiresInSec, expires_at: exp, refresh_token: 'fake-refresh', user };
}

// env(실행 중 바꿀 수 있음):
//   gh: { success, completed } | 'error403' | 'error404' | 'netfail'
//   sb: 'dns'(정지: 주소 조회 실패) | 'up'(정상 — 로그인은 틀린 비밀번호로 응답) | 'http500' | 'html502' | 'blip1'(첫 확인 1회만 실패)
//   site: 'up' | 'down'(이 기기가 사이트에도 못 닿음 = 기기 인터넷 문제)
async function open(browser, page_, { gh, sb, site, cache, session, viewport, noStorage, loginOk, storageState, override, loginHangFirst }) {
  const ctx = await browser.newContext({ viewport: viewport || { width: 390, height: 844 }, deviceScaleFactor: 1, locale: 'ko-KR', storageState });
  const page = await ctx.newPage();
  const env = { gh, sb, site: site || 'up', loginOk };
  const stats = { gh: 0, sbAuth: 0, probe: 0, site: 0, errors: [], unrouted: [] };
  page.on('pageerror', e => stats.errors.push(String(e)));
  await ctx.route('**/*', async route => {
    const url = route.request().url();
    if (url.startsWith('http://127.0.0.1')) {
      stats.nav = stats.nav || []; if (route.request().isNavigationRequest()) stats.nav.push(url);
      const pth = new URL(url).pathname;
      if (override && override[pth]) return route.fulfill({ status: 200, contentType: MIME[path.extname(pth)] || 'text/plain', body: override[pth] });
      if (url.includes('ngcheck=')) { stats.site++; if (env.site === 'down') return route.abort('internetdisconnected'); }
      return route.continue();
    }
    if (url.startsWith('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2')) return route.fulfill({ status: 200, contentType: 'text/javascript', body: UMD });
    if (url.startsWith('https://api.github.com/')) {
      stats.gh++;
      const g = env.gh;
      if (g === 'netfail') return route.abort('internetdisconnected');
      if (g === 'error403') return route.fulfill({ status: 403, headers: CORS, body: '{"message":"API rate limit exceeded"}' });
      if (g === 'error404') return route.fulfill({ status: 404, headers: CORS, body: '{"message":"Not Found"}' });
      const which = /status=success/.test(url) ? g.success : g.completed;
      return route.fulfill({ status: 200, headers: ghHeaders(), body: JSON.stringify({ total_count: which ? 1 : 0, workflow_runs: which ? [which] : [] }) });
    }
    if (url.includes('.supabase.co/')) {
      const isProbe = url.includes('/auth/v1/health');
      if (url.includes('/auth/v1/token')) stats.sbAuth++;
      if (url.includes('/auth/v1/logout')) (stats.logout = stats.logout || []).push(url);
      if (isProbe) stats.probe++;
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
      if (env.sb === 'dns') return route.abort('namenotresolved');
      if (env.sb === 'blip1' && isProbe && stats.probe === 1) return route.abort('connectionreset');
      if (env.sb === 'http500') return route.fulfill({ status: 500, headers: CORS, body: '{"message":"Internal Server Error"}' });
      if (env.sb === 'json503' && !url.includes('/auth/v1/')) return route.fulfill({ status: 503, headers: CORS, body: '{"code":"PGRST002","details":null,"hint":null,"message":"Could not query the database for the schema cache. Retrying."}' });
      if (env.sb === 'html502') return route.fulfill({ status: 502, headers: { 'access-control-allow-origin': '*', 'content-type': 'text/html' }, body: '<!DOCTYPE html><html><head><title>502 Bad Gateway</title></head><body><h1>Bad gateway</h1></body></html>' });
      if (isProbe) return route.fulfill({ status: 200, headers: CORS, body: '{"name":"GoTrue"}' });
      if (env.tpl && url.includes('/rest/v1/contract_templates')) return route.fulfill({ status: 200, headers: CORS, body: '[{"id":"00000000-0000-0000-0000-00000000t001","version":"2026-09-21","title":"PT 이용 약관","effective_from":"2026-09-21","branch":null}]' });
      if (url.includes('/auth/v1/token') && loginHangFirst && !stats.hung) { stats.hung = true; return; }   // 첫 로그인 요청에 끝내 답하지 않음
      if (url.includes('/auth/v1/token') && env.loginOk) { stats.loginOk = (stats.loginOk || 0) + 1; return route.fulfill({ status: 200, headers: CORS, body: JSON.stringify(fakeSession(3600)) }); }
      if (url.includes('/auth/v1/token')) return route.fulfill({ status: 400, headers: CORS, body: '{"code":400,"error_code":"invalid_credentials","msg":"Invalid login credentials"}' });
      return route.fulfill({ status: 200, headers: CORS, body: '[]' });
    }
    stats.unrouted.push(url);
    return route.abort();
  });
  if (noStorage) await ctx.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new DOMException('The operation is insecure.', 'SecurityError'); } });
  });
  const init = {};
  if (cache !== undefined) init[CACHE_KEY] = typeof cache === 'string' ? cache : JSON.stringify(cache);
  if (session) init[SB_KEY] = JSON.stringify(session);
  if (Object.keys(init).length) await ctx.addInitScript(v => { try { for (const k in v) if (localStorage.getItem(k) === null) localStorage.setItem(k, v[k]); } catch (e) {} }, init);
  await page.goto(`http://127.0.0.1:${server.address().port}/${page_}`, { waitUntil: 'networkidle' });
  return { ctx, page, stats, env };
}
const bannerNow = async page => (await page.locator('#ng-ops-banner').count()) ? (await page.locator('#ng-ops-banner').innerText()) : null;
// 경고가 떠야 하는 경우: 뜰 때까지 기다린다(서버 2회 확인 + 사이 3초 대기가 있으므로 즉시 뜨지 않는다)
async function bannerShown(page, timeout = 20000) {
  try { await page.waitForSelector('#ng-ops-banner', { timeout }); } catch (e) { return null; }
  return bannerNow(page);
}
// 경고가 없어야 하는 경우: 판단이 끝나고도 남을 시간을 기다린 뒤 확인한다
async function bannerAbsent(page, ms = 6000) { await page.waitForTimeout(ms); return (await bannerNow(page)) === null; }
const tabReturn = page => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
async function login(page, email = 'ptgolf@nationalgym.kr', pw = 'whatever') {
  await page.fill('#login-email', email); await page.fill('#login-pw', pw);
  await page.evaluate(() => { document.getElementById('login-err').textContent = ''; });
  await page.click('#btn-login');
  await page.waitForFunction(() => document.getElementById('login-err').textContent.trim().length > 0, null, { timeout: 15000 });
  return page.locator('#login-err').innerText();
}

let n = 0; const ok = (c, m) => { assert(c, m); n++; console.log('  ✓ ' + m); };
const GH_OK = { success: run(1 * H, 'success'), completed: run(1 * H, 'success') };
const GH_FAILING = { success: run(20 * H, 'success'), completed: run(1 * H, 'failure') };
const GH_STOPPED = { success: run(5.3 * D, 'success'), completed: run(5.3 * D, 'success') };
const sigBad = (lastRunUrl) => ({ lastSuccess: ago(20 * H), lastRunAt: ago(1 * H), lastConclusion: 'failure', lastRunUrl });

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch();
  try {
    console.log('\n[1] 12/5 재현 — 프로젝트 정지(주소 조회 실패) + 자동 점검도 계속 실패 (admin.html, 휴대폰 크기)');
    let s = await open(browser, 'admin.html', { gh: GH_FAILING, sb: 'dns' });
    let t1 = Date.now();
    let b = await bannerShown(s.page);
    ok(b && b.includes('시스템이 지금 응답하지 않습니다'), `상단에 "시스템이 지금 응답하지 않습니다" 경고 (열고 나서 약 ${((Date.now() - t1) / 1000).toFixed(1)}초 뒤)`);
    ok(b.includes('비밀번호나 휴대폰 문제가 아니니') && b.includes('아래는 대표님용입니다'), '직원 안내와 대표님용 안내가 구분되어 표시');
    ok(await s.page.locator('#ng-ops-banner a', { hasText: '관리 화면 열기' }).getAttribute('href') === 'https://supabase.com/dashboard/project/fcawftihhpccsqvawbxi', '"관리 화면 열기 (대표님용)" → 이 프로젝트 대시보드');
    ok(await s.page.locator('#ng-ops-banner a', { hasText: '원인 보기' }).getAttribute('href') === 'https://github.com/wellnessmode/Nationalgym-Renew/actions/runs/123', '"원인 보기 (대표님용)" → 실패한 점검 기록');
    ok(s.stats.probe === 2 && s.stats.site === 1, '경고 전에 서버 2회 + 이 사이트 1회를 직접 확인함');
    let t = await login(s.page);
    ok(t.includes('연결하지 못했습니다') && t.includes('비밀번호 문제가 아닙니다') && !/failed to fetch|load failed/i.test(t), '로그인 시도 → 한글 연결 실패 안내(영어 원문 없음)');
    ok(s.stats.errors.length === 0, '페이지 오류 없음');
    await s.page.screenshot({ path: path.join(SHOTS, '1-system-down.png') });

    console.log('\n[1-b] ★ 검토 지적 A — 화면을 그대로 켜 둔 채 서버가 복구되면 경고가 스스로 사라지는가');
    const ghBefore = s.stats.gh;
    s.env.sb = 'up';                                  // 대표님이 다른 기기에서 Restore → 서버가 살아남 (이 탭은 건드리지 않음)
    const tA = Date.now();
    await s.page.waitForSelector('#ng-ops-banner', { state: 'detached', timeout: 45000 });
    ok(true, `탭을 떠나지도 새로고침하지도 않았는데 경고가 사라짐 (복구 후 ${((Date.now() - tA) / 1000).toFixed(0)}초)`);
    ok(s.stats.gh === ghBefore, '그동안 GitHub 추가 조회 0건 (서버 직접 확인만으로 판단)');
    t = await login(s.page);
    ok(t.includes('비밀번호가 맞지 않습니다') && await bannerNow(s.page) === null, '복구 뒤 로그인 시도 → 정상 응답, 경고 없음');
    const probesAfter = s.stats.probe;
    await s.page.waitForTimeout(35000);
    ok(s.stats.probe === probesAfter, '서버가 응답한 뒤에는 반복 확인을 멈춤(불필요한 요청 없음)');
    await s.ctx.close();

    console.log('\n[1-c] 경고가 뜬 채로 계속 정지 상태 — 30초마다 다시 확인하되 경고는 유지');
    s = await open(browser, 'admin.html', { gh: GH_FAILING, sb: 'dns' });
    ok(!!(await bannerShown(s.page)), '경고 표시');
    const p0 = s.stats.probe, g0 = s.stats.gh;
    await s.page.waitForTimeout(40000);
    ok(s.stats.probe > p0 && s.stats.gh === g0 && (await bannerNow(s.page) || '').includes('응답하지 않습니다'), `40초 뒤에도 경고 유지 · 서버 재확인 ${s.stats.probe - p0}건 · GitHub 추가 조회 0건`);
    await s.ctx.close();

    console.log('\n[2] 대표님이 Restore 한 직후 — 점검 기록은 아직 "실패"지만 서버는 응답함');
    s = await open(browser, 'admin.html', { gh: GH_FAILING, sb: 'up' });
    ok(await bannerAbsent(s.page) && s.stats.probe === 1, '서버가 응답하므로 경고 없음 (서버 확인 1회로 끝)');
    await s.ctx.close();

    console.log('\n[3] 자동 점검이 5일째 안 도는 중(GitHub 예약 불안정) — 시스템은 정상');
    s = await open(browser, 'admin.html', { gh: GH_STOPPED, sb: 'up' });
    ok(await bannerAbsent(s.page), '직원 화면에는 아무 경고도 띄우지 않음(대표님 알림은 매일 점검이 담당)');
    ok(s.stats.probe === 0, '의심할 근거가 없으면 서버 직접 확인도 하지 않음');
    await s.ctx.close();

    console.log('\n[4] 이 기기만 인터넷이 안 됨 — 점검 기록은 정상');
    s = await open(browser, 'admin.html', { gh: GH_OK, sb: 'dns' });
    ok(await bannerAbsent(s.page), '경고 없음("시스템이 멈췄다"고 단정하지 않음)');
    t = await login(s.page);
    ok(t.includes('연결하지 못했습니다') && t.includes('LTE'), '로그인 시도 → 연결 실패 + 와이파이/LTE 안내');
    await s.ctx.close();

    console.log('\n[4-b] ★ 검토 지적 B — 몇 시간 전 "실패" 기록이 남아 있는데, 지금은 이 기기의 인터넷만 안 됨 (서버는 정상)');
    const nowB = Date.now();
    s = await open(browser, 'admin.html', { gh: 'netfail', sb: 'dns', site: 'down', cache: { at: nowB - 5 * H, tried: nowB - 5 * H, sig: sigBad() } });
    ok(await bannerAbsent(s.page) && s.stats.site >= 1, '이 사이트에도 못 닿으므로 기기 문제로 보고 경고하지 않음("휴대폰 문제가 아니니"라고 잘못 말하지 않음)');
    s.env.sb = 'up'; s.env.site = 'up'; s.env.gh = GH_OK;        // 인터넷이 다시 붙음
    await s.page.evaluate(() => window.dispatchEvent(new Event('online')));
    ok(await bannerAbsent(s.page) && s.stats.errors.length === 0, '인터넷이 돌아온 뒤에도 경고 없음 · 페이지 오류 없음');
    await s.ctx.close();

    console.log('\n[4-c] ★ 검토 지적 B — "실패" 기록이 남아 있고, 서버 확인이 딱 한 번만 실패(잠금 해제 직후 등)');
    s = await open(browser, 'admin.html', { gh: 'error403', sb: 'blip1', cache: { at: nowB - 3 * 60e3, tried: nowB - 3 * 60e3, sig: sigBad() } });
    ok(await bannerAbsent(s.page, 8000) && s.stats.probe === 2, '두 번째 확인에서 응답 → 경고 없음 (서버 확인 2회)');
    await s.ctx.close();

    console.log('\n[4-d] ★ 검토 지적 C — 마지막 점검이 실패였고, 그 뒤 6시간을 넘겼는데 GitHub 를 다시 못 읽음');
    {
      const obs = Date.now() - 20 * 60e3;       // 20분 전에 관측: 그때는 성공 후 5시간 50분(ok)
      const sig = { lastSuccess: new Date(obs - (5 * H + 50 * 60e3)).toISOString(), lastRunAt: new Date(obs - 2 * H).toISOString(), lastConclusion: 'failure' };
      s = await open(browser, 'admin.html', { gh: 'error403', sb: 'dns', cache: { at: obs, tried: Date.now() - 60e3, sig } });
      ok(!!(await bannerShown(s.page)), '관측 당시 "정상"이던 기록이라도 시간이 흘러 6시간을 넘겼고 서버도 응답이 없으면 경고 (3시간 기다리지 않음)');
      await s.ctx.close();
      s = await open(browser, 'admin.html', { gh: 'error403', sb: 'up', cache: { at: obs, tried: Date.now() - 60e3, sig } });
      ok(await bannerAbsent(s.page), '같은 기록이라도 서버가 응답하면 경고 없음');
      await s.ctx.close();
    }

    console.log('\n[5] 틀린 비밀번호 / 빈 칸 — 시스템 정상');
    s = await open(browser, 'admin.html', { gh: GH_OK, sb: 'up' });
    ok(await bannerAbsent(s.page, 1500) && s.stats.gh === 2, '경고 없음, GitHub 조회 2건');
    t = await login(s.page);
    ok(t === '이메일 또는 비밀번호가 맞지 않습니다. 다시 확인해 주세요.', '"이메일 또는 비밀번호가 맞지 않습니다"');
    await s.page.fill('#login-email', ''); await s.page.fill('#login-pw', ''); await s.page.click('#btn-login');
    await s.page.waitForTimeout(800);
    t = await s.page.locator('#login-err').innerText();
    ok(!/[A-Za-z]{6,}/.test(t.replace(/LTE|PC/g, '')) || t.includes('전해 주세요'), '빈 칸으로 눌러도 알아볼 수 있는 안내: ' + JSON.stringify(t.split('\n')[0]));
    ok(s.stats.errors.length === 0, '페이지 오류 없음');
    await s.ctx.close();

    console.log('\n[6] GitHub 조회 자체가 실패 (요청 한도 403 / 404 / 오프라인)');
    for (const mode of ['error403', 'error404', 'netfail']) {
      s = await open(browser, 'admin.html', { gh: mode, sb: 'dns' });
      ok(await bannerAbsent(s.page) && s.stats.errors.length === 0, `${mode}: 근거가 없으므로 경고 없음 · 페이지 오류 없음`);
      await s.ctx.close();
    }

    console.log('\n[7] 캐시');
    const now = Date.now();
    s = await open(browser, 'admin.html', { gh: GH_FAILING, sb: 'dns', cache: { at: now - 2 * H, tried: now - 2 * H, sig: { lastSuccess: ago(3 * H), lastRunAt: ago(3 * H), lastConclusion: 'success' } } });
    ok(await bannerAbsent(s.page) && s.stats.gh === 0, '2시간 전 "정상" 관측 → GitHub 재조회 0건, 경고 없음');
    await s.ctx.close();
    s = await open(browser, 'admin.html', { gh: 'error403', sb: 'dns', cache: { at: now - 3 * 60e3, tried: now - 3 * 60e3, sig: sigBad('javascript:alert(1)') } });
    b = await bannerShown(s.page);
    ok(s.stats.gh === 0 && b && b.includes('응답하지 않습니다'), '3분 전 "실패" 관측 + 지금도 응답 없음 → 재조회 없이 경고');
    ok(await s.page.locator('#ng-ops-banner a', { hasText: '원인 보기' }).getAttribute('href') === 'https://github.com/wellnessmode/Nationalgym-Renew/actions/workflows/supabase-keepalive.yml', '캐시에 심어진 javascript: 주소는 버리고 고정 주소 사용');
    await s.ctx.close();
    s = await open(browser, 'admin.html', { gh: 'error403', sb: 'up', cache: { at: now - 3 * 60e3, tried: now - 3 * 60e3, sig: sigBad() } });
    ok(await bannerAbsent(s.page), '3분 전 "실패" 관측이 있어도 지금 서버가 응답하면 경고 없음');
    await s.ctx.close();
    s = await open(browser, 'admin.html', { gh: 'error403', sb: 'dns', cache: { at: now - 13 * H, tried: now - 13 * H, sig: { lastSuccess: ago(33 * H), lastRunAt: ago(14 * H), lastConclusion: 'failure' } } });
    ok(await bannerAbsent(s.page), '13시간 전의 낡은 관측 + 새로 못 읽음 → 경고하지 않음');
    await s.ctx.close();
    s = await open(browser, 'admin.html', { gh: GH_OK, sb: 'up', cache: 'not-json{{{' });
    ok(await bannerAbsent(s.page, 1500) && s.stats.errors.length === 0 && s.stats.gh === 2, '깨진 캐시 값 → 오류 없이 새로 조회');
    await s.ctx.close();

    console.log('\n[7-b] ★ 검토 지적 D — 브라우저 저장소를 쓸 수 없는 기기 (차단 설정 등)');
    s = await open(browser, 'admin.html', { gh: GH_FAILING, sb: 'dns', noStorage: true });
    ok(!!(await bannerShown(s.page)) && s.stats.errors.length === 0, '저장소가 막혀 있어도 오류 없이 경고 표시');
    const g1 = s.stats.gh;
    for (let i = 0; i < 12; i++) { await tabReturn(s.page); await s.page.waitForTimeout(400); }
    ok(s.stats.gh === g1, `탭으로 12번 돌아와도 GitHub 추가 조회 0건 (이전에는 매번 2건씩)`);
    ok(!!(await bannerShown(s.page)), '탭으로 돌아올 때 경고가 사라졌다 말다 하지 않음(다시 확인 후 유지)');
    await s.ctx.close();
    s = await open(browser, 'admin.html', { gh: GH_OK, sb: 'up', noStorage: true });
    await s.page.waitForTimeout(800);
    for (let i = 0; i < 12; i++) { await tabReturn(s.page); await s.page.waitForTimeout(200); }
    t = await login(s.page);
    ok(s.stats.gh === 2 && s.stats.errors.length === 0 && t.includes('비밀번호가 맞지 않습니다'), '정상 상태: GitHub 조회 2건으로 끝 · 로그인 동작 정상');
    await s.ctx.close();

    console.log('\n[8] 로그인돼 있던 직원이 정지 상황에서 페이지를 엶 (저장된 로그인 유효)');
    s = await open(browser, 'admin.html', { gh: GH_FAILING, sb: 'dns', session: fakeSession(3600) });
    let t8 = Date.now();
    await s.page.waitForFunction(() => !/조회 중/.test(document.getElementById('tpl-info').textContent), null, { timeout: 60000 });
    console.log(`     (약관 조회가 실패로 끝나기까지 ${((Date.now() - t8) / 1000).toFixed(1)}초)`);
    t = await s.page.locator('#tpl-info').innerText();
    ok(await s.page.locator('#app').isVisible() && t.includes('연결하지 못했습니다') && !/failed to fetch/i.test(t), '발송 화면의 약관 조회 오류도 한글 안내: ' + JSON.stringify(t.split('\n')[0]));
    ok((await bannerShown(s.page) || '').includes('응답하지 않습니다') && s.stats.errors.length === 0, '상단 경고 함께 표시 · 페이지 오류 없음');
    await s.ctx.close();
    s = await open(browser, 'list.html', { gh: GH_FAILING, sb: 'dns', session: fakeSession(3600) });
    await s.page.waitForFunction(() => /연결|fetch|오류|error/i.test(document.querySelector('#tbl tbody').textContent), null, { timeout: 60000 });
    t = await s.page.locator('#tbl tbody').innerText();
    ok(t.includes('연결하지 못했습니다') && !/failed to fetch/i.test(t), '계약 목록 화면의 조회 오류도 한글 안내');
    await s.ctx.close();

    console.log('\n[8-b] ★ 검토 지적 E — 로그인된 직원이 목록을 여는데 서버 앞단이 오류 페이지(HTML 502)로 답함');
    s = await open(browser, 'list.html', { gh: GH_OK, sb: 'html502', session: fakeSession(3600) });
    await s.page.waitForFunction(() => /응답|연결|오류|error|html|gateway/i.test(document.querySelector('#tbl tbody').textContent), null, { timeout: 60000 });
    t = await s.page.locator('#tbl tbody').innerText();
    ok(t.includes('잠시 응답하지 않습니다') && !/DOCTYPE|<html|Bad gateway/i.test(t), '표에 HTML 원문 대신 한글 안내: ' + JSON.stringify(t.split('\n')[0]));
    ok(s.stats.errors.length === 0, '페이지 오류 없음');
    await s.ctx.close();

    console.log('\n[8-c] ★ 2차 검토 지적 — 복구 직후 서버가 "준비 중"(503, 영문 JSON)으로 답함');
    s = await open(browser, 'list.html', { gh: GH_OK, sb: 'json503', session: fakeSession(3600) });
    await s.page.waitForFunction(() => /응답|연결|오류|error|schema|Retrying/i.test(document.querySelector('#tbl tbody').textContent), null, { timeout: 60000 });
    t = await s.page.locator('#tbl tbody').innerText();
    ok(t.includes('잠시 응답하지 않습니다') && !/schema cache|Retrying/i.test(t), '계약 목록: 영문 원문 대신 한글 안내');
    await s.ctx.close();
    s = await open(browser, 'admin.html', { gh: GH_OK, sb: 'json503', session: fakeSession(3600) });
    await s.page.waitForFunction(() => !/조회 중/.test(document.getElementById('tpl-info').textContent), null, { timeout: 60000 });
    t = await s.page.locator('#tpl-info').innerText();
    ok(t.includes('잠시 응답하지 않습니다') && !/schema cache|Retrying/i.test(t) && s.stats.errors.length === 0, '발송 화면 약관 조회: 영문 원문 대신 한글 안내 · 페이지 오류 없음');
    ok(t.startsWith('약관을 불러오지 못했습니다'), '무엇이 실패했는지("약관을 불러오지 못했습니다")를 함께 표시');

    console.log('\n[8-d] ★ 3차 검토 지적 — 약관 조회가 실패한 화면을 그대로 둔 채 서버가 복구됨 → 새로고침 없이 발송이 이어지는가');
    await s.page.click('#btn-create');                       // 아직 서버가 준비 중
    await s.page.waitForFunction(() => document.getElementById('err').textContent.trim().length > 0, null, { timeout: 60000 });
    t = await s.page.locator('#err').innerText();
    ok(t.includes('약관을 불러오지 못했습니다') && t.includes('잠시 응답하지 않습니다') && !t.includes('약관을 먼저 등록'), '아직 복구 전에 누르면: "약관을 먼저 등록하세요"가 아니라 "불러오지 못했습니다 … 잠시 뒤 다시"');
    s.env.sb = 'up'; s.env.tpl = true;                       // 서버 복구
    await s.page.click('#btn-create');
    await s.page.waitForFunction(() => /활성 약관:/.test(document.getElementById('tpl-info').textContent), null, { timeout: 60000 });
    await s.page.waitForFunction(() => document.getElementById('err').textContent.trim().length > 0, null, { timeout: 15000 });
    t = await s.page.locator('#err').innerText();
    ok(t === '이름과 휴대폰은 필수입니다.', '복구 뒤 다시 누르면 약관을 자동으로 다시 불러오고 다음 단계(입력 확인)로 넘어감: ' + JSON.stringify(t));
    ok((await s.page.locator('#tpl-info').innerText()).includes('PT 이용 약관') && s.stats.errors.length === 0, '약관 표시도 "✓ 활성 약관"으로 바뀜 · 페이지 오류 없음');
    await s.ctx.close();

    console.log('\n[9] 저장된 로그인이 만료된 직원이 정지 상황에서 페이지를 엶 (12/5 실제 장애 때의 상황)');
    s = await open(browser, 'admin.html', { gh: GH_FAILING, sb: 'dns', session: fakeSession(-7200) });
    const t0 = Date.now();
    await s.page.waitForFunction(() => document.getElementById('login').style.display === 'block', null, { timeout: 90000 });
    await s.page.waitForTimeout(500);
    t = await s.page.locator('#login-err').innerText();
    console.log(`     (로그인 창이 뜨기까지 ${((Date.now() - t0) / 1000).toFixed(1)}초, 표시 문구: ${JSON.stringify(t.split('\n')[0])})`);
    ok(t.includes('연결하지 못했습니다') && t.includes('비밀번호 문제가 아닙니다'), '비밀번호를 치기 전에 이미 "연결하지 못했습니다 (비밀번호 문제가 아닙니다)" 표시');
    ok(s.stats.errors.length === 0, '페이지 오류 없음');
    await s.ctx.close();

    console.log('\n[10] list.html (계약 목록 화면) 로그인 화면');
    s = await open(browser, 'list.html', { gh: GH_FAILING, sb: 'dns' });
    ok((await bannerShown(s.page) || '').includes('응답하지 않습니다'), '시스템 멈춤 경고 표시');
    t = await login(s.page);
    ok(t.includes('연결하지 못했습니다') && s.stats.errors.length === 0, '로그인 시도 → 연결 실패 안내 · 페이지 오류 없음');
    s.env.sb = 'up';
    await s.page.waitForSelector('#ng-ops-banner', { state: 'detached', timeout: 45000 });
    ok(true, 'list.html 에서도 서버 복구 뒤 경고가 스스로 사라짐');
    await s.ctx.close();
    s = await open(browser, 'list.html', { gh: GH_OK, sb: 'up' });
    t = await login(s.page);
    ok(await bannerNow(s.page) === null && t.includes('비밀번호가 맞지 않습니다'), '정상일 때 경고 없음 · 틀린 비밀번호 안내');
    await s.ctx.close();

    console.log('\n[11] 서버 500 오류 / PC 화면 폭');
    s = await open(browser, 'admin.html', { gh: GH_OK, sb: 'http500', viewport: { width: 1280, height: 800 } });
    t = await login(s.page);
    ok(t.includes('잠시 응답하지 않습니다') || t.includes('연결하지 못했습니다'), '500 → ' + JSON.stringify(t.split('\n')[0]));
    await s.ctx.close();
    s = await open(browser, 'admin.html', { gh: GH_FAILING, sb: 'dns', viewport: { width: 1280, height: 800 } });
    await bannerShown(s.page);
    const box = await s.page.locator('#ng-ops-banner').boundingBox(), cont = await s.page.locator('.container').boundingBox();
    ok(box && box.width <= cont.width + 1 && box.y < 200, 'PC 폭에서도 컨테이너 안 상단에 배치');
    await s.ctx.close();

    console.log('\n[12-a] 로그아웃은 이 기기만 (대표 결정 2026-12-06)');
    for (const pg of ['admin.html', 'list.html']) {
      s = await open(browser, pg, { gh: GH_OK, sb: 'up', session: fakeSession(3600) });
      await s.page.waitForSelector('#app', { state: 'visible', timeout: 30000 });
      s.page.once('dialog', d => d.accept());          // "로그아웃 하시겠습니까?" 확인창 → 확인
      await s.page.click('#btn-logout');
      await s.page.waitForSelector('#login', { state: 'visible', timeout: 15000 });
      const lo = s.stats.logout || [];
      const left = await s.page.evaluate(k => localStorage.getItem(k), SB_KEY);
      ok(lo.length === 1 && /[?&]scope=local\b/.test(lo[0]) && left === null && s.stats.errors.length === 0,
        `${pg}: 로그아웃 요청이 "이 기기만"(scope=local) · 이 기기의 로그인 정보 삭제 · 로그인 화면으로 돌아감`);
      await s.ctx.close();
    }

    console.log('\n[13] 로그인 상태 유지 (2026-12-06 대표 요청)');
    {
      const saved = pg => pg.evaluate(k => localStorage.getItem(k) !== null, SB_KEY);
      const flag = pg => pg.evaluate(() => localStorage.getItem('ng_keep_login'));
      const appShown = pg => pg.locator('#app').isVisible();
      const waitApp = pg => pg.waitForSelector('#app', { state: 'visible', timeout: 30000 });
      const waitLogin = pg => pg.waitForSelector('#login', { state: 'visible', timeout: 30000 });
      const fillLogin = async pg => { await pg.fill('#login-email', 'ptgolf@nationalgym.kr'); await pg.fill('#login-pw', 'x'); };
      // 브라우저를 완전히 껐다 켬 = 이 기기에 저장된 것(localStorage·만료일 있는 쿠키)만 남고, 만료일 없는 쿠키는 사라짐
      const restart = async (s0, pg, extra) => {
        const st = await s0.ctx.storageState(); await s0.ctx.close();
        st.cookies = st.cookies.filter(c => c.expires > 0);
        return open(browser, pg, Object.assign({ gh: GH_OK, sb: 'up', loginOk: true, storageState: st }, extra || {}));
      };

      // A. 기본(체크됨) + 엔터로 로그인 → 브라우저를 껐다 켜도 로그인 유지
      let s = await open(browser, 'admin.html', { gh: GH_OK, sb: 'up', loginOk: true });
      await waitLogin(s.page);
      ok(await s.page.locator('#login-keep').isChecked(), '로그인 화면의 "로그인 상태 유지"는 처음부터 체크돼 있음');
      await fillLogin(s.page); await s.page.press('#login-pw', 'Enter'); await waitApp(s.page);
      ok(s.stats.loginOk === 1, '비밀번호 칸에서 엔터를 누르면 로그인됨 (요청 1번, 중복 없음)');
      ok(await saved(s.page) && await flag(s.page) === null, '로그인 정보가 이 기기에 저장됨');
      s = await restart(s, 'admin.html'); await waitApp(s.page);
      ok(await appShown(s.page) && !s.stats.loginOk, '브라우저를 껐다 켜도 비밀번호 없이 바로 발송 화면');
      await s.page.goto(s.page.url().replace('admin.html', 'list.html')); await waitApp(s.page);
      ok(await appShown(s.page), '계약 목록 화면도 로그인된 상태');
      await s.ctx.close();

      // B. 체크를 빼고 로그인(공용 기기) → 새로고침·화면 이동·새 탭 모두 유지, 브라우저를 끄면 로그아웃
      s = await open(browser, 'list.html', { gh: GH_OK, sb: 'up', loginOk: true });
      await waitLogin(s.page);
      await s.page.uncheck('#login-keep'); await fillLogin(s.page);
      await s.page.click('#btn-login'); await waitApp(s.page);
      ok(await flag(s.page) === '0', '체크를 빼고 로그인하면 "브라우저를 닫으면 로그아웃"으로 표시됨');
      await s.page.reload(); await waitApp(s.page);
      ok(await appShown(s.page), '새로고침해도 로그인 유지');
      await s.page.click('a[href="./admin.html"]'); await waitApp(s.page);
      ok(await appShown(s.page), '같은 창에서 발송 화면으로 이동해도 로그인 유지');
      { const p2 = await s.ctx.newPage(); await p2.goto(s.page.url().replace('admin.html', 'list.html')); await waitApp(p2);
        ok(await appShown(p2), '새 탭으로 계약 목록을 열어도 로그인된 상태(탭끼리 같은 로그인)'); await p2.close(); }
      s = await restart(s, 'admin.html'); await waitLogin(s.page);
      ok(await s.page.locator('#login').isVisible() && !(await appShown(s.page)) && !(await saved(s.page)), '브라우저를 껐다 켜면 로그아웃돼 있고, 저장된 로그인도 지워짐');
      ok(!(await s.page.locator('#login-keep').isChecked()), '로그인 화면의 체크 해제 상태도 기억함');

      // C. 틀린 비밀번호로는 선택이 바뀌지 않음
      s.env.loginOk = false;
      await s.page.check('#login-keep'); await fillLogin(s.page); await s.page.click('#btn-login');
      await s.page.waitForFunction(() => document.getElementById('login-err').textContent.trim().length > 0, null, { timeout: 15000 });
      ok(await flag(s.page) === '0', '체크하고 틀린 비밀번호로 실패하면 이전 선택(해제)이 그대로 남음');

      // D. 다시 체크하고 로그인 → 원래대로 유지
      s.env.loginOk = true;
      await s.page.click('#btn-login'); await waitApp(s.page);
      ok(await saved(s.page) && await flag(s.page) === null, '다시 체크하고 로그인하면 원래대로(유지) 저장');
      s = await restart(s, 'list.html'); await waitApp(s.page);
      ok(await appShown(s.page) && s.stats.errors.length === 0, '껐다 켜도 로그인 유지 · 페이지 오류 없음');
      await s.ctx.close();

      // E. 탭 두 개가 같은 로그인을 씀: 한 탭에서 로그아웃하면 다른 탭도 다시 열 때 로그아웃 (체크 해제 상태에서도)
      s = await open(browser, 'admin.html', { gh: GH_OK, sb: 'up', loginOk: true });
      await waitLogin(s.page); await s.page.uncheck('#login-keep'); await fillLogin(s.page);
      await s.page.click('#btn-login'); await waitApp(s.page);
      { const p2 = await s.ctx.newPage(); await p2.goto(s.page.url().replace('admin.html', 'list.html')); await waitApp(p2);
        p2.once('dialog', d => d.accept()); await p2.click('#btn-logout'); await waitLogin(p2);
        await s.page.reload(); await waitLogin(s.page);
        ok(!(await appShown(s.page)), '목록 탭에서 로그아웃 → 발송 탭도 다시 열면 로그아웃돼 있음'); await p2.close(); }
      await s.ctx.close();

      // F. 로그인 버튼을 빠르게 여러 번 눌러도 로그인 요청은 한 번
      s = await open(browser, 'admin.html', { gh: GH_OK, sb: 'up', loginOk: true });
      await waitLogin(s.page); await fillLogin(s.page);
      await s.page.evaluate(() => { const b = document.getElementById('btn-login'); b.click(); b.click(); b.click(); });
      await waitApp(s.page); await s.page.waitForTimeout(500);
      ok(s.stats.loginOk === 1, '로그인 버튼 연타 → 로그인 요청 1번');
      await s.ctx.close();

      // G. 쿠키를 쓸 수 없는 브라우저에서 체크를 빼고 로그인 → 화면 이동 때마다 로그아웃되지 않음
      s = await open(browser, 'admin.html', { gh: GH_OK, sb: 'up', loginOk: true });
      await s.ctx.addInitScript(() => Object.defineProperty(Document.prototype, 'cookie', { configurable: true, get() { return ''; }, set() {} }));
      await s.page.reload(); await waitLogin(s.page);
      await s.page.uncheck('#login-keep'); await fillLogin(s.page); await s.page.click('#btn-login'); await waitApp(s.page);
      await s.page.goto(s.page.url().replace('admin.html', 'list.html')); await waitApp(s.page);
      ok(await appShown(s.page) && await flag(s.page) === null, '쿠키가 막힌 브라우저: 체크를 빼도 화면 이동 때 로그아웃되지 않음(유지로 처리)');
      await s.ctx.close();

      // I·J. 배포 직후 몇 분간 옛 파일과 새 파일이 섞여도(브라우저 캐시) 로그인이 되고, 비밀번호가 주소에 찍히지 않음
      let old = null;
      try { const cp = require('child_process'); const g = f => cp.execSync('git show 93aedae:' + f, { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString();
        old = { admin: g('admin.html'), list: g('list.html'), adminJs: g('js/admin.js'), listJs: g('js/list.js'), sb: g('js/supabase.js') }; } catch (e) { console.log('     (이전 버전 파일을 git 에서 못 읽어 I·J 생략)'); }
      if (old) {
        for (const [pg, js, oldJs] of [['admin.html', '/js/admin.js', old.adminJs], ['list.html', '/js/list.js', old.listJs]]) {
          s = await open(browser, pg, { gh: GH_OK, sb: 'up', loginOk: true, override: { [js]: oldJs, '/js/supabase.js': old.sb } });
          await waitLogin(s.page); await fillLogin(s.page); await s.page.click('#btn-login'); await waitApp(s.page);
          ok(!s.stats.nav.some(u => /password=|email=/.test(u)) && s.stats.loginOk === 1 && s.stats.errors.length === 0, `${pg}: 새 화면 + 옛 스크립트 → 로그인됨 · 비밀번호가 주소에 안 찍힘`);
          await s.ctx.close();
          s = await open(browser, pg, { gh: GH_OK, sb: 'up', loginOk: true, override: { ['/' + pg]: pg === 'admin.html' ? old.admin : old.list } });
          await waitLogin(s.page); await fillLogin(s.page); await s.page.click('#btn-login'); await waitApp(s.page);
          ok(s.stats.loginOk === 1 && s.stats.errors.length === 0, `${pg}: 옛 화면 + 새 스크립트 → 로그인됨 · 페이지 오류 없음`);
          await s.ctx.close();
        }
      }

      // K. 로그인 요청에 서버가 끝내 답하지 않음 → 15초 뒤 다시 누를 수 있고, 다시 누르면 로그인됨
      s = await open(browser, 'admin.html', { gh: GH_OK, sb: 'up', loginOk: true, loginHangFirst: true });
      await waitLogin(s.page); await fillLogin(s.page); await s.page.click('#btn-login');
      await s.page.waitForTimeout(2000);
      ok(await s.page.locator('#btn-login').isDisabled(), '응답을 기다리는 동안 버튼은 잠김(중복 방지)');
      await s.page.waitForFunction(() => !document.getElementById('btn-login').disabled, null, { timeout: 20000 });
      ok((await s.page.locator('#login-err').innerText()).includes('다시 눌러'), '15초가 지나면 버튼이 다시 눌리고 "다시 눌러 주세요" 안내');
      await s.page.click('#btn-login'); await waitApp(s.page);
      ok(s.stats.loginOk === 1 && s.stats.errors.length === 0, '다시 누르면 로그인됨 · 페이지 오류 없음');
      await s.ctx.close();

      // H. 예전부터 로그인돼 있던 기기(이번 변경 전 저장된 로그인) → 그대로 유지
      s = await open(browser, 'admin.html', { gh: GH_OK, sb: 'up', session: fakeSession(3600) }); await waitApp(s.page);
      ok(await appShown(s.page), '이미 로그인돼 있던 기기는 다시 로그인할 필요 없음');
      await s.ctx.close();
    }

    console.log('\n[12] staff-ops.js 가 로드되지 않아도 기존대로 동작 (안전장치)');
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(String(e)));
    await ctx.route('**/*', route => {
      const url = route.request().url();
      if (url.includes('/js/staff-ops.js')) return route.abort();
      if (url.startsWith('http://127.0.0.1')) return route.continue();
      if (url.startsWith('https://cdn.jsdelivr.net/')) return route.fulfill({ status: 200, contentType: 'text/javascript', body: UMD });
      if (url.includes('.supabase.co/')) return route.fulfill({ status: 400, headers: CORS, body: '{"code":400,"error_code":"invalid_credentials","msg":"Invalid login credentials"}' });
      return route.abort();
    });
    await page.goto(`http://127.0.0.1:${server.address().port}/admin.html`, { waitUntil: 'networkidle' });
    t = await login(page);
    ok(t === 'Invalid login credentials' && errs.length === 0, '보조 파일 없이도 로그인 오류가 (기존 원문으로) 표시되고 페이지 오류 없음');
    await ctx.close();

    console.log(`\nE2E ${n}개 통과 ✅`);
  } finally { await browser.close(); server.close(); }
})().catch(e => { console.error('\n❌ 실패:', e.message); process.exit(1); });
