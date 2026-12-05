# 검증은 직원/사용자에게 미루지 말고 로컬 PostgreSQL로 직접 시뮬레이션

## 배경 (2026-06)

"직원한테 실패 시뮬레이션 돌리라고 하지말고 너가 직접 시뮬레이션 돌려보고 검증하고 수정하고 재배포하면 되잖아" — 사용자 교정. 이후 로컬 PG로 16단계 전체 플로우 검증해 digest 수정이 실제 작동함을 확인했음.

## 제약

- 운영 Supabase(fcawftihhpccsqvawbxi)는 2026-12-05 부터 이 환경(아이디어검증) 허용 목록에 추가되어 **REST/Auth 호출은 가능**하다(읽기 점검·keep-alive 스크립트 실행용).
  단 **스키마 변경(DDL)은 여전히 대표가 대시보드 SQL Editor 에서 실행**해야 하고, 변경 전 검증은 아래 로컬 PG 절차로 한다.
  이 환경의 게이트웨이는 허용된 호스트에도 간헐적으로 502 를 내므로 한 번의 실패를 서버 장애로 단정하지 말 것(재시도·대조군).
- 컨테이너가 새로 만들어지면 `pguser` 가 없다 → 아래 1번의 `useradd` 부터 다시.

## 재현 절차 (검증된 방법)

```bash
# 1. root로는 initdb 불가 → 비특권 유저
useradd -m pguser
PGBIN=$(ls -d /usr/lib/postgresql/*/bin | head -1)
mkdir -p /tmp/pgtest /tmp/pgsock && chown -R pguser:pguser /tmp/pgtest /tmp/pgsock
su pguser -c "$PGBIN/initdb -D /tmp/pgtest -U postgres --auth=trust"
su pguser -c "$PGBIN/pg_ctl -D /tmp/pgtest -o '-k /tmp/pgsock -h \"\"' -l /tmp/pg.log start"

# 2. Supabase 환경 모사 (스키마 실행 전 필수)
psql -h /tmp/pgsock -U postgres <<'SQL'
create schema extensions; create extension pgcrypto with schema extensions;
create extension pgcrypto with schema public;  -- gen_random_uuid 용
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text);
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
create role anon nologin; create role authenticated nologin;
SQL

# 3. 실제 스키마 그대로 실행
psql -h /tmp/pgsock -U postgres -v ON_ERROR_STOP=1 -f supabase_schema.sql
```

## 검증 시나리오 (전부 통과 이력 있음, 2026-06-03)

계약 INSERT → get_contract_intro → verify_identity(정/오답) → get_contract_for_signing → log_contract_event → submit_consent(해시 생성) → 중복 제출 차단 → signed 변조 UPDATE 차단(트리거) → audit_log DELETE 차단 → 필수동의 누락 차단 → 본인확인 5회 실패 → 6회차 too_many_attempts → 만료 토큰 expired → 기서명 already_signed → 스냅샷 박제 확인 → **스키마 재실행 후 데이터 보존(idempotency)**.

스키마나 RPC를 수정하면 이 절차로 재검증 후 배포할 것.

## 화면 코드(JS)도 같은 원칙 — 그리고 "내가 짠 테스트 통과"로 끝내지 말 것 (2026-12-06)

`js/staff-ops.js` 는 단위 32개 + 브라우저 36개를 통과시킨 뒤 배포했는데, 배포 뒤 독립 검토(검토자 → 반박 담당 순서의 에이전트)에서
재현 가능한 결함이 7건 나왔다. 전부 **시간이 흐르거나 상태가 바뀌어야 드러나는 것**이었다
(경고가 서버 복구 뒤에도 안 사라짐, 하루 넘게 켜 둔 화면에서 저절로 꺼짐, 캐시 때문에 3시간 늦게 뜸, 기기 인터넷 끊김을 서버 탓으로 오인).
내가 짠 테스트는 "페이지를 연 순간"만 봤기 때문에 못 잡았다.

- 타이머·캐시 만료·재시도가 들어간 코드는 **가상 시계로 며칠을 돌려 본다** → `node tests/staff-ops/clock.js` 가 본보기(실제 파일을 vm 에 올리고 시계·통신·저장소를 가짜로).
- 테스트에 넣는 오류 객체는 **실제 라이브러리가 만드는 모양**이어야 한다. `{status: 503}` 을 손으로 만들어 통과시켰지만 실제 조회 오류 객체에는 status 가 없어서 그 분기는 한 번도 타지 않았다.
- 배포 **전에** 독립 검토를 한 번 돌린다(이번엔 사용량 한도로 생략하고 배포 → 뒤늦게 발견). 검토 지적은 "재현됨/반박됨"까지 받아서 재현된 것만 고친다.
