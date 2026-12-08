#!/bin/sh
# v1.2 三写点之三（缺席补写·SDE 一次性跑·CTO 方案 ae9b5d15d §一）
# 扫 workspace r-duty-{seat} 下最新 session-<uuid> 目录名 → 生成 <seat>.json（~/.dsh/sessions/）
# 用法：sudo -u fleet sh backfill-seat-json.sh [--dry-run]
DSH_SESSIONS="${HOME}/.dsh/sessions"
WS_ROOT="${HOME}/.dsh/workspaces"
DRY=0
[ "$1" = "--dry-run" ] && DRY=1
mkdir -p "$DSH_SESSIONS"
ls "$WS_ROOT" 2>/dev/null | grep '^r-duty-' | while read -r seat; do
  latest=$(ls -1 "$WS_ROOT/$seat" 2>/dev/null | grep '^session-' | sort | tail -1)
  [ -z "$latest" ] && continue
  uuid=$(echo "$latest" | sed -n 's/^session-\([0-9a-fA-F-]*\)$/\1/p')
  [ -z "$uuid" ] && continue
  out="$DSH_SESSIONS/$seat.json"
  if [ "$DRY" = "1" ]; then
    echo "DRY $seat -> session-$uuid"
  else
    printf '{\n  "name": "%s",\n  "sessionId": "session-%s",\n  "cwd": "%s/%s",\n  "status": "idle",\n  "updated_at": "%s"\n}\n' \
      "$seat" "$uuid" "$WS_ROOT" "$seat" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$out"
    echo "WROTE $out (session-$uuid)"
  fi
done
