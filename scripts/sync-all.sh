#!/usr/bin/env bash
# 一键同步：本地 index.html + PDF 资产（vendor/ fonts/）→ GitHub main → 腾讯云 turbo-1 / helium-d，并核对哈希
#
#   ./scripts/sync-all.sh          推送 + 上传 + 核对
#   ./scripts/sync-all.sh --check  只读核对，不改任何东西
#
# 退出码：0 全部一致；1 核对不一致；2 前置条件不满足
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT" || exit 1
export PATH="/Users/helium/.workbuddy/binaries/node/cli-connector-packages/bin:$PATH"

FILE="index.html"
# [PDF 2026-12-15] 直接下载 PDF 的静态资产（dompdf.js 引擎 + Noto Serif SC 中文 TTF 子集）。
# [PDF 2026-12-15b] 字体换小（题库∪GB2312 子集 3MB×2，原 GBK 全集 6.7MB×2）+ 分段合并用的 pdf-lib。
#   与 index.html 一起进 GitHub（file:// 打开时走 jsDelivr 兜底）和腾讯云（同源 ./vendor、./fonts）。
EXTRA_FILES=(
  "vendor/dompdf-2.1.0.min.js"
  "vendor/pdf-lib-1.17.1.min.js"
  "fonts/noto-serif-sc-regular-sub.ttf"
  "fonts/noto-serif-sc-bold-sub.ttf"
)
ALL_FILES=("$FILE" "${EXTRA_FILES[@]}")
GH_REPO="dongjunnan1-jpg/My-project-performance"
ENV_ID="helium-d3gmru2j0ff7b83c3"
DIRS=("turbo-1" "helium-d")
URLS=(
  "https://turbo-1-helium-d3gmru2j0ff7b83c3.webapps.tcloudbase.com/"
  "https://helium-d-helium-d3gmru2j0ff7b83c3.webapps.tcloudbase.com/"
  "https://helium-d3gmru2j0ff7b83c3-1487211746.tcloudbaseapp.com/turbo-1/index.html"
  "https://helium-d3gmru2j0ff7b83c3-1487211746.tcloudbaseapp.com/helium-d/index.html"
)
# 额外资产只核对两个 webapps 域名（同一托管空间下的 /turbo-1/<f> 与 tcloudbaseapp 路径是同一份文件）
BASE_URLS=(
  "https://turbo-1-helium-d3gmru2j0ff7b83c3.webapps.tcloudbase.com/"
  "https://helium-d-helium-d3gmru2j0ff7b83c3.webapps.tcloudbase.com/"
)

CHECK_ONLY=0
[ "${1:-}" = "--check" ] && CHECK_ONLY=1

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
ok()  { printf '  \033[32m✓\033[0m %s\n' "$*"; }
bad() { printf '  \033[31m✗\033[0m %s\n' "$*"; }
sha_file() { shasum -a 256 "$1" | cut -d' ' -f1; }
sha_url()  {
  # [2026-12-15] 大文件（6.7MB 字体）+ 偶发 SSL 断连：失败不输出内容（调用方按空值判不一致），并自动重试
  curl -fsSL --max-time 180 --retry 4 --retry-delay 2 --retry-all-errors "$1?v=$(date +%s)" 2>/dev/null | shasum -a 256 | cut -d' ' -f1 || true
}
# 上传单个文件，最多试 3 次（tcb 偶尔报 hosting_deploy_failed / 超时，重试即过）
upload_one() {
  local d="$1" f="$2" out="" attempt=0
  while [ "$attempt" -lt 3 ]; do
    attempt=$((attempt+1))
    out="$(timeout 420 tcb -e "$ENV_ID" hosting deploy "$f" "$d/$f" --json 2>&1)"
    if printf '%s' "$out" | grep -q '"successCount": 1' && ! printf '%s' "$out" | grep -q '"error"'; then
      return 0
    fi
    [ "$attempt" -lt 3 ] && sleep $((attempt*3))
  done
  printf '%s' "$out" | tr -d '\n' | tail -c 300 >&2
  return 1
}

LOCAL_SHA="$(sha_file "$FILE")"
say "本地"
printf '  %s  %s bytes  %s\n' "$LOCAL_SHA" "$(stat -f %z "$FILE")" "$FILE"
for f in "${EXTRA_FILES[@]}"; do
  if [ -f "$f" ]; then
    printf '  %s  %s bytes  %s\n' "$(sha_file "$f")" "$(stat -f %z "$f")" "$f"
  else
    bad "缺少资产文件 $f"
    exit 2
  fi
done

# ---------- 推送 GitHub ----------
if [ "$CHECK_ONLY" = 0 ]; then
  say "GitHub 推送"
  if [ -n "$(git status --porcelain -- "${ALL_FILES[@]}")" ]; then
    bad "index.html 或 PDF 资产有未提交改动。先 git commit 再同步（脚本不自动提交，避免混进别的东西）"
    git status --short -- "${ALL_FILES[@]}" | sed 's/^/    /'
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
      API_ARGS=()
      for f in "${ALL_FILES[@]}"; do API_ARGS+=(--file "$f"); done
      if /opt/homebrew/bin/python3 scripts/gh_push_api.py --repo "$GH_REPO" "${API_ARGS[@]}"; then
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
  for d in "${DIRS[@]}"; do
    base="https://${d}-helium-d3gmru2j0ff7b83c3.webapps.tcloudbase.com/"
    for f in "${ALL_FILES[@]}"; do
      # [FIX 2026-12-06] 两处都会让上传静默失败却打印 ✓：
      #   ① `-e` 必须放在子命令**之前**（全局选项），放在末尾会被当成位置参数，
      #      CLI 直接报 "No valid identity found"；
      #   ② cloudPath 要写全 `目录/index.html`，只给目录名时行为不稳。
      #   另外不能只 grep successCount —— CLI 的失败返回里也可能带这个字段。
      #   [2026-12-15] 大文件上传偶发 hosting_deploy_failed/timeout ⇒ 交给 upload_one 重试。
      #   [2026-12-15] 额外资产（字体 ~6.7MB×2）线上哈希已一致就跳过，省得每次全量重传。
      if [ "$f" != "$FILE" ]; then
        rh="$(sha_url "${base}${f}" || true)"
        if [ -n "$rh" ] && [ "$rh" = "$(sha_file "$f")" ]; then
          ok "$d/$f 线上已是最新（跳过上传）"
          continue
        fi
      fi
      if upload_one "$d" "$f"; then
        ok "$d/$f 已上传（真假仍以末尾哈希核对为准）"
      else
        bad "$d/$f 上传失败（重试 3 次仍失败）"
      fi
    done
  done
fi

# ---------- 哈希核对 ----------
say "一致性核对"
FAIL=0

# GitHub：优先用本地 git 对象算远端 main 的 index.html 哈希（同内容、不受 API 限制影响）；
# 本地没有该提交（别人推的 / 未 fetch）时，再退回 gh api 读 blob。
# 注意：Blobs API 对 >1MB 的文件偶发返回空 content ⇒ base64 -d 得空串 ⇒ e3b0c442…（空哈希假报警）。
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
# GitHub 额外资产（用 git 对象直接算，避免大文件走 Blobs API）
if [ -n "$REMOTE_MAIN" ]; then
  for f in "${EXTRA_FILES[@]}"; do
    g="$(git show "$REMOTE_MAIN:$f" 2>/dev/null | shasum -a 256 | cut -d' ' -f1)"
    if [ "$g" = "$(sha_file "$f")" ]; then ok "GitHub == 本地  $f"; else bad "GitHub != 本地  $f"; FAIL=1; fi
  done
fi

i=0
for u in "${URLS[@]}"; do
  i=$((i+1))
  h="$(sha_url "$u")"
  host="$(printf '%s' "$u" | sed -E 's#https://([^/]+).*#\1#')"
  printf '  %-12s %s  (%s)\n' "线上$i" "$h" "$host"
  if [ "$h" = "$LOCAL_SHA" ]; then ok "线上$i == 本地"; else bad "线上$i != 本地"; FAIL=1; fi
done

for f in "${EXTRA_FILES[@]}"; do
  ls="$(sha_file "$f")"
  for base in "${BASE_URLS[@]}"; do
    h="$(sha_url "${base}${f}" || true)"
    if [ -n "$h" ] && [ "$h" = "$ls" ]; then
      ok "线上资产一致 ${base}${f}"
    else
      bad "线上资产不一致 ${base}${f}（${h:-读取失败}）"; FAIL=1
    fi
  done
done

say "结论"
if [ "$FAIL" = 0 ]; then
  printf '  \033[32m全部一致\033[0m：本地 / GitHub / 腾讯云 4 个入口 + PDF 资产同哈希 %s\n' "${LOCAL_SHA:0:12}"
else
  printf '  \033[31m存在不一致\033[0m，见上面标 ✗ 的项\n'
fi
exit "$FAIL"
