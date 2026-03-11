#!/bin/bash
# ============================================================
# 快速初始化脚本 - 本地开发环境
# ============================================================

set -e

echo "🔧 IM Desk MCP - 本地开发环境初始化"
echo "============================================"

# 1. 安装依赖
echo "📦 安装 npm 依赖..."
npm install

# 2. 构建
echo "🔨 构建 TypeScript..."
npm run build

# 3. 检查 .env
if [ ! -f ".env" ]; then
    cp .env.example .env
    echo ""
    echo "⚠️  已创建 .env 文件，请填入以下必要配置:"
    echo "   - CHROMA_URL: ChromaDB 服务器地址"
    echo "   - EMBEDDING_API_KEY: Embedding API 密钥"
    echo "   - LLM_API_KEY: LLM API 密钥"
    echo ""
    echo "   编辑: nano .env 或 code .env"
else
    echo "✅ .env 已存在"
fi

# 4. 检查本地 ChromaDB (Docker)
echo ""
echo "检查 ChromaDB..."
if command -v docker &> /dev/null; then
    if docker ps | grep -q chroma; then
        echo "✅ ChromaDB 容器运行中"
    else
        echo "🐳 启动本地 ChromaDB..."
        docker run -d \
          --name chroma \
          -p 8000:8000 \
          -v chroma_data:/chroma/chroma \
          -e IS_PERSISTENT=TRUE \
          chromadb/chroma:latest
        echo "✅ ChromaDB 已启动"
    fi
else
    echo "⚠️  Docker 未安装，请手动启动 ChromaDB 或配置远程地址"
fi

echo ""
echo "============================================"
echo "✅ 初始化完成！"
echo ""
echo "使用方式:"
echo "  开发模式:       npm run dev"
echo "  导入 docx:      npm run ingest -- --docx path/to/file.docx"
echo "  爬取网页文档:   npm run ingest -- --web"
echo "  全量导入:       npm run ingest -- --all"
echo "============================================"
