#!/usr/bin/env bash
# =============================================================================
# Supabase 무료 플랜 "저활동 자동 일시정지(Auto-pause)" 방지 핑
#
# 배경 (2026-12-05 장애: 11일간 발송이 없자 프로젝트가 자동 정지되어 직원 로그인 불가)
#   - Supabase 는 "최근 1주일간 사용자 DB 활동이 충분하지 않은" 무료 프로젝트를 정지한다.
#     기준 수치는 비공개이며 공식 문서는 "보통 하루에 DB 요청 몇 건이면 충분"이라고만 한다.
#     하루 1회 읽기만으로는 정지된 사례가 있어, 하루 여러 번 · 매번 여러 건을 보낸다.
#   - 정지된 프로젝트는 호스트 이름 자체가 사라진다(DNS 조회 실패). HTTP 응답이 없다.
#
# 무엇을 보내는가 (전부 config.js 의 공개 anon key 사용, 비밀값 불필요)
#   ① rpc/get_signed_contract(없는 id) → {"error":"not_found"}   SELECT 1회, 기록 안 남김
#   ② contract_templates?select=id     → anon 은 RLS 로 빈 배열   SELECT 1회
#   ③ contracts?select=id              → anon 은 RLS 로 빈 배열   SELECT 1회
#   ④ rpc/keepalive_ping (설치돼 있으면) → 1행 UPDATE(마지막 핑 시각). 없으면 건너뜀
#   ⑤ auth/v1/health                   → 인증 서버 생존 확인(참고용)
#   개인정보를 읽지 않으며, ④ 외에는 데이터를 바꾸지 않는다.
#   헤더는 apikey 만 보낸다 → 나중에 새 publishable 키로 바꿔도 그대로 동작.
#
# 종료코드: 0 정상 / 1 서버 이상(정지·장애·키 거부) / 2 설정 파일 문제
# 로컬 점검: bash .github/scripts/supabase-keepalive.sh
# =============================================================================
set -uo pipefail

CONFIG="${1:-config.js}"
TRIES="${KEEPALIVE_TRIES:-5}"      # 생존 확인 재시도 횟수 (일시적 흔들림 대비)
WAIT="${KEEPALIVE_WAIT:-30}"       # 재시도 간격(초) — DNS 실패는 즉시 반환되므로 넉넉히(약 2분 창)
ROUNDS="${KEEPALIVE_ROUNDS:-4}"    # 활동량 확보용 반복 횟수 (1회 = DB 읽기 3건)
for v in TRIES WAIT ROUNDS; do     # 잘못된 값이 들어오면 '검사 없이 통과'하지 않도록 기본값으로
  case "${!v}" in ''|*[!0-9]*) printf -v "$v" '%s' 5 ;; esac
done
[ "$TRIES" -ge 1 ] || TRIES=1
# 점검/디버그용 추가 curl 옵션 (평소엔 비워 둠)
read -r -a EXTRA <<< "${KEEPALIVE_CURL_OPTS:-}"

# 주석 처리된 줄(// ...)은 건너뛰고, 작은따옴표·큰따옴표 값을 모두 읽는다.
cfg_value() {
  grep -vE '^[[:space:]]*//' "$CONFIG" 2>/dev/null \
    | grep -oE "$1[[:space:]]*:[[:space:]]*['\"][^'\"]+['\"]" | head -1 \
    | sed -E "s/^[^'\"]*['\"]([^'\"]+)['\"]\$/\\1/"
}
URL=$(cfg_value SUPABASE_URL); URL=${URL%/}
KEY=$(cfg_value SUPABASE_ANON_KEY)
if [ -z "${URL:-}" ] || [ -z "${KEY:-}" ]; then
  echo "::error::${CONFIG} 에서 SUPABASE_URL / SUPABASE_ANON_KEY 를 읽지 못했습니다."
  exit 2
fi
REF=$(echo "$URL" | sed -E 's#https?://([^.]+)\..*#\1#')
DASH="https://supabase.com/dashboard/project/${REF}"

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

# req <이름> <제한시간> <curl 인자...> → HTTP 상태코드 출력(응답이 없으면 000).
#   curl 종료코드는 $TMP/<이름>.rc 에 남긴다 (6 = 호스트 이름 조회 실패).
req() {
  local name=$1 tmo=$2; shift 2
  local code rc
  : > "$TMP/$name.body"; : > "$TMP/$name.err"
  code=$(curl -sS -m "$tmo" ${EXTRA[@]+"${EXTRA[@]}"} -o "$TMP/$name.body" -w '%{http_code}' "$@" 2>"$TMP/$name.err")
  rc=$?
  echo "$rc" > "$TMP/$name.rc"
  [ -n "$code" ] || code=000
  printf '%s' "$code"
}
rpc() { # rpc <이름> <제한시간> <함수명> <json>
  req "$1" "$2" -X POST "$URL/rest/v1/rpc/$3" -H "apikey: $KEY" -H 'Content-Type: application/json' --data "$4"
}
get() { # get <이름> <제한시간> <경로>
  req "$1" "$2" "$URL$3" -H "apikey: $KEY"
}
say() { echo "$*"; [ -n "${GITHUB_STEP_SUMMARY:-}" ] && echo "$*" >> "$GITHUB_STEP_SUMMARY"; return 0; }
# 서버가 보낸 내용을 로그에 찍을 때: 줄바꿈·제어문자를 지워 한 줄로 (로그 명령 주입 방지)
clean() { head -c 300 "$1" 2>/dev/null | tr -d '\r' | tr '\n' ' ' | tr -d '\000-\037' | sed 's/::/: :/g'; }

ZERO='{"p_id":"00000000-0000-0000-0000-000000000000"}'

# ── 1) 생존 확인 (재시도) ────────────────────────────────────────────────────
alive=no; code=000; dns_fail=0
for i in $(seq 1 "$TRIES"); do
  code=$(rpc probe 20 get_signed_contract "$ZERO")
  rc=$(cat "$TMP/probe.rc" 2>/dev/null || echo 99)
  echo "생존 확인 $i/$TRIES → HTTP $code (curl rc=$rc)"
  if [ "$code" = "200" ]; then alive=yes; break; fi
  [ "$rc" = "6" ] && dns_fail=$((dns_fail + 1))
  [ "$code" = "540" ] && break                       # 플랫폼이 '정지'라고 직접 응답
  [ "$i" -lt "$TRIES" ] && sleep "$WAIT"
done

if [ "$alive" != "yes" ]; then
  body=$(clean "$TMP/probe.body")
  if [ "$code" = "540" ] || [ "$dns_fail" -ge "$TRIES" ]; then
    why="프로젝트가 일시정지(Paused)된 것으로 보입니다(호스트 이름이 조회되지 않음). 대시보드에서 Resume/Restore project 를 눌러 복구하세요. (삭제된 경우도 같은 증상)"
  elif [ "$code" = "401" ] || [ "$code" = "403" ]; then
    why="서버는 살아있지만 API 키가 거부됐습니다. legacy anon key 폐기/비활성화일 수 있으니 대시보드 Settings > API Keys 를 확인하고 config.js 의 키를 교체하세요."
  elif [ "$code" = "000" ]; then
    why="서버에 연결되지 않습니다(네트워크/장애). 잠시 후에도 계속되면 대시보드에서 프로젝트 상태를 확인하세요."
  else
    why="서버가 비정상 응답(HTTP $code)을 보냈습니다. 대시보드에서 프로젝트 상태를 확인하세요."
  fi
  say "❌ Supabase 점검 실패 (HTTP $code) — $why"
  say "   ※ 한 번 실패한 뒤 다음 실행이 정상(초록)이면 일시적 흔들림이니 무시해도 됩니다. 연속 2회 이상이면 대시보드를 확인하세요."
  [ -s "$TMP/probe.err" ] && echo "  curl: $(clean "$TMP/probe.err")"
  [ -n "$body" ] && echo "  body: $body"
  echo "::error::Supabase keep-alive 실패 — $why  대시보드: $DASH"
  exit 1
fi

# ── 2) 활동량 확보: DB 읽기 여러 건 ─────────────────────────────────────────
ok=1; total=1     # 생존 확인 1건 포함
for r in $(seq 1 "$ROUNDS"); do
  for probe in "rpc" "tpl" "ctr"; do
    case "$probe" in
      rpc) c=$(rpc r 10 get_signed_contract "$ZERO") ;;
      tpl) c=$(get r 10 "/rest/v1/contract_templates?select=id&limit=1") ;;
      ctr) c=$(get r 10 "/rest/v1/contracts?select=id&limit=1") ;;
    esac
    total=$((total + 1)); [ "$c" = "200" ] && ok=$((ok + 1))
  done
done

# ── 3) 쓰기 핑 (선택 기능: supabase_schema.sql 의 keepalive_ping 이 설치된 경우) ──
w=$(rpc write 10 keepalive_ping '{}')
case "$w" in
  200) write_msg="쓰기 핑 OK $(clean "$TMP/write.body" | head -c 120)" ;;
  404) write_msg="쓰기 핑 미설치(선택 기능 — 읽기만으로 동작 중)" ;;
  *)   write_msg="쓰기 핑 응답 HTTP $w" ;;
esac

# ── 4) 인증 서버 (참고) ─────────────────────────────────────────────────────
auth=$(get auth 10 "/auth/v1/health")

say "✅ Supabase 정상 — DB 요청 ${ok}/${total} 성공 · ${write_msg} · Auth ${auth} · $(date -u '+%Y-%m-%d %H:%M UTC')"
if [ "$ok" -lt "$total" ] || [ "$auth" != "200" ]; then
  echo "::warning::일부 요청이 실패했습니다 (DB ${ok}/${total}, Auth ${auth}). 서버는 살아있으나 반복되면 확인이 필요합니다."
fi
exit 0
