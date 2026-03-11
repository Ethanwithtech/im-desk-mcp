#!/bin/bash
# IM Desk MCP - 文档搜索入口脚本
# 用法: bash search.sh "搜索关键词" [结果数量]

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
QUERY="${1:?请提供搜索关键词}"
TOP_K="${2:-5}"

node "$SCRIPT_DIR/search.mjs" "$QUERY" "$TOP_K"
