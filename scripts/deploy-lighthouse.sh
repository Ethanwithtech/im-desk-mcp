#!/bin/bash
# ============================================================
# Lighthouse 服务器一键部署脚本
# 在你的腾讯云轻量应用服务器上运行
# 系统: Ubuntu 24.04 + Node.js 22
# ============================================================

set -e

echo "🚀 IM Desk MCP - Lighthouse 一键部署"
echo "============================================"

# 项目目录
PROJECT_DIR="/opt/im-desk-mcp"

# ---- 1. 安装 Docker (如果没有) ----
echo ""
echo "📦 Step 1: 检查 Docker..."

if ! command -v docker &> /dev/null; then
    echo "  安装 Docker..."
    curl -fsSL https://get.docker.com | sh
    sudo systemctl enable docker
    sudo systemctl start docker
    sudo usermod -aG docker $USER
    echo "  ✅ Docker 已安装 (可能需要重新登录才能生效)"
else
    echo "  ✅ Docker 已存在: $(docker --version)"
fi

# ---- 2. 启动 ChromaDB ----
echo ""
echo "📦 Step 2: 启动 ChromaDB..."

if docker ps | grep -q chroma; then
    echo "  ✅ ChromaDB 已在运行"
else
    docker pull chromadb/chroma:latest 2>/dev/null || true
    docker stop chroma 2>/dev/null || true
    docker rm chroma 2>/dev/null || true

    docker run -d \
      --name chroma \
      --restart unless-stopped \
      -p 8000:8000 \
      -v chroma_data:/chroma/chroma \
      -e IS_PERSISTENT=TRUE \
      -e ANONYMIZED_TELEMETRY=FALSE \
      chromadb/chroma:latest

    echo "  ✅ ChromaDB 已启动在端口 8000"
fi

# 等待 ChromaDB 就绪
echo "  等待 ChromaDB 就绪..."
for i in {1..15}; do
    if curl -s http://localhost:8000/api/v1/heartbeat > /dev/null 2>&1; then
        echo "  ✅ ChromaDB 已就绪"
        break
    fi
    sleep 2
done

# ---- 3. 部署项目 ----
echo ""
echo "📦 Step 3: 部署项目..."

cd $PROJECT_DIR

# 安装依赖
npm install --omit=dev 2>/dev/null || npm install
npm run build
echo "  ✅ 项目已构建"

# ---- 4. 创建 .env ----
echo ""
echo "📦 Step 4: 配置环境变量..."

if [ ! -f ".env" ]; then
    cat > .env << 'ENVEOF'
# ChromaDB
CHROMA_URL=http://localhost:8000
CHROMA_COLLECTION=im-desk-docs

# Embedding (使用 ChromaDB 内置，无需 API key)
EMBEDDING_PROVIDER=chromadb

# LLM (不配置 - OpenClaw 本身就是 LLM，会自动基于检索结果组织回答)
# 如需启用完整 RAG，可配置腾讯云混元等免费 API:
# LLM_BASE_URL=https://api.hunyuan.cloud.tencent.com/v1
# LLM_API_KEY=你的混元API密钥
# LLM_MODEL=hunyuan-lite
ENVEOF
    echo "  ✅ .env 已创建"
else
    echo "  ✅ .env 已存在"
fi

# 创建数据目录
mkdir -p data/docs data/crawled

# ---- 5. 导入数据 ----
echo ""
echo "📦 Step 5: 导入知识库数据..."

# 检查是否有 docx 文件
if ls data/docs/*.docx 1>/dev/null 2>&1; then
    echo "  导入本地文档..."
    npx tsx src/scripts/ingest.ts --dir data/docs
fi

echo "  爬取网页文档..."
npx tsx src/scripts/ingest.ts --web

# ---- 完成 ----
echo ""
echo "============================================"
echo "✅ 部署完成！"
echo ""
echo "MCP Server 路径: $PROJECT_DIR/dist/index.js"
echo "ChromaDB 地址: http://localhost:8000"
echo ""
echo "在 OpenClaw 中添加 MCP:"
echo "  openclaw mcp add --transport stdio im-desk-mcp node $PROJECT_DIR/dist/index.js"
echo ""
echo "手动导入 docx 文档:"
echo "  cd $PROJECT_DIR && npx tsx src/scripts/ingest.ts --docx data/docs/你的文档.docx"
echo "============================================"
