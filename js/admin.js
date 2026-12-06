// 내셔널짐 전자계약서 — 관리자 발송 (v2 Enterprise)
(function () {
'use strict';
const $ = id => document.getElementById(id);
const cfg = window.NG_CONTRACT_CONFIG;
let session = null;
let activeTemplate = null;

// 생년월일 정규화 (sign.js 와 동일 규칙): "19890803" / "1989-08-03" / "1989.08.03" 등을
// "YYYY-MM-DD" 로 변환. 잘못된 날짜(예: 2/30)는 null.
function normalizeBirth(raw) {
  const s = String(raw || '').trim();
  const digits = s.replace(/[^0-9]/g, '');
  let y, m, d;
  if (/^[0-9]{8}$/.test(digits)) {
    y = digits.slice(0, 4); m = digits.slice(4, 6); d = digits.slice(6, 8);
  } else {
    const mt = s.match(/^([0-9]{4})[.\-/]([0-9]{1,2})[.\-/]([0-9]{1,2})$/);
    if (!mt) return null;
    y = mt[1]; m = mt[2].padStart(2, '0'); d = mt[3].padStart(2, '0');
  }
  const yi = +y, mi = +m, di = +d;
  if (yi < 1900 || yi > 2026 || mi < 1 || mi > 12 || di < 1 || di > 31) return null;
  const dt = new Date(yi, mi - 1, di);
  if (dt.getFullYear() !== yi || dt.getMonth() !== mi - 1 || dt.getDate() !== di) return null;
  return y + '-' + m + '-' + d;
}

function bizForBranch(branch) {
  const map = cfg.BUSINESS_BY_BRANCH || {};
  return map[branch] || cfg.BUSINESS || {};
}

// 지점별 발송 가능 약관 종류 (config.js). 미정의 지점은 안전하게 전체 허용.
function allowedTypesForBranch(branch) {
  const map = cfg.CONTRACT_TYPES_BY_BRANCH || {};
  return (map[branch] && map[branch].length) ? map[branch] : ['pt', 'golf', 'combo'];
}

// 지점별 상품 드롭다운 목록. PT 전용 지점(용산·서초) → PT 상품만, 피티앤골프 3호점 → 전부.
function productsForBranch(branch) {
  const types = allowedTypesForBranch(branch);
  const ptOK = types.indexOf('pt') >= 0 || types.indexOf('combo') >= 0;
  const golfOK = types.indexOf('golf') >= 0 || types.indexOf('combo') >= 0;
  return (cfg.PRODUCTS || []).filter(p =>
    p.cat === 'pt'   ? ptOK :
    p.cat === 'golf' ? golfOK :
    p.cat === 'etc'  ? golfOK :   // 사물함 등 기타: 골프 취급 지점(3호점)에서만. PT 전용 지점은 전용 사물함칸 사용
    true
  );
}

// 선택된 지점에 맞춰 '약관 종류' 드롭다운을 다시 구성 (기존 선택이 유효하면 유지, 아니면 첫 항목)
function refreshTypeOptions() {
  const sel = $('t-type');
  const prev = sel.value;
  const types = allowedTypesForBranch($('branch').value);
  const labels = cfg.CONTRACT_TYPE_LABELS || { pt: 'PT 단독', golf: '골프 단독', combo: 'PT + 골프 통합' };
  sel.innerHTML = types.map(t =>
    '<option value="' + t + '">' + escapeHTML(labels[t] || t) + '</option>').join('');
  sel.value = types.indexOf(prev) >= 0 ? prev : types[0];
}

function showLogin() {
  $('login').style.display='block'; $('app').style.display='none';
  syncKeepBox();
}
function showApp() {
  $('login').style.display='none'; $('app').style.display='block';
  $('who').textContent = session?.user?.email || '';
}

// 약관을 못 불러온 이유(서버 오류 등). 비어 있으면 '불러왔지만 활성 약관이 없음' 또는 정상.
let templateError = '';
async function refreshTemplate() {
  templateError = '';
  const type = $('t-type').value;
  const branch = $('branch').value;
  $('tpl-info').textContent = '약관 정보 조회 중...';
  // 1순위: 해당 지점 전용 활성 약관, 2순위: 공통(branch IS NULL) 활성 약관
  const { data, error, status } = await sb.from('contract_templates')
    .select('id,version,title,effective_from,branch')
    .eq('contract_type', type).eq('is_active', true)
    .or('branch.eq.' + branch + ',branch.is.null')
    .order('branch', { ascending: false, nullsFirst: false })   // 지점 일치(non-null) 먼저
    .order('effective_from', { ascending: false }).limit(1);
  if (error) {
    // 무엇이 실패했는지 항상 밝힌다(안내 문구가 한글로 바뀌어도 "약관"이라는 말이 빠지지 않게)
    templateError = '약관을 불러오지 못했습니다. ' + (window.ngErrorText ? window.ngErrorText(error, '', status) : error.message);
    $('tpl-info').textContent = templateError; activeTemplate = null; return;
  }
  if (!data || !data.length) { $('tpl-info').textContent = '활성 약관 없음. supabase_schema.sql 의 시드를 실행하세요.'; activeTemplate = null; return; }
  activeTemplate = data[0];
  const scope = activeTemplate.branch
    ? '<span class="badge-info" style="background:#fff3cd;color:#996600">' + escapeHTML(activeTemplate.branch) + ' 전용</span>'
    : '<span class="badge-info">공통</span>';
  $('tpl-info').innerHTML =
    '✓ 활성 약관: <b>' + escapeHTML(activeTemplate.title) + '</b> '
    + '<span class="badge-info">v' + escapeHTML(activeTemplate.version) + '</span> '
    + scope
    + ' · 시행일 ' + new Date(activeTemplate.effective_from).toLocaleDateString('ko-KR');
}

function escapeHTML(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c =>
    ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

// 로그인 직원이 발송 가능한 지점 (JWT app_metadata 기반; admin 이면 전체)
// 타 지점 발송은 RLS with check 가 최종 차단, 이 목록은 UI 잠금용.
function allowedBranches() {
  const meta = (session && session.user && session.user.app_metadata) || {};
  if (meta.role === 'admin') return (cfg.BRANCHES || []).slice();
  return Array.isArray(meta.branches) ? meta.branches.slice() : [];
}

// 로그인 후 발송 지점 드롭다운 구성 + 약관 종류 초기화 (세션 확정 후 호출)
function populateBranches() {
  const mine = allowedBranches();
  $('branch').innerHTML = mine.length
    ? mine.map(b => '<option>' + escapeHTML(b) + '</option>').join('')
    : '<option value="">(지점 미지정 — 관리자에게 권한 요청)</option>';
  refreshTypeOptions();   // 선택된 지점에 맞는 약관 종류로 초기화
}

async function init() {
  const { data, error } = await sb.auth.getSession();
  session = data.session;
  if (session) { populateBranches(); showApp(); await refreshTemplate(); } else { showLogin(); }
  // 저장된 로그인을 서버에 연결하지 못해 복원하지 못한 경우: 빈 로그인 창만 보이면 비밀번호 문제로 오해한다
  if (!session && error && window.ngShowLoginError) window.ngShowLoginError($('login-err'), error);
  renderItems();
}

// ── 로그인 ─────────────────────────────────────────────────────────────────
// 로그인 카드가 <form> 이면 엔터·버튼 모두 제출로 들어오고, 배포 직후 옛 화면(<div>)이 남아 있으면 버튼으로 받는다.
// 서버가 끝내 답하지 않아도 15초 뒤에는 다시 누를 수 있게 한다(가장 최근 시도의 결과만 반영).
let loginSeq = 0, loginBusy = false;
async function doLogin(ev) {
  if (ev && ev.preventDefault) ev.preventDefault();   // 화면을 새로 불러오지 않는다
  if (loginBusy) return;                               // 로그인 중 중복 제출 방지
  const email = $('login-email').value.trim();
  const pw = $('login-pw').value;
  const keepEl = $('login-keep');
  const keep = keepEl ? keepEl.checked : true;
  $('login-err').textContent = '';
  const my = ++loginSeq;
  loginBusy = true; $('btn-login').disabled = true;
  const slow = setTimeout(() => {
    if (my !== loginSeq) return;
    loginBusy = false; $('btn-login').disabled = false;
    $('login-err').textContent = '응답이 없습니다. 인터넷 연결을 확인하고 [로그인]을 다시 눌러 주세요. (비밀번호 문제가 아닙니다)';
  }, 15000);
  let data, error;
  try { ({ data, error } = await sb.auth.signInWithPassword({ email, password: pw })); }
  finally { clearTimeout(slow); if (my === loginSeq) { loginBusy = false; $('btn-login').disabled = false; } }
  if (my !== loginSeq) return;                         // 더 새로운 시도가 있다
  // 'Load failed' 같은 원문 대신 알아볼 수 있는 안내로 (js/staff-ops.js)
  if (error) { if (window.ngShowLoginError) window.ngShowLoginError($('login-err'), error); else $('login-err').textContent = error.message; return; }
  // '로그인 상태 유지' 선택은 로그인에 성공했을 때만 반영 (js/supabase.js)
  if (window.ngSetKeepLogin) window.ngSetKeepLogin(keep);
  session = data.session; populateBranches(); showApp(); await refreshTemplate();
}
if ($('login').tagName === 'FORM') $('login').onsubmit = doLogin; else $('btn-login').onclick = doLogin;
function syncKeepBox() { const k = $('login-keep'); if (k && window.ngKeepLogin) k.checked = window.ngKeepLogin(); }   // 지난번 선택 표시

$('btn-logout').onclick = async () => {
  // 실수 로그아웃 방지 — 의도적으로만 (다시 로그인하려면 아이디·비번 필요)
  if (!confirm('로그아웃 하시겠습니까?\n다시 로그인하려면 아이디·비밀번호가 필요합니다.')) return;
  // 이 기기만 로그아웃한다. 지점 계정을 여러 기기가 함께 쓰므로, 기본값(전 기기 로그아웃)이면
  // 한 곳에서 로그아웃할 때 다른 기기까지 풀린다. (대표 결정 2026-12-06)
  await sb.auth.signOut({ scope: 'local' }); session = null; showLogin();
};
$('t-type').onchange = refreshTemplate;
$('branch').onchange = async () => { refreshTypeOptions(); renderItems(); await refreshTemplate(); };

function fmtDate(d) {
  const pad = n => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}

// 이용 시작일 입력 시 레슨 유효기간(1년) 기준 이용 종료일 + 짐 이용권 종료일 자동 계산.
// 직원이 종료일을 직접 수정한 경우(dataset.touched)엔 덮어쓰지 않음.
function recalcGymEnd() {
  const s = $('period-start').value;
  const days = Number($('gym-days').value || 0);
  if (!s || !days) return;
  const d = new Date(s + 'T00:00:00');
  if (isNaN(d.getTime())) return;
  d.setDate(d.getDate() + days - 1);   // 시작일 포함 N일
  if (!$('gym-end').dataset.touched) $('gym-end').value = fmtDate(d);
}
$('period-start').oninput = () => {
  const s = $('period-start').value;
  if (!s) return;
  const d = new Date(s + 'T00:00:00');
  if (isNaN(d.getTime())) return;
  d.setFullYear(d.getFullYear() + 1);
  d.setDate(d.getDate() - 1);   // 시작일 포함 정확히 1년 (예: 6/24 → 이듬해 6/23)
  if (!$('period-end').dataset.touched) $('period-end').value = fmtDate(d);
  recalcGymEnd();
};
$('period-end').oninput = () => { $('period-end').dataset.touched = '1'; };
$('gym-days').oninput  = () => { $('gym-days').dataset.touched = '1'; recalcGymEnd(); };
$('gym-end').oninput   = () => { $('gym-end').dataset.touched = '1'; };

// --- items ---
// 상품은 config.js 의 PRODUCTS 드롭다운에서 선택 (직접 입력도 가능)
const items = [];
function renderItems() {
  const root = $('items');
  root.innerHTML = '';
  const products = productsForBranch($('branch').value);
  items.forEach((it, i) => {
    const div = document.createElement('div');
    div.className = 'item-row';
    const isCustom = !!it.name && !products.some(p => p.name === it.name);
    const opts =
      '<option value="">— 상품 선택 —</option>' +
      products.map((p, pi) =>
        '<option value="' + pi + '"' + (p.name === it.name ? ' selected' : '') + '>' + escapeHTML(p.name) + '</option>'
      ).join('') +
      '<option value="custom"' + (isCustom ? ' selected' : '') + '>직접 입력</option>';
    div.innerHTML =
      '<label>상품 <select data-k="product">' + opts + '</select></label>' +
      '<label>횟수/기간 <input data-k="qty" type="text" placeholder="예: 30회 / 4개월"></label>' +
      '<label>금액(원) <input data-k="price" type="number" min="0"></label>' +
      '<button class="btn-ghost rm" data-rm="' + i + '">삭제</button>' +
      '<label class="custom-name" style="grid-column:1/-1;' + (isCustom ? '' : 'display:none') + '">항목명 직접 입력 <input data-k="name" type="text" placeholder="예: 프로모션 패키지"></label>';

    const sel = div.querySelector('select[data-k=product]');
    const nameLabel = div.querySelector('.custom-name');
    const nameInput = nameLabel.querySelector('input');
    const qtyInput = div.querySelector('input[data-k=qty]');

    sel.onchange = () => {
      if (sel.value === 'custom') {
        nameLabel.style.display = '';
        items[i].name = nameInput.value;
        nameInput.focus();
      } else if (sel.value === '') {
        nameLabel.style.display = 'none';
        items[i].name = '';
      } else {
        const p = products[Number(sel.value)];
        nameLabel.style.display = 'none';
        items[i].name = p.name;
        if (p.qty) { items[i].qty = p.qty; qtyInput.value = p.qty; }
        // PT 상품의 무료 짐 이용권 일수 자동 채움 (직원 미수정 시에만)
        if (p.gym_days && !$('gym-days').dataset.touched) {
          $('gym-days').value = p.gym_days;
          recalcGymEnd();
        }
      }
    };

    div.querySelectorAll('input').forEach(inp => {
      inp.value = it[inp.dataset.k] != null ? it[inp.dataset.k] : '';
      inp.oninput = () => {
        items[i][inp.dataset.k] = inp.type === 'number' ? Number(inp.value) : inp.value;
        recalcTotal();
      };
    });
    div.querySelector('[data-rm]').onclick = () => { items.splice(i, 1); renderItems(); recalcTotal(); };
    root.appendChild(div);
  });
}
function recalcTotal() {
  const sum = items.reduce((s, it) => s + (Number(it.price) || 0), 0);
  if (!$('total').dataset.touched) $('total').value = sum;
  syncInstallment();          // 항목 금액으로 총액이 바뀌면 분납 금액·비고도 따라가야 함
}
$('total').oninput = () => { $('total').dataset.touched = '1'; syncInstallment(); };
$('btn-add-item').onclick = () => { items.push({ name:'', qty:'', price:0 }); renderItems(); };

// --- 분납(2회) 헬퍼 ---------------------------------------------------------
// 약관 제5조(분납)가 미납 시 보류·환급 기준을 규정하므로, 비고란에는 "일정"만 정형 블록으로 남긴다.
// 순수 함수(검증·문구)는 마커 사이에 두어 node 로 그대로 테스트한다 (DOM 의존 없음).
// --- installment-pure-start ---
function fmtDot(iso) { return iso ? String(iso).replace(/-/g, '.') : ''; }
function won(n) { return Number(n || 0).toLocaleString() + '원'; }
// 오류 메시지 문자열 반환, 정상이면 null. inst=null 이면 분납 아님.
function validateInstallment(inst, total) {
  if (!inst) return null;
  if (!(inst.a1 > 0) || !(inst.a2 > 0)) return '분납 1차·2차 금액을 모두 입력하세요.';
  if (inst.a1 + inst.a2 !== total) {
    return '분납 1차+2차 금액(' + (inst.a1 + inst.a2).toLocaleString() + '원)이 총 결제금액('
      + total.toLocaleString() + '원)과 일치해야 합니다.';
  }
  if (!inst.d1 || !inst.d2) return '분납 1차 납입일과 2차 납입 예정일을 입력하세요.';
  if (inst.d2 <= inst.d1) return '2차 납입 예정일은 1차 납입일 이후여야 합니다.';
  return null;
}
function buildInstallmentNote(inst, total) {
  return '[분납] 총 결제금액 ' + won(total) + '을 2회 분납 — 1차 ' + won(inst.a1) + '(' + fmtDot(inst.d1) + ' 납입) / 2차 '
    + won(inst.a2) + '(' + fmtDot(inst.d2) + ' 납입 예정). 분납 관련 사항은 약관 제5조에 따름.';
}
// 비고에서 이전 자동 블록([분납] 줄)만 걷어냄 (직원이 직접 쓴 비고는 보존)
function stripInstallmentNote(existing) {
  return String(existing || '').split('\n').filter(l => !l.trim().startsWith('[분납]')).join('\n').trim();
}
function mergeInstallmentNote(existing, block) {
  const base = stripInstallmentNote(existing);
  return block + (base ? '\n\n' + base : '');
}
// 총액 기준 분납 분할. 직원이 1차를 정했으면 그대로 두고 2차만 맞춰 항상 합계=총액 유지.
// 1차가 없거나 총액을 넘으면 50/50(천원 단위) 제안.
function splitFor(total, a1) {
  if (!(total > 0)) return null;
  if (!(a1 > 0) || a1 >= total) {
    const half = Math.round(total / 2 / 1000) * 1000;
    return { a1: half, a2: total - half };
  }
  return { a1: a1, a2: total - a1 };
}
// --- installment-pure-end ---
// 2차 납입 예정일 기본값(1차 + n개월). 직원이 수정 가능한 제안값일 뿐.
function addMonths(iso, m) {
  const d = new Date(iso + 'T00:00:00');
  if (isNaN(d)) return '';
  d.setMonth(d.getMonth() + m);
  return fmtDate(d);
}
function readInstallment() {
  if (!$('inst-on').checked) return null;
  return {
    a1: Number($('inst1-amt').value || 0), d1: $('inst1-date').value,
    a2: Number($('inst2-amt').value || 0), d2: $('inst2-date').value,
  };
}
// 분납 상태를 총 결제금액 기준으로 재동기화 + 비고란 실시간 반영.
// 총액이 바뀔 때마다(항목 금액 입력 / 총액 직접 입력) 호출되어야 금액이 옛 값으로 남지 않는다.
function syncInstallment(keep) {
  const on = $('inst-on').checked;
  $('inst-box').style.display = on ? '' : 'none';
  if (!on) { clearInstallmentNote(); return; } // 해제 시 자동 문구만 제거
  const total = Number($('total').value || 0);
  // keep='a2' 면 직원이 2차를 고친 것 → 1차를 맞춤. 그 외엔 1차 기준으로 2차를 맞춤.
  const sp = keep === 'a2'
    ? (() => { const a2 = Number($('inst2-amt').value || 0);
               return splitFor(total, total > 0 && a2 > 0 && a2 < total ? total - a2 : 0); })()
    : splitFor(total, Number($('inst1-amt').value || 0));
  if (sp) { $('inst1-amt').value = sp.a1; $('inst2-amt').value = sp.a2; }
  if (!$('inst1-date').value) $('inst1-date').value = fmtDate(new Date());
  if (!$('inst2-date').value) $('inst2-date').value = addMonths($('inst1-date').value, 1);
  refreshInstallmentNote();
}
// 자동 [분납] 줄이 실제로 있을 때만 비고를 건드린다 (직원이 비고 입력 중 줄바꿈이 잘리는 것 방지)
function clearInstallmentNote(msg) {
  const cur = $('notes').value;
  if (/^\s*\[분납\]/m.test(cur)) $('notes').value = stripInstallmentNote(cur);
  $('inst-preview').textContent = msg || '';
}
// 유효하면 비고란에 문구를 즉시 기록(직원이 발송 전에 눈으로 확인), 아니면 문구를 지우고 사유 표시
function refreshInstallmentNote() {
  const total = Number($('total').value || 0);
  const inst = readInstallment();
  const err = validateInstallment(inst, total);
  if (!inst || err) {
    clearInstallmentNote(inst ? ('⚠️ ' + err) : '');
    return;
  }
  const block = buildInstallmentNote(inst, total);
  $('notes').value = mergeInstallmentNote($('notes').value, block);
  $('inst-preview').textContent = '✓ 비고란에 자동 기재됨 — ' + block;
}
$('inst-on').onchange = () => syncInstallment();
$('inst1-amt').oninput = () => syncInstallment();
$('inst2-amt').oninput = () => syncInstallment('a2');
$('inst1-date').oninput = refreshInstallmentNote;
$('inst2-date').oninput = refreshInstallmentNote;

$('btn-reset').onclick = () => {
  ['m-name','m-phone','m-birth','m-email','m-address','total','period-start','period-end','gym-days','gym-end','locker-no','locker-months','notes',
   'inst1-amt','inst1-date','inst2-amt','inst2-date'].forEach(id => $(id).value='');
  ['total','period-end','gym-days','gym-end'].forEach(id => { delete $(id).dataset.touched; });
  $('inst-on').checked = false; $('inst-box').style.display = 'none'; $('inst-preview').textContent = '';
  items.length = 0; renderItems();
  $('result').style.display='none';
  $('err').textContent='';
};

// --- token (256bit, base64url) ---
function rndToken() {
  const arr = new Uint8Array(32);
  crypto.getRandomValues(arr);
  // base64url
  let bin = '';
  for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// --- create ---
$('btn-create').onclick = async () => {
  $('err').textContent = '';
  if (!session) { $('err').textContent='로그인이 필요합니다.'; showLogin(); return; }
  // 페이지를 열 때 약관 조회가 실패했을 수 있다(서버 일시 장애·복구 직후). 새로고침 없이 이어서 쓸 수 있게 한 번 더 조회한다.
  if (!activeTemplate) await refreshTemplate();
  if (!activeTemplate) { $('err').textContent = templateError || '활성 약관이 없습니다. 약관을 먼저 등록하세요.'; return; }

  const name = $('m-name').value.trim();
  const phone = $('m-phone').value.trim().replace(/[^0-9]/g, '');
  const birthRaw = $('m-birth').value;
  const birth = normalizeBirth(birthRaw);
  if (!name || !phone) { $('err').textContent = '이름과 휴대폰은 필수입니다.'; return; }
  if (!/^01[016789][0-9]{7,8}$/.test(phone)) { $('err').textContent='휴대폰 번호 형식이 올바르지 않습니다.'; return; }
  if (!birthRaw) { $('err').textContent = '생년월일은 본인확인용으로 필수입니다.'; return; }
  if (!birth) { $('err').textContent = '생년월일 형식이 올바르지 않습니다. (예: 19890803 또는 1989-08-03)'; return; }
  $('m-birth').value = birth;   // 정규화된 값으로 화면도 갱신
  if (items.length === 0) { $('err').textContent = '계약 항목을 1개 이상 추가하세요.'; return; }
  for (const it of items) {
    if (!it.name || !it.qty || !it.price) { $('err').textContent='항목명·횟수·금액을 모두 입력하세요.'; return; }
  }
  const total = Number($('total').value || 0);
  if (total <= 0) { $('err').textContent = '총 결제금액을 입력하세요.'; return; }

  // 분납(2회): 합계·일자 검증 후 비고란 맨 앞에 정형 블록 기재 (약관 제5조와 짝)
  const inst = readInstallment();
  const instErr = validateInstallment(inst, total);
  if (instErr) { $('err').textContent = instErr; return; }
  if (inst) $('notes').value = mergeInstallmentNote($('notes').value, buildInstallmentNote(inst, total));

  const token = rndToken();
  const expireDays = Math.max(1, Math.min(60, Number($('expire-days').value || 7)));
  const expiresAt = new Date(Date.now() + expireDays * 86400000).toISOString();

  const lockerMonths = Number($('locker-months').value) || null;

  const branch = $('branch').value;
  const biz = bizForBranch(branch);
  if (!biz.name || !biz.owner) {
    $('err').textContent = '선택한 지점의 사업자 정보가 config.js 에 없습니다.';
    return;
  }

  const payload = {
    template_id: activeTemplate.id,
    branch: branch,
    member_name: name, member_phone: phone,
    member_birth: birth,
    member_address: $('m-address').value || null,
    member_email: $('m-email').value || null,
    business_name: biz.name,
    business_owner: biz.owner,
    business_registration: biz.registration_no || null,
    business_address: biz.address || null,
    business_phone: biz.phone || null,
    items_json: items,
    total_amount: total,
    payment_method: $('pay').value,
    contract_period_start: $('period-start').value || null,
    contract_period_end: $('period-end').value || null,
    gym_days: Number($('gym-days').value) || null,
    gym_period_end: $('gym-end').value || null,
    locker_no: $('locker-no').value || null,
    locker_months: lockerMonths,
    notes: $('notes').value || null,
    sign_token: token,
    status: 'sent',
    expires_at: expiresAt,
    created_by: session.user.id,
    sent_at: new Date().toISOString()
  };

  $('btn-create').disabled = true; $('btn-create').textContent = '생성 중...';
  const { data: ins, error, status } = await sb.from('contracts').insert(payload).select().single();
  $('btn-create').disabled = false; $('btn-create').textContent = '서명 링크 생성';
  if (error) { $('err').textContent = window.ngErrorText ? window.ngErrorText(error, '저장 실패: ', status) : '저장 실패: ' + error.message; return; }

  await sb.from('contract_audit_log').insert([
    { contract_id: ins.id, event_type: 'created' },
    { contract_id: ins.id, event_type: 'sent' }
  ]);

  const url = (cfg.SIGN_BASE_URL || (location.origin + location.pathname.replace(/admin\.html$/, 'sign.html')))
    + '?t=' + token;
  $('sign-url').value = url;

  const itemSummary = items.map(it => '• ' + it.name + ' (' + it.qty + ') ' + Number(it.price).toLocaleString() + '원').join('\n');

  // v2 카카오톡 메시지 — 서명 → 동의, 본인확인 안내, 법적 효력 명시
  const msg =
    '[' + biz.name + '] ' + name + ' 회원님, 안녕하세요.\n\n' +
    '재계약 전자계약서 안내드립니다. 아래 링크에서\n' +
    '본인확인 → 약관 확인 → 동의 체크 3단계로 간편하게 진행하실 수 있습니다.\n\n' +
    '■ 계약 내용\n' + itemSummary + '\n' +
    '총 결제금액 ' + total.toLocaleString() + '원\n' +
    (inst ? '분납: 1차 ' + won(inst.a1) + ' (' + fmtDot(inst.d1) + ') / 2차 ' + won(inst.a2) + ' (' + fmtDot(inst.d2) + ' 납입 예정)\n' : '') +
    ($('gym-days').value && $('gym-end').value
      ? '무료 짐 이용권 ' + $('gym-days').value + '일 (~ ' + $('gym-end').value + ')\n'
      : '') + '\n' +
    '■ 본인확인 정보 (필수)\n' +
    '· 이름: ' + name + '\n' +
    '· 생년월일: ' + birth + '\n' +
    '· 휴대폰 끝 4자리: ' + phone.slice(-4) + '\n\n' +
    '▶ 계약서 확인 및 동의\n' + url + '\n\n' +
    '※ 본 링크는 ' + expireDays + '일간 유효하며, 회원님만 사용할 수 있습니다.\n' +
    '※ 동의·서명 완료 시 「전자서명법」 제3조에 따라 서면 계약과 동일한 효력이 발생합니다.\n\n' +
    '문의: ' + (biz.phone || '');

  $('kakao-msg').value = msg;
  $('result').style.display = 'block';
  $('result').scrollIntoView({ behavior: 'smooth' });
};

function copyToClipboard(text) {
  if (navigator.clipboard) return navigator.clipboard.writeText(text);
  const ta = document.createElement('textarea');
  ta.value = text; document.body.appendChild(ta); ta.select();
  document.execCommand('copy'); document.body.removeChild(ta);
  return Promise.resolve();
}
$('btn-copy-url').onclick = async () => {
  await copyToClipboard($('sign-url').value);
  $('btn-copy-url').textContent = '✓ 복사됨';
  setTimeout(() => $('btn-copy-url').textContent = '링크 복사', 1500);
};
$('btn-copy-msg').onclick = async () => {
  await copyToClipboard($('kakao-msg').value);
  $('btn-copy-msg').textContent = '✓ 복사됨';
  setTimeout(() => $('btn-copy-msg').textContent = '메시지 복사', 1500);
};

init();
})();
