#!/usr/bin/env bash
# 一键"提交 → 推送分支 → 建 PR 并在 GitHub 上合并进 main → 部署 → 线上检查 → tag 和 Release"。
# 流程约定见 docs/workflow.md，Claude Code 里是 /deploy。需要 gh 已登录（gh auth status）。
# 输出尽量少：每步一行，出错才打印细节。
#
# 多个会话同时跑时排队（tools/deploy-lock.sh，#263）：提交完就排队，前面的做完才合并 main、测试、上线。
#
# 用法：tools/ship.sh [-v vX.Y] [-m 提交信息文件] [-c 6,27] [--tag] [--no-deploy] [--no-pr] [--live-verify] [--skip-verify] [--skip-tests] [--on 执行机]
#   -v vX.Y          发版：把 README.md 标题和 index.html 的 <small> 改成这个版本号
#   -m 文件          提交信息（首行 "vX.Y：摘要"，版本号必须和 README 一致）。工作区没改动时可省略
#   -c 6,27          这次 PR 关闭的 issue 编号（逗号分隔），写成 PR 正文里的 "Closes #N"，合并后 GitHub 自动关闭
#   --on 执行机      本次 verify 和全套回归都交给指定执行机，不改共享默认值
#   --no-pr          不走 PR，在本地把分支并入 main 再推送（gh 不能用时的备用办法）
#   --tag            部署成功后给 main 打 tag（版本号就是 tag 名，带注释 = 提交首行）并推送，回滚靠它（docs/deploy.md）。
#                    同一个版本的 tag 已经在别的提交上时报错，不移动已发布的 tag
#   --no-deploy      只提交、合并和推送，不部署（加了 --tag 就在推送 main 后打）
#                    加了 --tag 时还会建 GitHub Release；同名 Milestone 的 issue 都关了就关掉 Milestone
#   --live-verify    部署后再用无头浏览器验证线上（慢，约 1 分钟）
#   --skip-verify    跳过本地 verify（只改了文档时会自动跳过）
#   --skip-tests     跳过推送前的回归测试（只改了文档时会自动跳过）。只在 tools/regress.sh 哪台都跑不成、已经在别处跑过全套时用，跑过的结果写进提交说明
set -euo pipefail
# SHIP_DIR：要发布的仓库目录，默认是脚本所在的仓库
cd "${SHIP_DIR:-$(dirname "$0")/..}"

RUNNER=()
VER="" MSG="" DEPLOY=1 LIVE=0 SKIPV=0 SKIPT=0 TAG=0 PR=1 CLOSES=""
while [ $# -gt 0 ]; do
  case "$1" in
    -v) VER="$2"; shift 2 ;;
    -m) MSG="$2"; shift 2 ;;
    --no-deploy) DEPLOY=0; shift ;;
    --live-verify) LIVE=1; shift ;;
    --skip-verify) SKIPV=1; shift ;;
    --on) [ -n "${2:-}" ] || die "--on 缺少执行机"; RUNNER=(--on "$2"); shift 2 ;;
    --skip-tests) SKIPT=1; shift ;;
    --tag) TAG=1; shift ;;
    -c) CLOSES="$2"; shift 2 ;;
    --no-pr) PR=0; shift ;;
    *) echo "未知参数：$1"; exit 2 ;;
  esac
done
die() { echo "✗ $*"; exit 1; }
SITE=https://game.lightup.host
source tools/deploy-lock.sh   # 发布排队锁（#263）
if [ $PR = 1 ]; then
  gh auth status >/dev/null 2>&1 || die "gh 没登录（gh auth login），或者加 --no-pr 走本地合并"
  REPO=$(gh repo view --json nameWithOwner -q .nameWithOwner) || die "gh 读不到仓库信息"
fi
[ -z "$CLOSES" ] || [[ "$CLOSES" =~ ^[0-9]+(,[0-9]+)*$ ]] || die "-c 的格式应为 6 或 6,27：$CLOSES"

# ---- 1. 版本号 ----
if [ -n "$VER" ]; then
  [[ "$VER" =~ ^v[0-9]+\.[0-9]+$ ]] || die "版本号格式应为 vX.Y：$VER"
  sed -i -E "1s/v[0-9]+\.[0-9]+/$VER/" README.md
  sed -i -E "s#<small>v[0-9]+\.[0-9]+</small>#<small>$VER</small>#" index.html
fi
CUR=$(head -1 README.md | grep -oE 'v[0-9]+\.[0-9]+') || die "README.md 第一行没有版本号"
grep -q "<small>$CUR</small>" index.html || die "index.html 的版本号和 README（$CUR）不一致"

# ---- 2. 提交 ----
BR=$(git branch --show-current)
[ -n "$BR" ] || die "当前不在任何分支上"
git add -A
if git diff --cached --quiet; then
  echo "· 没有新改动，跳过提交"
else
  [ -n "$MSG" ] && [ -f "$MSG" ] || die "有改动但没给提交信息文件（-m）"
  head -1 "$MSG" | grep -qE "^$CUR：" || die "提交信息首行应以 \"$CUR：\" 开头（当前版本 $CUR）"
  CHANGED=$(git diff --cached --name-only)
  if [ $SKIPV = 0 ] && echo "$CHANGED" | grep -qvE '^(docs/|\.claude/|.*\.md$)'; then
    if OUT=$(tools/run.sh "${RUNNER[@]}" node tools/verify.mjs --modes menu,duel 2>&1); then
      echo "✓ verify：$(echo "$OUT" | tail -1)"
    else
      git reset -q; echo "$OUT" | tail -8; die "verify 没通过，已取消暂存，什么都没提交"
    fi
  else
    echo "· 跳过 verify（只改了文档或指定跳过）"
  fi
  git commit -q -F "$MSG"
  echo "✓ 提交 $(git log --oneline -1)"
fi

# ---- 发布排队（#263）----
# 上面的提交和本地 verify 各会话可以并行；从这里起（合并 main → 回归测试 → 推送 → 合并 PR → 部署 → tag → 关 issue）一次只能一个。
# 回归测试也在锁里：测过的就是合并了最新 main、马上要上线的代码，不会被排在前面刚上线的改动绕过去。锁到脚本退出才放
deploy_lock "ship.sh $CUR（分支 $BR，$(pwd)）" || die "没排上发布队（已经提交，没推送）：前面的发布做完后再跑一次"
# 并行开发的两个会话可能定了同一个新版本号：排在前面的已经用它发布了（有了 tag），这里停下换号，不然 tag 打不上、线上版本号重复
if [ $TAG = 1 ]; then
  git fetch -q --tags origin
  if OLD=$(git rev-parse -q --verify "refs/tags/$CUR^{commit}") && ! git merge-base --is-ancestor HEAD "$OLD"; then
    die "版本 $CUR 已经被别的发布用了（tag 在 $(git rev-parse --short "$OLD")）：用 -v 换下一个版本号再跑（已经提交，没推送）"
  fi
fi

# ---- 3a. 先把 main 合进分支（#47）----
# 几个 PR 从同一个旧 main 开出来，前一个上线后，后面的会在版本号和文档登记这几处冲突，GitHub 上合并不了。
# 只有这几处冲突时自动解决：版本号、status.md 取分支自己的（逐段，不冲突的地方照常合并）。LEDGER_UNION 里的文件两边都留（现在没有）。
# 别的文件冲突就放弃合并、退出，交给人处理。
LEDGER_OURS="README.md index.html docs/status.md"
LEDGER_UNION=""
sync_main() {
  git fetch -q origin main
  git merge-base --is-ancestor origin/main HEAD && return 0
  local mainver; mainver=$(git show origin/main:README.md | head -1 | grep -oE 'v[0-9]+\.[0-9]+' || true)
  if [ -n "$mainver" ] && [ "$mainver" != "$CUR" ] && [ "$(printf '%s\n%s\n' "$mainver" "$CUR" | sort -V | tail -1)" = "$mainver" ]; then
    die "分支版本 $CUR 比 main 上的 $mainver 旧，上线会让版本号倒退：用 -v 改成更新的版本号，或者先上线版本号小的 PR"
  fi
  if git merge -q --no-edit origin/main >/dev/null 2>&1; then
    git commit -q --amend -m "$CUR：合并 main" >/dev/null
    echo "✓ 合并 main 进分支（没有冲突）"; return 0
  fi
  local f bad="" fixed=""
  for f in $(git diff --name-only --diff-filter=U); do
    case " $LEDGER_OURS $LEDGER_UNION " in *" $f "*) ;; *) bad="$bad $f" ;; esac
  done
  if [ -n "$bad" ]; then git merge --abort; die "和 main 冲突，不是版本登记，要人来解决：$bad"; fi
  local tmp; tmp=$(mktemp -d)
  for f in $(git diff --name-only --diff-filter=U); do
    git show ":1:$f" > "$tmp/base" 2>/dev/null || : > "$tmp/base"
    git show ":2:$f" > "$tmp/ours"; git show ":3:$f" > "$tmp/theirs"
    case " $LEDGER_UNION " in *" $f "*) mode=--union ;; *) mode=--ours ;; esac
    git merge-file -q $mode "$tmp/ours" "$tmp/base" "$tmp/theirs" || true
    cp "$tmp/ours" "$f"; git add "$f"; fixed="$fixed $f"
  done
  rm -rf "$tmp"
  grep -lE '^(<<<<<<<|>>>>>>>) ' $LEDGER_OURS $LEDGER_UNION 2>/dev/null && { git merge --abort; die "自动解决后还有冲突标记，已放弃合并"; }
  git commit -q -m "$CUR：合并 main，自动解决版本号和文档登记的冲突" -m "冲突文件：$fixed"
  echo "✓ 合并 main 进分支，自动解决了：$fixed"
}

# ---- 3b. 回归测试（#180）：推送前把 tools/tests/ 全跑一遍（含性能预算），不过就不推送 ----
# 在哪跑由 tools/regress.sh 按 tools/runners.conf 定（现在 GitHub 的 Mac 优先，跑不成退 Colab、再退 astra，#271、#284）。GitHub 约 6 分钟（Colab 约 15、astra 约 40 分钟）
# 比的是和 origin/main 的差别：只改了文档就跳过
run_tests() {
  git fetch -q origin main
  if [ $SKIPT = 1 ]; then echo "· 跳过回归测试（--skip-tests）"; return 0; fi
  local changed out rc=0
  changed=$(git diff --name-only origin/main...HEAD)   # 先读进变量：pipefail 下 git diff | grep -q 会被 SIGPIPE 误判（#85 同类）
  if [ -z "$changed" ] || ! grep -qvE '^(docs/|\.claude/|.*\.md$)' <<<"$changed"; then echo "· 跳过回归测试（只改了文档）"; return 0; fi
  # 边跑边打印（#281）：每个测试跑完打一行，完整输出存 tools/out/ship-regress.log；以前收进变量跑完才出，Colab 上 15 分钟没动静像卡住了。
  # 9>&-：不把发布锁的文件描述符传给 regress.sh，它万一留下后台进程也不会一直占着锁（#263）
  echo "· 回归测试（tools/regress.sh），长测试每 30 秒报告进度："
  local log=tools/out/ship-regress.log; mkdir -p tools/out
  set +e
  tools/regress.sh "${RUNNER[@]}" 9>&- 2>&1 | tee "$log" \
    | grep --line-buffered -E '^(✓|✗|·) |^     FAIL|^\[regress\] |^\[gh\] |^\[colab\] (开机|没改|开不了|colab|代码传|环境没|没拿回|没有)|槽位都在用|独占' \
    | sed -u 's/^/    /'
  rc=${PIPESTATUS[0]}
  set -e
  out=$(cat "$log")
  local where; where=$(echo "$out" | grep '^\[regress\] 执行机' | tail -1 | sed 's/^\[regress\] //')
  if [ $rc = 0 ]; then echo "✓ 回归测试：$(echo "$out" | grep '^回归测试' | tail -1 | sed 's/^回归测试：//')（$where）"; return 0; fi
  [ $rc = 1 ] && die "回归测试没通过（已经提交，没推送）：修好再跑；$where，完整输出在 $log"
  die "回归测试没跑成（退出码 $rc，GitHub、Colab 和 astra 都不行？）：按 docs/testing.md 的\"回归测试\"排查，在别处跑完全套再加 --skip-tests；输出在 $log"
}

# ---- 3. 并入 main 并推送（分支也推，分支不删） ----
PRNUM=""
if [ "$BR" != main ]; then
  if [ $PR = 1 ]; then
    PRE=$(git rev-parse HEAD); sync_main
    # 合并后的代码没验证过：除非只动了文档或指定跳过，再跑一次 verify
    if [ $SKIPV = 0 ] && git diff --name-only "$PRE" HEAD | grep -qvE '^(docs/|\.claude/|.*\.md$)'; then
      OUT=$(tools/run.sh "${RUNNER[@]}" node tools/verify.mjs --modes menu,duel 2>&1) || { echo "$OUT" | tail -8; die "合并 main 后 verify 没通过（分支上已有合并提交，没推送）"; }
      echo "✓ 合并后 verify：$(echo "$OUT" | tail -1)"
    fi
  fi
  run_tests
  git push -q -u origin "$BR" && echo "✓ 推送分支 $BR"
  if [ $PR = 1 ]; then
    # 建 PR（这个分支已有开着的 PR 就沿用），在 GitHub 上用合并提交并入 main，不删分支
    PRNUM=$(gh pr list --head "$BR" --state open --json number -q '.[0].number')
    if [ -z "$PRNUM" ]; then
      BODY=$(mktemp)
      { git log -1 --format=%b | grep -v '^Co-Authored-By' | sed -e :a -e '/^\n*$/{$d;N;ba' -e '}' || true
        if [ -n "$CLOSES" ]; then echo; for n in ${CLOSES//,/ }; do echo "Closes #$n"; done; fi
      } > "$BODY"
      MS=(); gh api "repos/$REPO/milestones?state=open&per_page=100" -q '.[].title' | grep -qx "$CUR" && MS=(--milestone "$CUR")
      URL=$(gh pr create --base main --head "$BR" --title "$(git log -1 --format=%s)" --body-file "$BODY" "${MS[@]}") \
        || { rm -f "$BODY"; die "建 PR 失败"; }
      rm -f "$BODY"; PRNUM=${URL##*/}
      echo "✓ 建 PR #$PRNUM $URL"
    else
      echo "· 沿用开着的 PR #$PRNUM"
      if [ -n "$CLOSES" ]; then
        BODY=$(mktemp); gh pr view "$PRNUM" --json body -q .body > "$BODY" || true
        for n in ${CLOSES//,/ }; do grep -qx "Closes #$n" "$BODY" || printf '\nCloses #%s' "$n" >> "$BODY"; done
        # 不用 gh pr edit：gh 2.46 会去读已下线的 Projects (classic)，报 GraphQL 错（#31 上线因此失败），改走 REST
        gh api -X PATCH "repos/$REPO/pulls/$PRNUM" -F "body=@$BODY" >/dev/null || echo "! 没改成 PR 正文（Closes 没加上，合并后手动关 issue）"
        rm -f "$BODY"
      fi
    fi
    gh pr merge "$PRNUM" --merge >/dev/null 2>&1 \
      || die "PR #$PRNUM 合并失败（多半是和 main 冲突）：在分支上 git merge origin/main 解决冲突后再跑一次"
    echo "✓ PR #$PRNUM 已合并进 main"
    # 切到 GitHub 上合并后的 main 来部署。main 已经在别的 worktree 里检出时（比如主目录）用分离头指针，
    # 本地 main 留给那个目录；没被占用就照常切到本地 main 并拉到最新
    git fetch -q origin main
    if git worktree list --porcelain | grep -qx 'branch refs/heads/main'; then
      git checkout -q --detach origin/main
    else
      git checkout -q main
      git pull -q --ff-only origin main || { git checkout -q "$BR"; die "本地 main 拉不下来（本地 main 有没推送的提交？）"; }
    fi
  else
    git checkout -q main
    git pull -q --ff-only origin main
    git merge -q --no-edit "$BR" || { git merge --abort 2>/dev/null; git checkout -q "$BR"; die "合并 $BR 到 main 有冲突，已放弃合并"; }
    echo "✓ $BR 并入 main（本地合并）"
  fi
fi
# PR 合并的已经在 GitHub 上了，不用再推
if [ "$BR" = main ]; then run_tests; fi
if [ "$BR" = main ] || [ $PR = 0 ]; then git push -q origin main && echo "✓ 推送 main $(git rev-parse --short HEAD)"; fi

# ---- 4. 从 main 部署 ----
if [ $DEPLOY = 1 ]; then
  ./deploy.sh >/dev/null 2>&1 || { [ "$BR" != main ] && git checkout -q "$BR"; die "deploy.sh 失败，手动运行 ./deploy.sh 看报错"; }
  # deploy.sh 最后会让 fps-game 的 Caddy 重载配置，刚重载完的一两秒里请求可能失败，所以检查不通过时隔 2 秒重试，最多 3 次
  for try in 1 2 3; do
    BAD=""
    for u in / /js/main.js /maps/yard.json /assets/models/human/init_soldier.glb; do
      c=$(curl -s -o /dev/null -w '%{http_code}' "$SITE$u"); [ "$c" = 200 ] || BAD="$BAD $u=$c"
    done
    for u in /refer/ak.png /.git/HEAD /docs/README.md /server/api.py; do
      c=$(curl -s -o /dev/null -w '%{http_code}' "$SITE$u"); [ "$c" = 404 ] || BAD="$BAD $u=$c(应为404)"
    done
    # 先读进变量再匹配：pipefail 下 curl | grep -q，grep 匹配到就退出，curl 还没写完会 SIGPIPE，整条管道算失败（#85 上线时连续误报）
    PAGE=$(curl -s "$SITE/" || true); grep -q "<small>$CUR</small>" <<<"$PAGE" || BAD="$BAD 线上页面不是$CUR"
    HEALTH=$(curl -s "$SITE/api/health" || true); grep -q '"ok": true' <<<"$HEALTH" || BAD="$BAD 开发接口/api/health不通"
    [ -z "$BAD" ] && break
    if [ $try -lt 3 ]; then sleep 2; fi
  done
  [ -z "$BAD" ] || { [ "$BR" != main ] && git checkout -q "$BR"; die "线上检查失败：$BAD"; }
  echo "✓ 已部署 $CUR，线上检查通过"
  if [ $LIVE = 1 ]; then
    OUT=$(tools/run.sh "${RUNNER[@]}" node tools/verify.mjs --url "$SITE" --modes menu,duel 2>&1) && echo "✓ 线上 verify：$(echo "$OUT" | tail -1)" \
      || { echo "$OUT" | tail -8; echo "✗ 线上 verify 没通过"; }
  fi
fi

# ---- 5. 打 tag（部署失败的话上面已经退出，不会打）----
if [ $TAG = 1 ]; then
  HEAD=$(git rev-parse HEAD)
  if OLD=$(git rev-parse -q --verify "refs/tags/$CUR^{commit}"); then
    [ "$OLD" = "$HEAD" ] || { [ "$BR" != main ] && git checkout -q "$BR"; die "tag $CUR 已经在 $(git rev-parse --short "$OLD") 上，不移动已发布的 tag；要打新 tag 请用新版本号 -v"; }
    echo "· tag $CUR 已经在当前提交上"
  else
    git tag -a "$CUR" -m "$(git log -1 --format=%s)"
  fi
  git push -q origin "refs/tags/$CUR" && echo "✓ tag $CUR → $(git rev-parse --short HEAD)，已推送"

  # GitHub Release：说明用这个版本第一次提交的正文，附上 PR；已经有了就不动
  if [ $PR = 1 ]; then
    if gh release view "$CUR" >/dev/null 2>&1; then
      echo "· Release $CUR 已存在"
    else
      NOTES=$(mktemp)
      FIRST=$(git log --format='%H %s' HEAD | grep -E "^[0-9a-f]+ $CUR：" | tail -1 | cut -d' ' -f1 || true)
      { git log -1 --format=%b "${FIRST:-HEAD}" | grep -v '^Co-Authored-By' || true
        if [ -n "$PRNUM" ]; then printf '\nPR：#%s\n' "$PRNUM"; fi
        if [ -n "$CLOSES" ]; then printf '需求：#%s\n' "${CLOSES//,/ #}"; fi
      } > "$NOTES"
      gh release create "$CUR" --verify-tag --title "$(git log -1 --format=%s "${FIRST:-HEAD}")" --notes-file "$NOTES" --latest >/dev/null \
        && echo "✓ Release $CUR" || echo "✗ 建 Release 失败，手动：gh release create $CUR --verify-tag"
      rm -f "$NOTES"
    fi
    # 同名 Milestone 的 issue 都关了就关掉它
    MSN=$(gh api "repos/$REPO/milestones?state=open&per_page=100" -q ".[] | select(.title==\"$CUR\") | \"\\(.number) \\(.open_issues)\"")
    if [ -n "$MSN" ]; then
      if [ "${MSN#* }" = 0 ]; then
        gh api -X PATCH "repos/$REPO/milestones/${MSN%% *}" -f state=closed >/dev/null && echo "✓ Milestone $CUR 已关闭"
      else
        echo "· Milestone $CUR 还有 ${MSN#* } 个开着的 issue，没关"
      fi
    fi
  fi
fi

# ---- 6. issue 收尾：部署成功才做。关闭、去掉流程标签、打 已上线、评论"已上线"----
if [ $DEPLOY = 1 ] && [ $PR = 1 ] && [ -n "$CLOSES" ]; then
  sleep 3   # PR 的 Closes 关 issue 是异步的，先等一下
  for n in ${CLOSES//,/ }; do
    [ "$(gh issue view "$n" --json state -q .state)" = OPEN ] && gh issue close "$n" >/dev/null
    # 用 REST 改标签（gh issue edit 在 gh 2.46 上可能碰到 Projects (classic) 的错）；没有的标签删不掉，忽略
    for l in 交给Claude Claude处理中 等你回复 待验收 授权部署 上线失败; do
      gh api -X DELETE "repos/$REPO/issues/$n/labels/$l" >/dev/null 2>&1 || true
    done
    gh api -X POST "repos/$REPO/issues/$n/labels" -f "labels[]=已上线" >/dev/null || echo "! #$n 没打上 已上线 标签"
    gh issue comment "$n" --body "$(printf '✅ **已上线 %s**：%s\n\n%s已合并进 main 并部署，线上检查通过，issue 已关闭。\n真机试玩有问题就开新 issue（要 Claude 做就在 Claude Code 里说 ISSUE 编号）。' \
      "$CUR" "$SITE" "${PRNUM:+PR #$PRNUM }")" >/dev/null || echo "! #$n 没发成已上线评论"
    echo "✓ #$n 已关闭，标为 已上线"
  done
fi

# 回到原来的分支继续开发
[ "$BR" != main ] && git checkout -q "$BR" && echo "· 回到分支 $BR"

# ---- 7. 上线后删掉这个 issue 的 worktree（分支本地和远端都保留，#136）----
# 只删 /issue 建的 direct-strike-issue-N；有没提交的改动、或者 raw/ 里有没传到云盘的文件就保留，提示手动处理
raw_safe() {
  [ -z "$(find assets-src -path '*/raw/*' -type f -print -quit 2>/dev/null)" ] && return 0
  local s; s=$(tools/drive.sh status 2>&1) || return 1
  ! echo "$s" | grep -qE '和清单不一样|清单里没有'
}
TOP=$(git rev-parse --show-toplevel)
MAIN_WT=$(git worktree list --porcelain | sed -n '1s/^worktree //p')
if [ $DEPLOY = 1 ] && [ "$TOP" != "$MAIN_WT" ] && [[ "$(basename "$TOP")" == direct-strike-issue-* ]]; then
  if [ -n "$(git status --porcelain)" ]; then
    echo "! $TOP 有没提交的改动，worktree 保留"
  elif ! raw_safe; then
    echo "! $TOP 的 raw/ 有没传到云盘的文件，worktree 保留（tools/drive.sh push 后 git worktree remove）"
  else
    cd "$MAIN_WT" && git worktree remove "$TOP" && echo "✓ 删掉 worktree $TOP（分支 $BR 保留，要再改就重新建）"
  fi
fi
exit 0
