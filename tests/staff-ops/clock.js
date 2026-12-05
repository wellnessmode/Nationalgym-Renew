// js/staff-ops.js 전체를 가상 시계로 실행 — 며칠짜리 상황(켜 둔 화면, 긴 정지)을 재현한다. 실제 통신 없음.
// 실행: node tests/staff-ops/clock.js
const fs = require('fs'), vm = require('vm'), assert = require('assert');
const SRC = fs.readFileSync(require('path').join(__dirname, '../../js/staff-ops.js'), 'utf8');
const H = 3600e3, MIN = 60e3;
let n = 0; const ok = (c, m) => { assert(c, m); n++; console.log('  ✓ ' + m); };
const flush = async () => { for (let i = 0; i < 12; i++) await new Promise(r => setImmediate(r)); };

function world(opts) {
  const T0 = Date.parse('2026-12-10T00:00:00Z');
  const w = Object.assign({ now: T0, T0, serverUp: true, siteUp: true, onLine: true, ghMode: 'ok', hidden: false, storage: true,
    runs: [], stats: { gh: 0, probe: 0, site: 0 }, timers: [], tid: 0, banner: null, listeners: { doc: {}, win: {} }, store: {} }, opts);
  // runs: [{ at(ms), conclusion }] — GitHub 가 그 시각 이후에 보여 주는 실행 기록
  const iso = ms => new Date(ms).toISOString();
  const latest = pred => { const r = w.runs.filter(x => x.at <= w.now && pred(x)).sort((a, b) => b.at - a.at)[0];
    return r ? { run_started_at: iso(r.at), created_at: iso(r.at), conclusion: r.conclusion, html_url: 'https://github.com/wellnessmode/Nationalgym-Renew/actions/runs/' + Math.floor(r.at / 1e6) } : null; };
  const resp = (status, body, headers) => ({ ok: status >= 200 && status < 300, status, headers: { get: k => (headers || {})[k.toLowerCase()] || null }, json: async () => body });
  const fetch = (url) => {
    url = String(url);
    if (url.startsWith('https://api.github.com/')) {
      w.stats.gh++;
      if (w.ghMode === 'netfail') return Promise.reject(new TypeError('Failed to fetch'));
      if (w.ghMode === '403') return Promise.resolve(resp(403, { message: 'API rate limit exceeded' }));
      const r = /status=success/.test(url) ? latest(x => x.conclusion === 'success') : latest(() => true);
      return Promise.resolve(resp(200, { workflow_runs: r ? [r] : [] }, { 'x-ratelimit-reset': String(Math.floor((w.now + 20 * MIN) / 1000)) }));
    }
    if (url.includes('.supabase.co/')) { w.stats.probe++; return w.serverUp && w.siteUp ? Promise.resolve(resp(200, {})) : Promise.reject(new TypeError('Failed to fetch')); }
    if (url.includes('ngcheck=')) { w.stats.site++; return w.siteUp ? Promise.resolve(resp(200, {})) : Promise.reject(new TypeError('Failed to fetch')); }
    return Promise.reject(new Error('unrouted ' + url));
  };
  const mkEl = () => ({ style: {}, children: [], setAttribute() {}, appendChild(c) { this.children.push(c); }, remove() { if (w.banner === this) w.banner = null; },
    get textContent() { return this._t || ''; }, set textContent(v) { this._t = v; } });
  const host = { firstChild: null, insertBefore(box) { w.banner = box; } };
  const document = { get hidden() { return w.hidden; }, getElementById: id => (id === 'ng-ops-banner' ? w.banner : null), createElement: mkEl,
    querySelector: () => host, body: host, addEventListener: (t, f) => { (w.listeners.doc[t] = w.listeners.doc[t] || []).push(f); } };
  const localStorage = { getItem: k => { if (!w.storage) throw new Error('denied'); return k in w.store ? w.store[k] : null; },
    setItem: (k, v) => { if (!w.storage) throw new Error('denied'); w.store[k] = String(v); } };
  class FakeDate extends Date { constructor(...a) { super(...(a.length ? a : [w.now])); } static now() { return w.now; } }
  const setTimeout_ = (f, ms) => { const id = ++w.tid; w.timers.push({ id, at: w.now + (ms || 0), f }); return id; };
  const setInterval_ = (f, ms) => { const id = ++w.tid; w.timers.push({ id, at: w.now + ms, f, every: ms }); return id; };
  const clear = id => { w.timers = w.timers.filter(t => t.id !== id); };
  const window = { NG_CONTRACT_CONFIG: { SUPABASE_URL: 'https://fcawftihhpccsqvawbxi.supabase.co', SUPABASE_ANON_KEY: 'k' },
    location: { href: 'https://wellnessmode.github.io/Nationalgym-Renew/admin.html' }, console: { warn() {} },
    addEventListener: (t, f) => { (w.listeners.win[t] = w.listeners.win[t] || []).push(f); } };
  const ctx = { window, document, localStorage, navigator: { get onLine() { return w.onLine; } }, fetch, Date: FakeDate, Promise, URL, JSON, Math, String, Number, isFinite, isNaN,
    setTimeout: setTimeout_, clearTimeout: clear, setInterval: setInterval_, clearInterval: clear, console: { warn() {} } };
  if (opts && opts.noAbort) ctx.AbortController = undefined; else ctx.AbortController = AbortController;
  w.load = async () => { vm.runInNewContext(SRC, ctx); await flush(); };
  w.advance = async (ms) => {
    const target = w.now + ms;
    for (;;) {
      const next = w.timers.filter(t => t.at <= target).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      w.now = Math.max(w.now, next.at);
      if (next.every) next.at += next.every; else w.timers = w.timers.filter(t => t !== next);
      next.f(); await flush();
    }
    w.now = target; await flush();
  };
  w.fire = async (where, type, ev) => { for (const f of (w.listeners[where][type] || [])) f(ev || {}); await flush(); };
  w.tabReturn = async () => { w.hidden = false; await w.fire('doc', 'visibilitychange'); };
  w.on = () => w.banner !== null;
  w.pendingOneShot = () => w.timers.filter(t => !t.every).length;
  return w;
}
// 정지 상황의 기록: 성공 → (정지) → 3시간마다 실패
const outageRuns = (T0, lastOkAgoH, hours) => { const r = [{ at: T0 - lastOkAgoH * H, conclusion: 'success' }];
  for (let t = T0 - lastOkAgoH * H + 3 * H; t <= T0 + hours * H; t += 3 * H) r.push({ at: t, conclusion: 'failure' }); return r; };

(async () => {
  console.log('[V1] 2차 검토 지적 — 화면을 켜 둔 채 정지가 하루 넘게 이어짐 (탭을 한 번도 떠나지 않음)');
  let w = world({ serverUp: false }); w.runs = outageRuns(w.T0, 20, 80);
  await w.load(); await w.advance(10e3);
  ok(w.on(), '열자마자(약 3초 뒤) 경고 표시');
  for (const h of [12, 23, 24.5, 30, 48, 72]) { await w.advance(w.T0 + h * H - w.now); assert(w.on(), `+${h}h 에 경고가 꺼져 있음`); }
  ok(true, '+12h · +23h · +24.5h · +30h · +48h · +72h 모두 경고 유지 (이전 수정본은 21~24시간째에 저절로 꺼졌음)');
  ok(w.stats.gh / 72 <= 6.1, `GitHub 조회 시간당 평균 ${(w.stats.gh / 72).toFixed(1)}건 (한도 60건)`);
  ok(w.pendingOneShot() <= 2, '다시 확인하는 타이머가 겹쳐 쌓이지 않음');
  w.serverUp = true; const t0 = w.now; while (w.on() && w.now - t0 < 5 * MIN) await w.advance(5e3);
  ok(!w.on() && w.now - t0 <= 35e3, `72시간째에 서버 복구 → ${Math.round((w.now - t0) / 1000)}초 안에 경고 사라짐`);

  console.log('[V1-b] 같은 상황인데 GitHub 기록을 처음 한 번만 읽고 그 뒤로는 계속 못 읽음(요청 한도)');
  w = world({ serverUp: false }); w.runs = outageRuns(w.T0, 20, 80);
  await w.load(); await w.advance(10e3); w.ghMode = '403';
  for (const h of [13, 25, 49]) { await w.advance(w.T0 + h * H - w.now); assert(w.on(), `+${h}h`); }
  ok(true, '+13h(기록이 12시간보다 낡음) · +25h · +49h 에도 경고 유지 — 이 화면이 직접 확인한 정지이므로');
  w.hidden = true; await w.fire('doc', 'visibilitychange'); await w.advance(2 * H);
  const p0 = w.stats.probe, g0 = w.stats.gh; await w.advance(1 * H);
  ok(w.stats.probe === p0 && w.stats.gh === g0, '안 보는 탭에서는 1시간 동안 통신 0건');
  await w.tabReturn(); await w.advance(10e3);
  ok(w.on(), '탭으로 돌아오면 다시 확인 후 경고 유지 (낡은 기록·GitHub 403 이어도)');

  console.log('[V2] 2차 검토 지적 — 정상일 때 연 화면을 켜 둔 채, 나중에 정지가 시작됨 (탭을 한 번도 떠나지 않음)');
  w = world({}); w.runs = [{ at: w.T0 - 0.5 * H, conclusion: 'success' }, { at: w.T0 + 2.5 * H, conclusion: 'failure' }, { at: w.T0 + 5.5 * H, conclusion: 'failure' }, { at: w.T0 + 8.5 * H, conclusion: 'failure' }];
  await w.load(); await w.advance(1 * H); w.serverUp = false;
  await w.advance(w.T0 + 5.4 * H - w.now);
  ok(!w.on() && w.stats.probe === 0, '성공 후 6시간이 되기 전(+5.4h): 경고 없음, 서버 확인도 안 함');
  let seen = null; while (w.now < w.T0 + 9 * H) { await w.advance(MIN); if (w.on()) { seen = (w.now - w.T0) / H; break; } }
  ok(seen !== null && seen <= 5.5 + 0.25, `아무도 화면을 건드리지 않아도 +${seen && seen.toFixed(2)}h 에 경고가 스스로 뜸 (기준 시점 +5.5h)`);

  console.log('[V3] 2차 검토 지적 — 경고가 한 번 내려간 뒤 서버가 다시 멈춤 (켜 둔 화면)');
  w = world({ serverUp: false }); w.runs = outageRuns(w.T0, 20, 30);
  await w.load(); await w.advance(10e3); assert(w.on());
  w.serverUp = true; await w.advance(40e3);
  ok(!w.on(), '서버가 응답 → 경고 내려감');
  const pa = w.stats.probe; await w.advance(9 * MIN);
  ok(w.stats.probe - pa <= 1, `그 뒤 9분 동안 서버 확인 ${w.stats.probe - pa}건 (30초마다 계속 묻지 않음)`);
  w.serverUp = false; const t3 = w.now; while (!w.on() && w.now - t3 < 30 * MIN) await w.advance(30e3);
  ok(w.on() && w.now - t3 <= 11 * MIN, `서버가 다시 멈춤 → ${Math.round((w.now - t3) / MIN)}분 안에 경고가 다시 뜸`);

  console.log('[V4] 이 기기 인터넷만 끊김 / 다시 붙음 (정지 확인 뒤)');
  w = world({ serverUp: false }); w.runs = outageRuns(w.T0, 20, 30);
  await w.load(); await w.advance(10e3); assert(w.on());
  w.siteUp = false; await w.advance(40e3);
  ok(!w.on(), '기기 인터넷이 끊기면 판단을 보류하고 경고를 내림("휴대폰 문제가 아니니"라고 말할 수 없으므로)');
  w.siteUp = true; await w.advance(40e3);
  ok(w.on(), '인터넷이 다시 붙고 서버는 여전히 무응답 → 경고 다시 표시');
  w.onLine = false; await w.advance(40e3); ok(!w.on(), '브라우저가 오프라인으로 표시될 때도 보류');
  w.onLine = true; w.serverUp = true; await w.fire('win', 'online'); await w.advance(5e3);
  ok(!w.on(), '다시 온라인 + 서버 정상 → 경고 없음');

  console.log('[V5] 정상 상태로 하루 종일 켜 둔 화면 — 불필요한 통신이 없는가');
  w = world({}); w.runs = []; for (let t = w.T0 - 1 * H; t <= w.T0 + 26 * H; t += 3 * H) w.runs.push({ at: t, conclusion: 'success' });
  await w.load(); await w.advance(24 * H);
  ok(!w.on() && w.stats.probe === 0, '24시간 동안 경고 없음 · 서버 직접 확인 0건');
  ok(w.stats.gh <= 2 * 9, `GitHub 조회 ${w.stats.gh}건/24시간 (3시간에 한 번, 2건씩)`);

  console.log('[V6] 자동 점검이 며칠째 안 도는 상태(마지막이 성공)로 켜 둔 화면');
  w = world({}); w.runs = [{ at: w.T0 - 5 * 24 * H, conclusion: 'success' }];
  await w.load(); await w.advance(24 * H);
  ok(!w.on() && w.stats.probe === 0, '경고 없음 · 서버 직접 확인 0건 (직원 화면에는 알리지 않음)');

  console.log('[V7] 이벤트가 몰려도 다시 확인하는 흐름이 하나만 유지되는가');
  w = world({ serverUp: false }); w.runs = outageRuns(w.T0, 20, 30);
  await w.load(); await w.advance(10e3);
  for (let i = 0; i < 40; i++) { await w.fire(i % 3 ? 'doc' : 'win', i % 3 ? 'visibilitychange' : 'online'); if (i % 5 === 0) await w.advance(1500); }
  await w.advance(10e3);
  const p7 = w.stats.probe; await w.advance(5 * MIN);
  ok(w.on() && w.pendingOneShot() <= 2, '이벤트 40번 뒤에도 대기 중인 타이머는 하나뿐 · 경고 유지');
  ok(w.stats.probe - p7 <= 2 * 11, `그 뒤 5분 동안 서버 확인 ${w.stats.probe - p7}건 (30초마다 2건 = 최대 20건 수준)`);

  console.log('[V8] 저장소를 쓸 수 없는 브라우저 / 구형 브라우저(중단 기능 없음)');
  w = world({ serverUp: false, storage: false }); w.runs = outageRuns(w.T0, 20, 30);
  await w.load(); await w.advance(10e3); assert(w.on());
  const g8 = w.stats.gh; for (let i = 0; i < 20; i++) await w.tabReturn(); await w.advance(5e3);
  ok(w.on() && w.stats.gh === g8, '저장소 차단: 탭 복귀 20번에도 GitHub 추가 조회 0건 · 경고 유지');
  w = world({ serverUp: false, noAbort: true }); w.runs = outageRuns(w.T0, 20, 30);
  await w.load(); await w.advance(10e3);
  ok(w.on(), '중단 기능이 없는 브라우저에서도 동작');

  console.log(`\n가상 시계 시나리오 ${n}개 통과 ✅`);
})().catch(e => { console.error('\n❌ 실패:', e.message); process.exit(1); });
