# CLAUDE.md — 내셔널짐 전자계약서 (Nationalgym-Renew)

> **작업 시작 전 `.claude/lessons/` 의 레슨 파일들을 먼저 읽을 것.**
> 사용자 교정 사항과 검증된 작업 방식이 파일별로 기록되어 있다 (한 파일 = 한 레슨, 첫 줄 = 요약).

## 프로젝트 개요

내셔널짐 전자계약서 시스템 **v2 Enterprise**. PT/골프 회원 재계약 시 약관 변경 고지 누락·서명 누락 문제 해결.
손글씨 서명 없이 **본인확인 + 체크박스 동의**로 계약 체결 (전자서명법 §3, 2020 개정 근거).
원래 `wellnessmode/Golf_PT_collabo` 레포의 `contract/` 폴더에서 시작해 법적 시스템 분리를 위해 별도 레포로 이관됨.

## 기술 스택 / 배포

- 프론트: 정적 HTML/CSS/JS (CDN만, 빌드 없음)
- 백엔드: Supabase `fcawftihhpccsqvawbxi.supabase.co` — **전자계약 전용 프로젝트. Golf_PT_collabo 와 절대 공유 금지** (스키마에 members 테이블 감지 가드 있음)
- 배포: GitHub Pages — **main 에 push 하면 자동 배포** (30~60초, `.github/workflows/static.yml`)
- 운영 URL: https://wellnessmode.github.io/Nationalgym-Renew/
- 브랜치: `claude/migrate-code-session-hZAwm` 에서 작업 → main 으로 ff-merge (사용자가 위임함, → lessons/git-deploy-workflow.md)

## 페이지

| 경로 | 용도 |
|---|---|
| `admin.html` | 직원: 계약 발송 (Supabase Auth 로그인) |
| `list.html` | 직원: KPI 대시보드·검색·CSV·**전체 백업**(오프라인 열람 가능한 HTML 아카이브 다운로드 — 이중 보관용, `ng_last_backup` localStorage 로 30일 경과 힌트) |
| `sign.html?t=토큰` | 회원: 5단계 wizard (안내→본인확인→약관→동의→완료) |
| `view.html?id=..&t=..` | 완료본 + PDF + Certificate of Completion + QR |
| `manual.html` | 직원 운영 매뉴얼 (인쇄 가능) |
| `demo.html` | 미팅 시연용 (백엔드 연결 없음, mock) |
| `docs/` | 운영매뉴얼.md · 도입기획서.md · 회원안내문.html(A4 게시용) |

## 회원 플로우 핵심 동작

- **본인확인**: 이름 + 생년월일 + 휴대폰 끝 4자리 일치. 5회 실패 → 5분 잠금. **admin 발송 시 생년월일 필수** (누락하면 회원이 진행 불가 — 가장 흔한 운영 실수)
- **약관**: 끝까지 스크롤해야 동의 단계 진입 (100% strict, 8px 모바일 보정만 허용. 90% 아님)
- **동의**: PIPA 5그룹 분리 (core / privacy / sensitive / facility / marketing)
- **제출(submit_consent RPC)**: 서버측에서 template 재조회해 스냅샷 재구성 + `extensions.digest()` SHA-256 content_hash + `request_ip()` 자동 IP + 핑거프린트 해시 저장. 완료 후 immutable 트리거가 핵심 필드 변경 차단, audit_log는 append-only

## 사업자 구조 (지점마다 별도 사업자등록증 — 계약서에 해당 지점 정보 필수)

| 지점 키 | 상호 | 사업자등록번호 |
|---|---|---|
| `용산 1호점` | 내셔널짐 PT 용산점 | 188-62-00405 |
| `서초 2호점` | 내셔널짐 PT 서초점 | 598-67-00456 |
| `피티앤골프 3호점` | 내셔널짐 피티앤골프 스튜디오 | 297-09-02814 |

대표자 3개 모두 최현승. `config.js` 의 `BUSINESS_BY_BRANCH` 키 ↔ `BRANCHES` 배열 값 일치 필수. config.js 는 git 포함 (anon key 는 RLS 보호, 사업자 정보는 계약서 인쇄 공개정보).

## 운영 상태 (2026-06-10 기준)

- **운영 검증 완료**: 2026-06-09 실제 회원 계약 1건 동의완료 (content_hash·접속 IP 106.101.x.x 정상 기록) — digest 수정본이 운영 DB 에 반영되어 작동 중임이 확인됨
- 코드: 로컬 PostgreSQL 시뮬레이션 전부 통과 (절차는 lessons/verify-locally-yourself.md)
- **약관 현행 버전 2026-06-10**: PT 유효기간 변경 (10회 2개월 / 20회 3개월 / 30회 4개월 — 직원 피드백). 이 시드 반영에는 대표의 SQL 재실행 1회 필요. 구버전(2026-05-19)으로 서명된 계약은 template_id·스냅샷으로 보존됨
- 직원 피드백 반영 (2026-06-10): ① 회원 화면에서 계약번호·해시·IP·인증서 숨김 (관리자 인증 시에만 표시 — view.js `isAdmin = Array.isArray(d.audit_events)`) ② 카톡 문구 "§3"→"제3조" ③ admin 상품 드롭다운 (`config.js PRODUCTS`, '직접 입력' 폴백) ⑤ "약관 전문 (동의 시점 박제)" 제목에서 괄호 제거
- 지점 구조 (지점 키 = config.js BRANCHES): **`용산 1호점`, `서초 2호점`, `피티앤골프 3호점`** (3호점은 물리적으로 용산 소재). **용산·서초는 PT 단독만 발송, 피티앤골프 3호점은 PT 단독·골프 단독·PT+골프 통합 모두 발송** (config.js `CONTRACT_TYPES_BY_BRANCH` → admin 약관종류 드롭다운 지점별 분기). (구 지점 키 `용산점/서초점/골프스튜디오` 는 2026-06-22 이름 변경; 그 이전 서명 계약의 contracts.branch 에는 구 키가 박제됨)
- 지점별 약관 분기 인프라 (2026-06-22): `contract_templates.branch` 컬럼. NULL=공통, 값=해당 지점 전용. admin.js `refreshTemplate` 가 `(branch.eq.X or branch.is.null)` + `order branch desc` 로 지점 특화 우선 선택, 없으면 공통 fallback
- **PT 공통 약관 v2026-06-22** (용산 1호점 + branch 미일치 시 fallback): 매니저 docx 반영 — 운영시간 **평일 06:00–23:00**, 토 10:00–16:00, 일·공휴일 휴무. 유효기간 첫 레슨일 기준 1년(횟수별 표·홀딩 없음), 짐 이용권 조항, 환불 공제 = 1회 정상가 × 기제공 레슨(유·무료 포함). 구버전 pt 2026-06-10(횟수별 2/3/4개월 표+홀딩)은 비활성
- **PT 서초 2호점 전용 약관 v2026-06-22-seocho** (2026-06-22 추가, 분기 인프라 첫 실 사용): 공통과 동일하되 **운영시간만 평일 07:00–22:00** (토·일·공휴일 동일). 서초 발송 시 admin.js 가 자동 선택해 [서초 2호점 전용] 배지 표시
- **지점별 접근 제어 (2026-06-22, RLS)**: 직원은 자기 지점 계약만 조회·발송 가능. JWT `app_metadata` 기반 — `{"role":"admin"}`(대표=전 지점) 또는 `{"branches":["지점키"]}`(지점 직원). RLS 헬퍼 `can_access_branch()` + 정책이 contracts(+ contract_id 로 signatures·audit)·KPI 뷰(`security_invoker=on`) 까지 서버측 차단. 발송(INSERT)도 `with check` 로 타 지점 차단. 회원 서명 플로우는 `security definer` RPC 라 무영향. **app_metadata 는 SQL 로만 부여**(supabase_schema.sql 하단 "직원 지점 권한" 섹션), 변경 후 직원 재로그인 필요. list.js·admin.js 드롭다운도 내 지점만 노출(서버 RLS 가 최종 차단, UI 는 거울). list.html 전체 백업도 자동으로 자기 지점만 포함됨. 구 지점키 계약은 스키마의 마이그레이션 UPDATE 로 신 키 흡수
- **약관 조항 추가 세대 `2026-09-21`** (서초 `2026-09-21-seocho`) — **대표 SQL 재실행 1회 필요**. 스키마의 insert…select 가 구버전(2026-06-22/2026-06-10) 본문을 읽어 조항을 1회만 붙여 새 버전 생성(idempotent), 구버전 + 중간세대 2026-09-17 은 비활성화. 기서명 계약은 template_id + 서명시점 스냅샷으로 고정되어 무영향. **별도 동의 체크박스는 두지 않음** (약관 전문 100% 스크롤 + '약관 전문 동의'로 커버, 불필요 항목은 회원 반감 — 직원 피드백 이력)
  - **§5 분납(분할 납입) — 전 약관 4종**: 총액·전체회차 기준 계약 성립 / 미납 시 잔여 회차 보류 / 환급은 §3 환불 규정
  - **§6 패밀리세션(2인 합산 50회) — PT 약관만**(combo·golf 제외, PT 회차 상품 전용): 각자 최소 10회 이상 이용 조건의 할인 / 본인만 수강 / 한 명 30회 도달 시 상대가 10회 미달이면 30회 초과분 보류 / 조건 미충족 종료 시 **이용 회차를 개인 30회권 회당 단가로 계산하고 잔액 현금 환불**(추가 청구·추가 회차 없음) / 회차 이전은 양측 10회 이상 후. 이 정산식은 대표가 직접 방향 잡음(센터 무손실 + 계산 단순 + 회원 기분 상하지 않게) — 30회권 단가가 패밀리 단가보다 높아 손실이 없고, 회원은 개인 정가 이하만 부담. 근거·수치 `docs/PT-패밀리세션-분납-계약검토.md`
- **분납 발송 UI (admin)**: **☑ 분납 계약(2회)** 체크 → 1·2차 금액(50/50 자동 제안)·일자(1차=오늘, 2차=1차+1개월 자동). **총 결제금액이 바뀌는 모든 경로**(상품 선택·직접 입력 항목 금액, 총액 직접 입력)에서 `syncInstallment()` 가 재계산하고 **비고란에 실시간 기재**(+미리보기). 1차를 고치면 2차가 자동으로 맞춰져 합계는 항상 총액. 무효면 비고에 안 쓰고 경고 표시. 해제/무효 시 `[분납]` 줄이 있을 때만 비고를 건드려 직원 비고·줄바꿈 보존. 카톡 발송문에 분납 일정 1줄. 원칙: 첫 결제 시 총액 기준 계약서 1건, 2회까지(3회↑=할부거래법 → 카드할부 안내), 비고에 별도 정산식 금지(§5가 규정). 순수 함수는 admin.js `installment-pure-start/end` 마커 사이(node 테스트용, DOM 스텁 12 시나리오 통과). 기준 문서 `docs/분납-계약-기준.md`. (매니저 검토문서의 **환불조항 개정은 대표 지시로 미채택** — 현행 §3 유지)
- **2026-12-05 장애 — Supabase 무료 플랜 자동 정지**: 11/24 09:15 이후 11.4일간 발송·열람·서명이 0건이자 프로젝트가 자동 일시정지 → 직원 로그인 화면에 `Load failed`(정지 시 호스트 이름이 사라져 DNS 실패; 비밀번호 오류와 구분 안 됨). 대표가 대시보드에서 Restore 하여 복구. 정지 기준은 "7일간 0건"이 아니라 **"최근 1주일 DB 활동량이 충분한가"**(수치 비공개, 하루 1회 핑으로도 정지된 사례 있음). 정지 경고·통지 메일은 **콘솔 소유 계정(project.renew@nationalgym.kr)** 으로만 감. 복구 가능 기간은 정지 후 1년. 상세·진단 절차는 `.claude/lessons/diagnose-with-data-not-inference.md`
- **자동 정지 방지(keep-alive)**: `.github/workflows/supabase-keepalive.yml` 이 **3시간마다(하루 8회)** `.github/scripts/supabase-keepalive.sh` 실행 → 공개 anon key 로 DB 읽기 13건(+ `keepalive_ping` 설치 시 쓰기 1건), 하루 약 100건. 비밀값 없음·개인정보 미조회·외부 액션 미사용. 정지(DNS 실패)·장애·키 거부는 실행 "실패"로 표시. `config.js` 나 장치 파일이 main 에서 바뀌면 즉시 1회 자가 점검. 로컬 점검 `bash .github/scripts/supabase-keepalive.sh`.
  - ⚠ **한계 1 — 60일 규칙**: GitHub 는 public 레포에 60일간 커밋이 없으면 예약 워크플로를 꺼버린다(`disabled_inactivity`). API 로 자기 자신을 다시 켜는 우회는 **GitHub 가 같은 방식의 도구를 약관 위반으로 차단한 전례**가 있어 넣지 않음(이 레포가 운영 사이트를 호스팅하므로 위험 감수 불가). 꺼지면 Actions 탭 > Supabase keep-alive > **Enable workflow** 1회 클릭. 꺼졌는지는 아래 '매일 아침 점검' 예약 작업이 감지해 대표에게 알린다.
  - ⚠ **한계 2**: GitHub 예약 실행은 지연·누락될 수 있고 Supabase 기준 수치가 비공개라 "절대 안 꺼진다"는 보장은 유료 플랜뿐. 그래서 필요량보다 훨씬 자주 돌린다. **실측(2026-12-05~06)**: main 반영 후 12:17·15:17 UTC 차례는 아예 안 돌았고, 18:17 차례는 2시간 8분 늦은 20:25 에 처음 돌았으며 21:17 차례도 2시간 넘게 지연됐다 → "3시간마다"가 아니라 "하루 몇 번, 제때는 아님"으로 기대할 것. 매일 아침 Claude 점검(아래)이 이와 무관하게 하루 한 번은 반드시 깨운다(12/6 07:13 첫 정시 실행 확인).
  - **선택 기능(SQL 1회)**: `supabase_schema.sql` 의 "keep-alive 쓰기 핑" 블록 = `ops_keepalive` 1행 테이블 + `keepalive_ping()`(쓰기) + `keepalive_status()`(마지막 핑 시각·경과시간 조회). 설치하면 스크립트가 자동으로 쓰기까지 수행하고, `keepalive_status().age_hours` 로 "핑 장치가 조용히 멈췄는지" 감시 가능(12시간 초과 = 예약 실행 중단).
- **매일 아침 서버 깨우기·점검 예약 작업 (2026-12-05 생성, Claude 예약 작업)**: 이름 `내셔널짐 전자계약서 서버 깨우기·점검 (매일 아침)`, 매일 07:13 KST, 실행마다 새 세션(환경 `아이디어검증` — 운영 Supabase 주소가 허용 목록에 있음). GitHub 와 무관하게 DB 읽기 25건(+쓰기 핑 설치 시 1건)을 보내고, GitHub 자동 점검의 state·최근 실행을 읽어 **문제일 때만 대표 휴대폰으로 알림**(서버 응답 없음 / 접속 키 바뀜 / 자동 점검 꺼짐 / 하루 넘게 미실행 / 점검 불가). 정상인 날은 한 줄만 남기고, **월요일에는 정상이어도 "주간 확인" 메시지**를 보낸다(이 메시지가 끊기면 예약 작업 자체가 멈춘 것). 읽기 전용이며 아무것도 고치지 않는다. 만든 이유: main 반영 후 첫 5시간 동안 GitHub 예약 실행이 한 번도 돌지 않았고(12:17·15:17 UTC 차례 누락), 세션 권한으로는 워크플로 수동 실행·재실행도 불가(403)라 GitHub 하나에만 맡길 수 없었다.
  - 지시문에 **공개 anon key 예비값**이 들어 있다(평소엔 main 의 config.js 에서 읽음). `config.js` 의 키를 바꾸면 예약 작업 지시문의 예비 키도 같이 바꿀 것(update_trigger).
  - 끄려면: Claude 앱 예약 작업 목록에서 해당 작업을 끄거나, 세션에서 "전자계약서 매일 점검 꺼 줘".
- **직원 화면 보조 `js/staff-ops.js` (2026-12-05, admin.html·list.html 전용)**: ① 로그인·조회·저장 오류를 알아볼 수 있는 한글로(연결 실패 = "연결하지 못했습니다 (비밀번호 문제가 아닙니다)", 틀린 비밀번호·빈 칸·429·5xx·키 거부 구분). 저장된 로그인을 서버에 못 붙여 복원 실패한 경우에도 로그인 창에 같은 안내를 먼저 띄운다. ② **"시스템이 지금 응답하지 않습니다" 빨간 경고** — 자동 점검 공개 실행 기록이 '실패 중'(최근 완료 실행 실패 + 6시간 넘게 성공 없음)이고 **동시에** 브라우저에서 서버에 직접 물어도 응답이 없을 때만. 서버가 응답하면 절대 안 뜬다(복구 직후·점검 쪽 오류에 오경보 없음). "점검 장치가 멈췄다"는 직원 화면에 알리지 않는다(직원이 조치 불가 + 소음 → 위 매일 점검이 대표에게 알림). GitHub 공개 API 는 익명 한도가 IP당 시간당 60회라 통신사 공용 IP 등에서는 못 읽을 수 있고, 그때는 판단을 보류한다(= 이 경고는 보조 수단). 순수 함수는 `staff-ops-pure-start/end` 마커 사이. staff-ops.js 가 안 떠도 admin.js/list.js 는 기존대로 동작.
  - **2026-12-06 보강** (배포 뒤 독립 검토 2회에서 재현된 결함 7건 수정):
    - **서버 직접 확인은 3단계** — ① 서버(`/auth/v1/health`) → ② 응답이 없으면 지금 보고 있는 이 사이트의 `config.js` 를 새로 받아 "이 기기 인터넷이 되는가" 확인 → ③ 3초 뒤 서버 재확인. 사이트에도 못 닿으면 기기 쪽 문제일 수 있어 **판단 보류(경고 없음)**. 와이파이만 붙고 인터넷이 안 되는 기기에 "휴대폰 문제가 아니니"라고 잘못 말하지 않기 위함.
    - **경고는 스스로 사라지고, 스스로 뜬다** — 경고가 떠 있는(또는 보류 중인) 동안 30초마다 서버 재확인 → 복구되면 새로고침 없이 사라짐. 화면을 켜 둔 PC 도 10분마다 다시 봄(정상일 땐 캐시가 유효해 통신 없음). 이 화면이 한 번 직접 확인한 정지(`confirmedDown`)는 **서버가 응답할 때까지 유지**(점검 기록이 하루 넘게 낡거나 GitHub 를 못 읽어도 저절로 꺼지지 않음).
    - 캐시된 점검 기록은 **'지금' 기준으로 판정**(관측 당시엔 정상이었어도 그 뒤 6시간을 넘기면 실패 중으로 보고 서버 확인으로 넘어감 — 경고가 최대 3시간 늦던 문제). 저장소(localStorage)를 못 쓰는 브라우저용 메모리 사본(`memCache`)으로 GitHub 조회 간격 제한 유지. 실패 중·조회 실패 뒤 GitHub 재조회 간격은 20분.
    - **조회·저장 오류 문구**: 조회·저장 오류 객체에는 HTTP 상태코드가 없으므로 호출부가 세 번째 인자로 넘긴다 — `window.ngErrorText(error, prefix, status)` (`const { data, error, status } = await …`). 5xx·오류 페이지(HTML)·`PGRST000~003` → "잠시 응답하지 않습니다. 1~2분 뒤 다시", 로그인 풀림·권한 밖(`42501`·JWT 만료·401) → "새로고침한 뒤 다시 로그인" + 대표에게 전할 원문. 그 밖은 원문 유지.
    - 테스트: `tests/staff-ops/` — `node tests/staff-ops/unit.js`(계산 65개) · `node tests/staff-ops/clock.js`(가상 시계로 며칠짜리 상황 24개) · `node tests/staff-ops/e2e.js`(실제 브라우저 56개, 준비 방법은 파일 머리말). **staff-ops.js 를 고치면 셋 다 돌릴 것.** 시간에 따라 달라지는 동작(타이머·캐시 만료)은 브라우저 테스트만으로는 못 잡는다 → 가상 시계 필수.
  - **미결(대표 결정 대기)**: 로그아웃 버튼은 supabase-js 기본값이라 **같은 지점 계정으로 로그인된 다른 기기까지 모두 로그아웃**시킨다(다른 기기는 길면 1시간 뒤 조용히 풀리고, 그때 저장하면 위 "로그인이 풀렸거나…" 안내가 뜸). 지점 공용 계정 구조에서는 `sb.auth.signOut({ scope: 'local' })`(그 기기만 로그아웃)이 맞아 보이나, 퇴사자 발생 시 "전 기기 로그아웃" 수단이 사라지는 면이 있어 대표 확인 후 적용할 것(admin.js·list.js 각 1줄).
- **GitHub Pages 배포가 가끔 GitHub 쪽 사정으로 실패한다**(2026-12-05 d6abb34·4f7905d 연속 2회: 업로드 성공 후 `Deployment failed, try again later` = 내용 문제가 아닌 GitHub 쪽 `deployment_failed`. 5분 뒤 빈 커밋 b3ffa11 은 성공). 세션 권한으로는 재실행이 안 되므로 **main 에 커밋을 하나 더 올려(빈 커밋 가능) 다시 배포**한다. 배포 후에는 `gh api repos/wellnessmode/Nationalgym-Renew/actions/workflows/static.yml/runs?per_page=1` 로 결론이 success 인지 확인할 것. 이 작업 환경에서는 `wellnessmode.github.io` 가 허용 목록에 없어 실제 사이트를 직접 열어 볼 수 없다(배포 실행·deployment status 로 확인). 배포 워크플로의 액션들(checkout@v4 등)은 Node 20 지원 종료 경고가 뜨는 상태라 버전 올리기가 필요하다(미적용).
- **⏰ Supabase legacy API 키 폐기 예정(2027년 초)**: `config.js` 의 `SUPABASE_ANON_KEY` 는 legacy JWT anon key(2026-05-19 발급). Supabase 가 legacy `anon`/`service_role` 키를 "early 2027" 에 폐기한다고 공지(정확한 날짜 미공개, 문서마다 "late 2026" 표기도 잔존). **그 전에 대시보드 Settings > API Keys 에서 publishable 키(`sb_publishable_…`)를 만들어 config.js 값을 교체**해야 로그인·서명이 유지됨(코드 변경은 값 교체뿐, RLS 동일). keep-alive 는 `apikey` 헤더만 쓰므로 새 키에서도 그대로 동작하고, config.js 가 main 에 반영되는 즉시 자가 점검이 돌아 새 키를 검증한다.
- supabase-js 는 `@supabase/supabase-js@2`(메이저만 고정)로 CDN 로드 중 — 새 2.x 가 배포 없이 자동 적용됨. 2026-07 에 iOS 로그인이 멈추는 2.x 릴리스 전례가 있어 정확한 버전 고정을 검토할 것(미적용).
- 도입 단계: 직원 파일럿 완료 → 본 도입 진행 중 (docs/도입기획서.md)

## 보류 항목 (외부 서비스 필요)

- 카카오 알림톡 자동화 (Edge Function `send-alimtalk`, 솔루션 계약 필요)
- SMS OTP 2차 인증 (CoolSMS/NHN, 건당 ~9원)
- RFC 3161 공인 타임스탬프 (KISA TSA)
- `config.js` SIGN_BASE_URL 명시 (현재 빈 문자열 — location 기반 fallback 으로 동작 중이라 필수 아님)
- **legacy anon key → publishable key 교체** (Supabase 2027년 초 폐기 예정 — 운영 상태 참조. 대표가 대시보드에서 새 키 발급 필요)

## 관련 레포

- `wellnessmode/Golf_PT_collabo` — 골프PT 본 앱. 코드·Supabase 프로젝트 완전 분리.
