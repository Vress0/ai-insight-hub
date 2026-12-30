#!/bin/zsh
set -eu
cd "${0:A:h}/.."
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null || ! command -v ffmpeg >/dev/null || [[ ! -d video-api/node_modules/ws || ! -d video-api/node_modules/playwright ]]; then
  echo "請先依 video-api/README.md 安裝依賴並下載文章快照。"
  exit 1
fi
if [[ -z "${OPENAI_API_KEY:-}" ]]; then
  read -rs "OPENAI_API_KEY?請貼上 OpenAI API 金鑰並按 Return（輸入時不顯示，僅本次使用） "
  echo
  [[ -n "$OPENAI_API_KEY" ]] || exit 1
  export OPENAI_API_KEY
fi
echo "請保持視窗開啟。回到電腦版文章的「生成影片」→「OpenAI 配音與 API 串接」。按 Control+C 可停止服務。"
exec node video-api/server.js --refresh
