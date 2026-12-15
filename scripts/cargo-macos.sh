#!/usr/bin/env bash
# 兼容旧用法：Swift 兼容库的链接参数已经统一放进 .cargo/config.toml，
# 这里只负责编译前清理旧产物与运行时补 Swift 标准库搜索路径。
set -euo pipefail

# 先清掉上一轮编译留下的旧产物目录，避免 target 越攒越大。
script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if command -v node >/dev/null 2>&1; then
  node "$script_dir/clean-old-build.mjs" || true
fi

# 运行时用 macOS 自带的 Swift 标准库；不要指向 Command Line Tools 里的旧版本，
# 否则会和系统 Swift 重复加载。
export DYLD_FALLBACK_LIBRARY_PATH="/usr/lib/swift${DYLD_FALLBACK_LIBRARY_PATH:+:$DYLD_FALLBACK_LIBRARY_PATH}"

exec cargo "$@"
