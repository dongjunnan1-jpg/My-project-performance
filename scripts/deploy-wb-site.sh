#!/usr/bin/env bash
# WorkBuddy 轻量发布站（tiku-helium）同步与核对
#
#   ./scripts/deploy-wb-site.sh          把 index.html/icon/sounds 同步进 wb-tiku-site 并校验，提示下一步调用 workbuddy_sites_deploy
#   ./scripts/deploy-wb-site.sh --check  只核对 WorkBuddy 线上 index.html 与本地是否同哈希
#
# 说明：真正的「覆盖发布」必须由 Agent 调 workbuddy_sites_deploy（见 performance-project SKILL.md §6.5），
#      本脚本只负责把本地产物铺到部署目录 / 核对线上，不能代替发布动作。
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT" || exit 1

WB_DIR="/Users/helium/WorkBuddy/spaces/2026_12_17_20-35-05-05/wb-tiku-site"
WB_BASE="https://tiku-helium.app.workbuddy.host"
WB_SHARE="7WLACA32XR"
WB_FILES=(index.html icon.png icon.svg)

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
ok()  { printf '  \033[32m✓\033[0m %s\n' "$*"; }
bad() { printf '  \033[31m✗\033[0m %s\n' "$*"; }
sha_file() { shasum -a 256 "$1" | cut -d' ' -f1; }
sha_wb() { curl -fsS --max-time 120 --retry 3 --retry-all-errors "${WB_BASE}/$1?sharecode=${WB_SHARE}&v=$(date +%s)" 2>/dev/null | shasum -a 256 | cut -d' ' -f1; }

CHECK_ONLY=0
[ "${1:-}" = "--check" ] && CHECK_ONLY=1

LOCAL_SHA="$(sha_file index.html)"

if [ "$CHECK_ONLY" = 0 ]; then
  say "同步到 WorkBuddy 部署目录"
  [ -d "$WB_DIR" ] || { bad "部署目录不存在：$WB_DIR"; exit 2; }
  for f in "${WB_FILES[@]}"; do
    [ -f "$f" ] && cp -p "$f" "$WB_DIR/$f"
  done
  if [ -d sounds ]; then
    mkdir -p "$WB_DIR/sounds"
    rsync -a --delete --exclude '.DS_Store' sounds/ "$WB_DIR/sounds/"
  fi
  for f in "${WB_FILES[@]}"; do
    if [ -f "$WB_DIR/$f" ] && [ "$(sha_file "$WB_DIR/$f")" = "$(sha_file "$f")" ]; then
      ok "$WB_DIR/$f == 本地"
    else
      bad "$WB_DIR/$f 与本地不一致"; exit 1
    fi
  done
  ok "sounds/ 已同步（$(ls "$WB_DIR/sounds" | wc -l | tr -d ' ') 个文件）"
fi

say "核对 WorkBuddy 线上（${WB_BASE}）"
REMOTE_SHA="$(sha_wb index.html)"
printf '  %-10s %s\n' "本地" "$LOCAL_SHA"
printf '  %-10s %s\n' "WorkBuddy" "${REMOTE_SHA:-<读取失败>}"
if [ "$REMOTE_SHA" = "$LOCAL_SHA" ]; then
  ok "WorkBuddy 线上 == 本地"
  RC=0
else
  if [ "$CHECK_ONLY" = 1 ]; then
    bad "WorkBuddy 线上 != 本地"
  else
    printf '  线上还是旧版：请由 Agent 调用 workbuddy_sites_deploy 覆盖发布下列目录，然后再跑 --check：\n'
    printf '    %s  (domainPrefix=tiku-helium, entryHtml=index.html, language=static, appName=Helium 刷题题库)\n' "$WB_DIR"
  fi
  RC=1
fi

if [ "$CHECK_ONLY" = 0 ] && [ "$RC" = 1 ]; then
  printf '\n  \033[33m下一步\033[0m：workbuddy_sites_deploy → %s\n' "$WB_DIR"
  exit 3
fi
exit "$RC"
