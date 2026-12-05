#!/usr/bin/env bash
# =============================================================================
# Supabase 무료 플랜 "무활동 자동 일시정지(Auto-pause)" 방지 핑
#
#   - .github/workflows/supabase-keepalive.yml 이 하루 2회 실행한다.
#   - config.js 의 SUPABASE_URL / SUPABASE_ANON_KEY 를 그대로 읽는다
#     (anon key 는 웹페이지에 이미 공개된 키이며 RLS 로 보호됨 → 비밀값 불필요).
#   - DB 까지 실제로 닿는 "읽기 전용" 요청만 보낸다. 데이터 변경·개인정보 조회 없음.
#       ① rpc/get_signed_contract(없는 id)  → {"error":"not_found"} (SELECT 1회, 기록 안 남김)
#       ② contract_templates?select=id&limit=1 → anon 은 RLS 로 빈 배열 (SELECT 1회)
#       ③ auth/v1/health                      → 인증 서버 생존 확인
#   - 실패하면 종료코드 1 → GitHub 가 실패 메일을 보낸다(= 정지/장애 조기 경보).
#
# 로컬 점검:  bash .github/scripts/supabase-keepalive.sh
# =============================================================================
set -uo pipefail

CONFIG="${1:-config.js}"
TRIES="${KEEPALIVE_TRIES:-4}"     # 일시적 네트워크 흔들림 대비 재시도 횟수
WAIT="${KEEPALIVE_WAIT:-20}"      # 재시도 간격(초)

URL=$(grep -oE "SUPABASE_URL: *'[^']+'" "$CONFIG" 2>/dev/null | head -1 | cut -d"'" -f2)
KEY=$(grep -oE "SUPABASE_ANON_KEY: *'[^']+'" "$CONFIG" 2>/dev/null | head -1 | cut -d"'" -f2)
if [ -z "${URL:-}" ] || [ -z "${KEY:-}" ]; then
  echo "::error::${CONFIG} 에서 SUPABASE_URL / SUPABASE_ANON_KEY 를 읽지 못했습니다."
  exit 2
fi

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

# req <이름> <curl 인자...> → HTTP 상태코드 출력 (연결 자체가 안 되면 000)
req() {
  local name=$1; shift
  local code
  code=$(curl -sS -m 30 -o "$TMP/$name.body" -w '%{http_code}' "$@" 2>"$TMP/$name.err")
  [ -n "$code" ] || code=000
  printf '%s' "$code"
}

say() { echo "$*"; [ -n "${GITHUB_STEP_SUMMARY:-}" ] && echo "$*" >> "$GITHUB_STEP_SUMMARY"; return 0; }

rpc=000; tbl=000; auth=000
for i in $(seq 1 "$TRIES"); do
  rpc=$(req rpc -X POST "$URL/rest/v1/rpc/get_signed_contract" \
        -H "apikey: $KEY" -H "Authorization: Bearer $KEY" -H 'Content-Type: application/json' \
        --data '{"p_id":"00000000-0000-0000-0000-000000000000"}')
  tbl=$(req tbl "$URL/rest/v1/contract_templates?select=id&limit=1" \
        -H "apikey: $KEY" -H "Authorization: Bearer $KEY")
  auth=$(req auth "$URL/auth/v1/health" -H "apikey: $KEY")
  echo "시도 $i/$TRIES → DB(rpc)=$rpc  DB(table)=$tbl  Auth=$auth"

  # DB 까지 닿는 요청이 하나라도 200 이면 성공 (= 활동으로 기록됨)
  if [ "$rpc" = "200" ] || [ "$tbl" = "200" ]; then
    say "✅ Supabase 정상 — DB 응답 확인 (rpc=$rpc, table=$tbl, auth=$auth) · $(date -u '+%Y-%m-%d %H:%M UTC')"
    if [ "$rpc" != "200" ] || [ "$tbl" != "200" ] || [ "$auth" != "200" ]; then
      echo "::warning::일부 점검 요청이 200 이 아닙니다 (rpc=$rpc, table=$tbl, auth=$auth). 서버는 살아있지만 점검 항목을 확인해 보세요."
    fi
    exit 0
  fi
  # 540 = Supabase 가 "프로젝트 일시정지" 로 응답 → 재시도해도 소용없음
  if [ "$rpc" = "540" ] || [ "$tbl" = "540" ] || [ "$auth" = "540" ]; then break; fi
  [ "$i" -lt "$TRIES" ] && sleep "$WAIT"
done

if [ "$rpc" = "540" ] || [ "$tbl" = "540" ] || [ "$auth" = "540" ]; then
  why="프로젝트가 일시정지(Paused) 상태입니다. Supabase 대시보드에서 Restore project 를 눌러 복구하세요."
elif [ "$rpc" = "000" ] && [ "$tbl" = "000" ] && [ "$auth" = "000" ]; then
  why="서버에 연결되지 않습니다(DNS/네트워크). 프로젝트 정지 또는 Supabase 장애일 수 있습니다. 대시보드에서 상태를 확인하세요."
else
  why="서버는 응답하지만 DB 요청이 실패했습니다. 대시보드에서 프로젝트 상태를 확인하세요."
fi
say "❌ Supabase 점검 실패 (rpc=$rpc, table=$tbl, auth=$auth) — $why"
for n in rpc tbl auth; do
  [ -s "$TMP/$n.err" ]  && echo "  [$n] curl: $(head -c 300 "$TMP/$n.err")"
  [ -s "$TMP/$n.body" ] && echo "  [$n] body: $(head -c 300 "$TMP/$n.body")"
done
echo "::error::Supabase keep-alive 실패 — $why  (대시보드: https://supabase.com/dashboard/project/$(echo "$URL" | sed -E 's#https://([^.]+)\..*#\1#'))"
exit 1
