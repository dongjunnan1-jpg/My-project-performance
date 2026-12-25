#!/usr/bin/env bash
# 一键同步：本地 index.html + sounds/ 资产 → GitHub main → 腾讯云 tiku-9k4m2 → WorkBuddy tiku-helium，并核对各方哈希
#
#   ./scripts/sync-all.sh          推送 + 上传腾讯云 + 铺 WorkBuddy 部署目录 + 核对（WorkBuddy 覆盖发布由 Agent 调 workbuddy_sites_deploy 完成）
#   ./scripts/sync-all.sh --check  只读核对，不改任何东西
#
# 退出码：0 全部一致；1 核对不一致；2 前置条件不满足
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT" || exit 1
export PATH="/Users/helium/.workbuddy/binaries/node/cli-connector-packages/bin:$PATH"

FILE="index.html"
# [AUDIO 2026-12-15] 真实环境音资产（背景音播 ./sounds/*.mp3）。随 index.html 一起同步。
EXTRA_FILES=(
  "sounds/rain.mp3"
  "sounds/forest.mp3"
  "sounds/campfire.mp3"
  "sounds/waves.mp3"
  "sounds/cafe.mp3"
  "sounds/keyboard.mp3"
  "sounds/white.wav"
  "sounds/wind.mp3"
  # [PICKER 2026-12-15] 用户在勾选清单中选中的 21 种（Moodist 原始文件）
  "sounds/light-rain.mp3"
  "sounds/heavy-rain.mp3"
  "sounds/rain-on-car-roof.mp3"
  "sounds/rain-on-umbrella.mp3"
  "sounds/rain-on-tent.mp3"
  "sounds/rain-on-leaves.mp3"
  "sounds/river.mp3"
  "sounds/waterfall.mp3"
  "sounds/droplets.mp3"
  "sounds/temple.mp3"
  "sounds/typewriter.mp3"
  "sounds/singing-bowl.mp3"
  "sounds/train.mp3"
  "sounds/inside-a-train.mp3"
  "sounds/airplane.mp3"
  "sounds/rowing-boat.mp3"
  "sounds/binaural-delta.wav"
  "sounds/binaural-theta.wav"
  "sounds/binaural-alpha.wav"
  "sounds/binaural-beta.wav"
  "sounds/binaural-gamma.wav"
  "sounds/NOTICE.md"
)
GH_REPO="dongjunnan1-jpg/My-project-performance"
ENV_ID="helium-d3gmru2j0ff7b83c3"
DIRS=("tiku-9k4m2")
URLS=(
  "https://tiku-9k4m2-helium-d3gmru2j0ff7b83c3.webapps.tcloudbase.com/"
  "https://helium-d3gmru2j0ff7b83c3-1487211746.tcloudbaseapp.com/tiku-9k4m2/index.html"
)
ASSET_BASE_URLS=(
  "https://tiku-9k4m2-helium-d3gmru2j0ff7b83c3.webapps.tcloudbase.com/"
  "https://helium-d3gmru2j0ff7b83c3-1487211746.tcloudbaseapp.com/tiku-9k4m2/"
)
CANON_BY_DIR=(
  "https://tiku-9k4m2-helium-d3gmru2j0ff7b83c3.webapps.tcloudbase.com/"
)

CHECK_ONLY=0
VERIFY_ASSETS=0
for a in "${@}"; do
  [ "$a" = "--check" ] && CHECK_ONLY=1
  [ "$a" = "--verify-assets" ] && VERIFY_ASSETS=1
done

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
ok()  { printf '  \033[32m✓\033[0m %s\n' "$*"; }
bad() { printf '  \033[31m✗\033[0m %s\n' "$*"; }
sha_file() { shasum -a 256 "$1" | cut -d' ' -f1; }
sha_url()  { curl -fsS --max-time 120 --retry 4 --retry-all-errors "$1?v=$(date +%s)" 2>/dev/null | shasum -a 256 | cut -d' ' -f1; }
LAST_UPLOAD_ERR=""
upload_one() {
  # $1 = 远端目录, $2 = 本地文件；失败重试 3 次（大文件偶发 hosting_deploy_failed/timeout）
  local d="$1" f="$2" try out
  for try in 1 2 3; do
    out="$(timeout 240 tcb -e "$ENV_ID" hosting deploy "$f" "$d/$f" --json 2>&1)"
    if printf '%s' "$out" | grep -q '"successCount": 1' && ! printf '%s' "$out" | grep -q '"error"'; then
      return 0
    fi
    LAST_UPLOAD_ERR="$(printf '%s' "$out" | tr -d '\n' | tail -c 220)"
    sleep 2
  done
  return 1
}

LOCAL_SHA="$(sha_file "$FILE")"
say "本地"
printf '  %s  %s bytes\n' "$LOCAL_SHA" "$(stat -f %z "$FILE")"
for f in "${EXTRA_FILES[@]}"; do
  printf '  %s  %s (%s bytes)\n' "$(sha_file "$f")" "$f" "$(stat -f %z "$f")"
done

# ---------- 推送 GitHub ----------
if [ "$CHECK_ONLY" = 0 ]; then
  say "GitHub 推送"
  if [ -n "$(git status --porcelain -- "$FILE" "${EXTRA_FILES[@]}")" ]; then
    bad "有未提交改动（index.html 或 sounds/）。先 git commit 再同步（脚本不自动提交，避免混进别的东西）"
    exit 2
  fi
  LOCAL_HEAD="$(git rev-parse HEAD)"
  REMOTE_HEAD="$(gh api "repos/$GH_REPO/git/ref/heads/main" --jq '.object.sha' 2>/dev/null)"
  if [ -z "$REMOTE_HEAD" ]; then
    printf '  读不到远端 main，先试代理自愈…\n'
    bash scripts/net-recover.sh >/dev/null 2>&1 || true
    REMOTE_HEAD="$(gh api "repos/$GH_REPO/git/ref/heads/main" --jq '.object.sha' 2>/dev/null)"
  fi
  if [ -z "$REMOTE_HEAD" ]; then
    bad "读不到远端 main（gh 未登录或网络不通）；先跑 scripts/net-recover.sh 看代理"
    exit 2
  fi
  if [ "$LOCAL_HEAD" = "$REMOTE_HEAD" ]; then
    ok "远端 main 已是 ${LOCAL_HEAD}（跳过）"
  else
    printf '  本地 %s → 远端 %s\n' "${LOCAL_HEAD:0:8}" "${REMOTE_HEAD:0:8}"
    if GIT_TERMINAL_PROMPT=0 timeout 60 git push origin main >/dev/null 2>&1; then
      ok "git push 成功"
    else
      printf '  git push 不通（代理常返回 502），改走 Git Data API\n'
      if /opt/homebrew/bin/python3 scripts/gh_push_api.py --repo "$GH_REPO" --file "$FILE"; then
        ok "API 推送成功"
      else
        bad "API 推送失败"; exit 2
      fi
    fi
  fi

  # ---------- 硬闸门（§0.0 铁律）：GitHub 上必须真的存在本地 HEAD，否则一步都不许往腾讯云走 ----------
  say "闸门：确认 GitHub main 已含本地 HEAD"
  GHNOW=""
  for _i in 1 2 3 4 5; do
    GHNOW="$(gh api "repos/$GH_REPO/git/ref/heads/main" --jq '.object.sha' 2>/dev/null)"
    [ "$GHNOW" = "$LOCAL_HEAD" ] && break
    sleep 2
  done
  if [ "$GHNOW" != "$LOCAL_HEAD" ]; then
    bad "GitHub main = ${GHNOW:-<读取失败>}，本地 HEAD = $LOCAL_HEAD"
    bad "GitHub 未同步 ⇒ 按 §0.0 铁律本轮不上传腾讯云（禁止「线上新、仓库旧」）"
    exit 2
  fi
  ok "GitHub main = 本地 HEAD（${LOCAL_HEAD:0:8}）"
fi

# ---------- 上传腾讯云 ----------
if [ "$CHECK_ONLY" = 0 ]; then
  say "腾讯云静态托管上传"
  di=0
  for d in "${DIRS[@]}"; do
    # [FIX 2026-12-06] `-e` 必须在子命令之前（全局选项）；cloudPath 写全 `目录/文件`。
    if upload_one "$d" "$FILE"; then
      ok "$d/$FILE 已上传"
    else
      bad "$d/$FILE 上传失败（重试 3 次）：$LAST_UPLOAD_ERR"
    fi
    canon="${CANON_BY_DIR[$di]}"
    for f in "${EXTRA_FILES[@]}"; do
      ls="$(sha_file "$f")"
      # 线上已一致就跳过上传（省流量/时间；一致性仍以末尾核对为准）
      rh="$(sha_url "${canon}${f}")"
      if [ "$rh" = "$ls" ]; then
        ok "$d/$f 线上已一致（跳过上传）"
        continue
      fi
      if upload_one "$d" "$f"; then
        ok "$d/$f 已上传"
      else
        bad "$d/$f 上传失败（重试 3 次）：$LAST_UPLOAD_ERR"
      fi
    done
    di=$((di + 1))
  done
fi

# ---------- 四方核对 ----------
say "一致性核对"
FAIL=0

# GitHub：优先用本地 git 对象算远端 main 的文件哈希（同内容、不受 API 限制影响）；
# 本地没有该提交（别人推的 / 未 fetch）时，再退回 gh api 读 blob。
EMPTY_SHA="e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
REMOTE_MAIN="$(gh api "repos/$GH_REPO/git/ref/heads/main" --jq '.object.sha' 2>/dev/null)"
GH_SHA=""
if [ -n "$REMOTE_MAIN" ]; then
  GH_SHA="$(git show "$REMOTE_MAIN:$FILE" 2>/dev/null | shasum -a 256 | cut -d' ' -f1)"
  [ "$GH_SHA" = "$EMPTY_SHA" ] && GH_SHA=""
  if [ -z "$GH_SHA" ]; then
    ROOT_TREE="$(gh api "repos/$GH_REPO/git/commits/$REMOTE_MAIN" --jq '.tree.sha' 2>/dev/null)"
    BLOB="$(gh api "repos/$GH_REPO/git/trees/$ROOT_TREE" --jq ".tree[] | select(.path==\"$FILE\") | .sha" 2>/dev/null)"
    [ -n "$BLOB" ] && GH_SHA="$(gh api "repos/$GH_REPO/git/blobs/$BLOB" --jq '.content' 2>/dev/null | tr -d '\n' | base64 -d | shasum -a 256 | cut -d' ' -f1)"
    [ "$GH_SHA" = "$EMPTY_SHA" ] && GH_SHA=""
  fi
fi
printf '  %-12s %s\n' "本地" "$LOCAL_SHA"
if [ -n "$GH_SHA" ]; then
  printf '  %-12s %s\n' "GitHub" "$GH_SHA"
  if [ "$GH_SHA" = "$LOCAL_SHA" ]; then ok "GitHub == 本地"; else bad "GitHub != 本地"; FAIL=1; fi
else
  bad "读不到 GitHub 上的 $FILE"; FAIL=1
fi

i=0
for u in "${URLS[@]}"; do
  i=$((i+1))
  h="$(sha_url "$u")"
  host="$(printf '%s' "$u" | sed -E 's#https://([^/]+).*#\1#')"
  printf '  %-12s %s  (%s)\n' "线上$i" "$h" "$host"
  if [ "$h" = "$LOCAL_SHA" ]; then ok "线上$i == 本地"; else bad "线上$i != 本地"; FAIL=1; fi
done

# 资产（sounds/*）：默认只核对 本地 == GitHub（不下载线上大文件，避免每次校验烧掉几十 MB 网关流量/资源点）。
# 需要逐字节核对线上音效时显式加 --verify-assets（会从两个腾讯云入口各下载一遍全部音效，≈90MB，约 70 资源点）。
say "资产核对"
for f in "${EXTRA_FILES[@]}"; do
  ls="$(sha_file "$f")"
  if [ -n "$REMOTE_MAIN" ]; then
    ghs="$(git show "$REMOTE_MAIN:$f" 2>/dev/null | shasum -a 256 | cut -d' ' -f1)"
  else
    ghs=""
  fi
  fbad=0
  [ "$ghs" = "$ls" ] || { bad "GitHub 资产不一致：${f}（${ghs:-读不到}）"; fbad=1; FAIL=1; }
  if [ "$VERIFY_ASSETS" = 1 ]; then
    for base in "${ASSET_BASE_URLS[@]}"; do
      h="$(sha_url "${base}${f}")"
      if [ "$h" != "$ls" ]; then
        bad "线上资产不一致：${base}${f}（${h:-读取失败}）"; fbad=1; FAIL=1
      fi
    done
  fi
  [ "$fbad" = 0 ] && ok "资产一致：${f}（本地 == GitHub${VERIFY_ASSETS:+}）"
done
[ "$VERIFY_ASSETS" = 1 ] || printf '  \033[33m注\033[0m 未加 --verify-assets，跳过下载线上音效核对（省网关流量）\n'


# ---------- WorkBuddy 轻量发布（第二上线入口，2026-12-25 起必发）----------
say "WorkBuddy 站（tiku-helium）"
if [ "$CHECK_ONLY" = 0 ]; then
  bash scripts/deploy-wb-site.sh
  wbrc=$?
  if [ "$wbrc" = 3 ]; then
    printf '  \033[33m目录已就绪，待 workbuddy_sites_deploy 覆盖发布；发布后重跑 --check\033[0m\n'
  elif [ "$wbrc" != 0 ]; then
    bad "WorkBuddy 部署目录同步失败（rc=$wbrc）"; FAIL=1
  fi
else
  bash scripts/deploy-wb-site.sh --check || FAIL=1
fi

say "结论"
if [ "$FAIL" = 0 ]; then
  printf '  \033[32m全部一致\033[0m：本地 / GitHub / 腾讯云线上入口 / WorkBuddy 同哈希 %s（sounds/ 本地==GitHub）\n' "${LOCAL_SHA:0:12}"
else
  printf '  \033[31m存在不一致\033[0m，见上面标 ✗ 的项\n'
fi
exit "$FAIL"
