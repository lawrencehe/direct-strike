#!/usr/bin/env bash
# 清理 tools/out/（截图、测试结果、中间模型，都能重新生成；#136）。
#   tools/clean.sh          列出各子目录大小，不删
#   tools/clean.sh --yes    全部删掉
# 要留的东西不要放 tools/out：原始文件放资产的 raw/ 并 tools/drive.sh push，给人看的放云盘 share/。
set -euo pipefail
cd "$(dirname "$0")/.."
[ -d tools/out ] || { echo "tools/out 不存在"; exit 0; }
du -sh tools/out/* 2>/dev/null | sort -rh | head -20
echo "合计 $(du -sh tools/out | cut -f1)"
if [ "${1:-}" = "--yes" ]; then
  find tools/out -mindepth 1 -maxdepth 1 -exec rm -rf {} +
  echo "✓ 已清空 tools/out/"
else
  echo "（只列出；加 --yes 删除）"
fi
