# 从零搭建文档知识库 MCP 服务 + OpenClaw Skill 最佳实践

本文以腾讯云 IM 智能客服 Desk 文档为例，完整记录如何搭建一套**文档知识库 MCP 服务**，并封装为 **OpenClaw Skill**，让 AI 助手能够语义搜索和智能问答你的产品文档。

整套方案可以复用到任何产品文档、技术文档、企业内部知识库的场景。

---

## 目录

1. [方案总览](#1-方案总览)
2. [技术架构](#2-技术架构)
3. [准备工作](#3-准备工作)
4. [第一步：搭建 ChromaDB 向量数据库](#4-第一步搭建-chromadb-向量数据库)
5. [第二步：配置 Embedding 服务](#5-第二步配置-embedding-服务)
6. [第三步：开发 MCP Server](#6-第三步开发-mcp-server)
7. [第四步：导入文档到知识库](#7-第四步导入文档到知识库)
8. [第五步：启动服务并验证](#8-第五步启动服务并验证)
9. [第六步：部署到云服务器](#9-第六步部署到云服务器)
10. [第七步：客户端接入配置](#10-第七步客户端接入配置)
11. [第八步：封装 OpenClaw Skill](#11-第八步封装-openclaw-skill)
12. [第九步：服务守护与运维](#12-第九步服务守护与运维)
13. [踩坑记录与解决方案](#13-踩坑记录与解决方案)
14. [如何复用到你自己的项目](#14-如何复用到你自己的项目)

---

## 1. 方案总览

### 我们要做什么

把你的产品文档（docx 文件、网页文档等）转换成一个 AI 可以查询的知识库，然后通过 MCP 协议或 OpenClaw Skill 暴露给各种 AI 客户端使用。

### 最终效果

用户在任何支持 MCP 的 AI 客户端（CodeBuddy、Claude Desktop、Cursor 等）中，可以直接用自然语言搜索你的文档：

```
"搜索 IM 文档：会话转接怎么配置"
→ 返回最相关的文档片段，AI 基于文档内容回答问题
```

### 支持的接入方式

| 接入方式 | 适用客户端 | 是否需要 MCP 支持 |
|---------|-----------|-----------------|
| MCP SSE 远程连接 | CodeBuddy、Claude Desktop、Cursor | 是 |
| MCP stdio 本地连接 | 任何支持 MCP 的客户端 | 是 |
| OpenClaw Skill | OpenClaw | 否（通过 HTTP API 桥接） |
| Docker Compose 一键部署 | 自建服务 | 是 |

---

## 2. 技术架构

```
┌─────────────────────────────────────────────────────────────┐
│                        AI 客户端层                           │
│                                                             │
│  CodeBuddy  │  Claude Desktop  │  Cursor  │  OpenClaw       │
│  (MCP SSE)     (MCP SSE)        (MCP SSE)   (Skill/HTTP)   │
└──────┬──────────────┬──────────────┬─────────────┬──────────┘
       │              │              │             │
       └──────────────┴──────┬───────┘             │
                             │ MCP 协议             │ HTTP API
                             ▼                     ▼
┌─────────────────────────────────────────────────────────────┐
│                     MCP Server (Node.js)                     │
│                                                             │
│  ┌──────────────┐  ┌──────────────┐  ┌───────────────────┐ │
│  │ search_docs  │  │ ask_question │  │ crawl_page        │ │
│  │ 语义搜索     │  │ RAG 问答     │  │ 实时爬取          │ │
│  └──────┬───────┘  └──────┬───────┘  └───────────────────┘ │
│         │                 │                                  │
│         ▼                 ▼                                  │
│  ┌─────────────────────────────────┐                        │
│  │     Embedding 生成              │                        │
│  │  SiliconFlow + BAAI/bge-m3     │                        │
│  │  (免费，每秒可调用多次)         │                        │
│  └──────────────┬──────────────────┘                        │
│                 │                                            │
│                 ▼                                            │
│  ┌─────────────────────────────────┐                        │
│  │     ChromaDB 向量数据库         │                        │
│  │  Docker 部署，端口 8000         │                        │
│  │  存储文档向量 + 元数据          │                        │
│  └─────────────────────────────────┘                        │
└─────────────────────────────────────────────────────────────┘
```

### 核心组件

| 组件 | 作用 | 技术选型 | 费用 |
|------|------|---------|------|
| 向量数据库 | 存储文档的向量表示，支持语义检索 | ChromaDB (Docker) | 免费 |
| Embedding 服务 | 将文本转换为向量 | SiliconFlow + BAAI/bge-m3 | 免费 |
| MCP Server | 对外暴露搜索、问答等工具 | Node.js + TypeScript | 免费 |
| LLM (可选) | RAG 问答时生成回答 | 不配也行，客户端自带 LLM | 可选 |

### 为什么选这些技术

**ChromaDB**：开源向量数据库，Docker 一行命令启动，Python/JS SDK 齐全，适合中小规模知识库（百万级文档块以下）。

**SiliconFlow + BAAI/bge-m3**：SiliconFlow 提供免费的 Embedding API，bge-m3 是目前中文 Embedding 效果最好的开源模型之一，且调用完全免费。

**MCP 协议**：Model Context Protocol 是 Anthropic 推出的 AI 工具标准协议，被 Claude、CodeBuddy、Cursor 等主流客户端支持。一次开发，多端使用。

---

## 3. 准备工作

### 3.1 本地开发环境

```bash
# 必须
node -v    # >= 18.0.0
npm -v     # >= 9.0.0
docker -v  # 用于运行 ChromaDB

# 可选（处理大型 docx）
python3 -v  # >= 3.8
```

### 3.2 注册 SiliconFlow（免费 Embedding）

1. 访问 https://cloud.siliconflow.cn 注册账号
2. 进入控制台 → API 密钥 → 创建密钥
3. 保存好你的 API Key（格式：`sk-xxxxxxxx`）

SiliconFlow 的 BAAI/bge-m3 模型**永久免费**，注册即可使用。

### 3.3 云服务器（对外提供服务时需要）

如果你需要对外提供 MCP 服务（让其他人也能连接），需要一台有公网 IP 的服务器：

- 推荐配置：2 核 4G 内存（ChromaDB 需要一定内存）
- 系统：Ubuntu 22.04/24.04 
- 需要开放端口：3000（MCP 服务）、8000（ChromaDB，仅内部用）

---

## 4. 第一步：搭建 ChromaDB 向量数据库

ChromaDB 是整套方案的存储核心，所有文档的向量表示都存在这里。

### 启动 ChromaDB

```bash
docker run -d \
  --name chroma \
  --restart unless-stopped \
  -p 8000:8000 \
  -v chroma_data:/chroma/chroma \
  -e IS_PERSISTENT=TRUE \
  -e ANONYMIZED_TELEMETRY=FALSE \
  chromadb/chroma:latest
```

参数说明：
- `--restart unless-stopped`：Docker 重启后自动恢复
- `-v chroma_data:/chroma/chroma`：数据持久化到 Docker Volume
- `IS_PERSISTENT=TRUE`：启用持久化存储
- `ANONYMIZED_TELEMETRY=FALSE`：关闭匿名遥测

### 验证启动

```bash
curl http://localhost:8000/api/v1/heartbeat
# 返回 {"nanosecond heartbeat":xxxxxxxxxx} 说明成功
```

---

## 5. 第二步：配置 Embedding 服务

Embedding 是将文本转换为向量的关键步骤。我们使用 SiliconFlow 的免费 API。

### 创建 .env 配置文件

```bash
# ChromaDB
CHROMA_URL=http://localhost:8000
CHROMA_COLLECTION=im-desk-docs

# Embedding（必须配置）
EMBEDDING_PROVIDER=openai
EMBEDDING_BASE_URL=https://api.siliconflow.cn/v1
EMBEDDING_API_KEY=你的SiliconFlow密钥
EMBEDDING_MODEL=BAAI/bge-m3

# HTTP/SSE 服务端口
MCP_PORT=3000

# LLM（可选 - 不配置时由客户端 AI 自行基于文档回答）
# LLM_BASE_URL=https://api.siliconflow.cn/v1
# LLM_API_KEY=你的密钥
# LLM_MODEL=deepseek-ai/DeepSeek-V3
```

### 关于 Embedding 的重要说明

我们的代码实现了一个 `CustomOpenAIEmbeddingFunction`，直接调用 OpenAI 兼容的 Embedding API。之所以不用 ChromaDB 内置的 `OpenAIEmbeddingFunction`，是因为**它不支持自定义 base_url**，无法对接 SiliconFlow 等第三方服务。

关键代码（`src/utils/vectordb.ts`）：

```typescript
class CustomOpenAIEmbeddingFunction implements IEmbeddingFunction {
  private baseUrl: string;
  private apiKey: string;
  private model: string;

  async generate(texts: string[]): Promise<number[][]> {
    const response = await fetch(`${this.baseUrl}/embeddings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({ input: texts, model: this.model }),
    });
    const data = await response.json();
    return data.data.map(d => d.embedding);
  }
}
```

### 不配 Embedding API 也能跑吗？

可以，但不推荐。如果不配置 `EMBEDDING_API_KEY`，系统会降级使用 ChromaDB 内置的 `all-MiniLM-L6-v2` 模型，它是英文模型，中文检索效果很差。强烈建议配置 SiliconFlow。

---

## 6. 第三步：开发 MCP Server

### 6.1 项目初始化

```bash
mkdir im-desk-mcp && cd im-desk-mcp
npm init -y

# 核心依赖
npm install @modelcontextprotocol/sdk zod chromadb openai

# 文档处理依赖
npm install cheerio turndown mammoth

# 开发依赖
npm install -D typescript @types/node tsx @types/turndown
```

`package.json` 中设置 ES Module：

```json
{
  "type": "module",
  "scripts": {
    "build": "tsc",
    "start": "node dist/index.js",
    "start:http": "node dist/server-http.js",
    "dev": "tsx src/index.ts",
    "ingest": "tsx src/scripts/ingest.ts"
  }
}
```

### 6.2 MCP Server 核心代码

MCP Server 有两种传输模式，建议**两种都实现**：

**stdio 模式** (`src/index.ts`) — 本地客户端用：

```typescript
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

const server = new McpServer({
  name: 'im-desk-mcp',
  version: '1.0.0',
});

// 注册 Tool
server.tool(
  'search_im_docs',                           // 工具名称
  '在知识库中搜索相关文档。支持语义搜索。',      // 工具描述（AI 靠这个判断何时调用）
  searchIMDocsSchema.shape,                     // 参数 Schema（用 Zod 定义）
  async (params) => ({
    content: [{ type: 'text', text: await searchIMDocs(params) }],
  })
);

// 启动
const transport = new StdioServerTransport();
await server.connect(transport);
```

**HTTP/SSE 模式** (`src/server-http.ts`) — 远程客户端用：

```typescript
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { SSEServerTransport } from '@modelcontextprotocol/sdk/server/sse.js';
import { createServer } from 'http';

const transports = new Map<string, SSEServerTransport>();

const httpServer = createServer(async (req, res) => {
  // SSE 连接端点
  if (pathname === '/sse' && req.method === 'GET') {
    const server = createMcpServer();  // 每个连接独立的 MCP 实例
    const transport = new SSEServerTransport('/messages', res);
    transports.set(transport.sessionId, transport);
    await server.connect(transport);
  }
  
  // 消息接收端点
  if (pathname === '/messages' && req.method === 'POST') {
    const sessionId = url.searchParams.get('sessionId');
    const transport = transports.get(sessionId);
    await transport.handlePostMessage(req, res, body);
  }
  
  // 健康检查
  if (pathname === '/health') {
    res.end(JSON.stringify({ status: 'ok' }));
  }
});

httpServer.listen(3000, '0.0.0.0');
```

### 6.3 Tool 参数定义（Zod Schema）

```typescript
import { z } from 'zod';

export const searchIMDocsSchema = z.object({
  query: z.string().describe('搜索查询词，可以是问题或关键词'),
  top_k: z.number().optional().default(5).describe('返回结果数量，默认 5'),
  source_type: z
    .enum(['all', 'docx', 'web', 'manual'])
    .optional()
    .default('all')
    .describe('文档来源过滤'),
});
```

**Tips**: Tool 的 `description` 非常重要，AI 根据它来判断什么时候调用你的工具。描述要清晰、具体，包含关键词。

### 6.4 推荐的 Tool 设计

| Tool | 用途 | 参数 |
|------|------|------|
| `search_docs` | 语义搜索文档块 | query, top_k, source_type |
| `ask_question` | RAG 问答（检索+生成） | question, context, detail_level |
| `crawl_page` | 实时爬取网页获取最新内容 | url, extract_links |
| `manage_kb` | 知识库管理（统计/导入/清空） | action, file_path, text |

---

## 7. 第四步：导入文档到知识库

知识库的质量决定了搜索效果。这一步是最关键的。

### 7.1 文档分块策略

文本太长无法直接存入向量数据库，需要切分为合适大小的"块"（chunk）。我们的分块策略：

```
原始文档 → 按 Markdown 标题分割 → 按段落细分 → 按字符数兜底切分
```

关键参数：
- `chunkSize: 800` — 每块最大 800 字符（约 400 个中文字）
- `chunkOverlap: 150` — 块之间重叠 150 字符，避免信息断裂
- 过滤掉长度 < 20 的块（太短没有检索价值）

### 7.2 导入 docx 文档

```bash
# 导入单个文件
npm run ingest -- --docx ./data/docs/你的文档.docx

# 导入目录下所有 docx
npm run ingest -- --dir ./data/docs
```

对于特别大的 docx（50MB+），mammoth 直接解析可能内存不足，我们提供了 Python 脚本预处理：

```bash
# 大文档先用 Python 解析成 JSON
python3 scripts/parse-big-docx.py 大文档.docx ./chunks.json

# 再导入 JSON
npx tsx src/scripts/import-json.ts ./chunks.json
```

### 7.3 爬取网页文档

```bash
# 爬取预定义的核心页面（16 个 IM/Desk 文档页面）
npm run ingest -- --web

# 爬取指定 URL
npm run ingest -- --web-url https://cloud.tencent.com/document/product/269/105570
```

爬虫使用 cheerio 解析 HTML，turndown 转换为 Markdown，然后按相同策略分块。

### 7.4 导入效果验证

```bash
# 查看知识库统计
node -e "
import { getCollectionStats } from './dist/utils/vectordb.js';
const stats = await getCollectionStats();
console.log(stats);
"
# 输出: { totalDocs: 892, collectionName: 'im-desk-docs' }
```

---

## 8. 第五步：启动服务并验证

### 本地 stdio 模式测试

```bash
npm run build
npm run start
# 服务通过 stdin/stdout 通信，适合本地 MCP 客户端直接调用
```

### HTTP/SSE 模式测试

```bash
npm run start:http
# 输出:
# 🚀 IM Desk MCP Server (HTTP/SSE 模式) 已启动
# 📡 监听地址: http://0.0.0.0:3000
# 🔗 SSE 端点: http://0.0.0.0:3000/sse
```

验证：

```bash
# 健康检查
curl http://localhost:3000/health
# {"status":"ok","service":"im-desk-mcp","version":"1.0.0","transport":"sse"}

# 查看服务信息
curl http://localhost:3000/
# 返回工具列表和端点信息
```

---

## 9. 第六步：部署到云服务器

### 9.1 方案 A：手动部署

```bash
# 1. 上传代码到服务器
scp -r ./im-desk-mcp root@你的服务器IP:/opt/

# 2. SSH 到服务器
ssh root@你的服务器IP

# 3. 安装依赖
cd /opt/im-desk-mcp
npm install && npm run build

# 4. 配置环境变量
cp .env.example .env
nano .env  # 填入你的 SiliconFlow API Key

# 5. 启动 ChromaDB
docker run -d --name chroma --restart unless-stopped \
  -p 8000:8000 -v chroma_data:/chroma/chroma \
  -e IS_PERSISTENT=TRUE chromadb/chroma:latest

# 6. 导入知识库
npm run ingest -- --web

# 7. 启动 MCP 服务
node dist/server-http.js
```

### 9.2 方案 B：Docker Compose 一键部署

```yaml
# docker-compose.yml
services:
  chromadb:
    image: chromadb/chroma:latest
    ports:
      - "8000:8000"
    volumes:
      - chroma_data:/chroma/chroma
    environment:
      - IS_PERSISTENT=TRUE
    restart: unless-stopped

  mcp-server:
    build: .
    ports:
      - "3000:3000"
    depends_on:
      - chromadb
    env_file:
      - .env
    environment:
      - CHROMA_URL=http://chromadb:8000
      - MCP_PORT=3000
    restart: unless-stopped

volumes:
  chroma_data:
```

```bash
cp .env.example .env
# 编辑 .env 填入 API Key
docker compose up -d
```

### 9.3 防火墙配置

```bash
# 腾讯云轻量应用服务器：在控制台「防火墙」中添加规则
# 放行端口 3000（TCP），来源：0.0.0.0/0

# 或者用 iptables
sudo iptables -A INPUT -p tcp --dport 3000 -j ACCEPT
```

---

## 10. 第七步：客户端接入配置

### CodeBuddy（腾讯云代码助手）

在 CodeBuddy 的 MCP 配置文件中添加：

```json
{
  "im-desk-mcp": {
    "type": "sse",
    "url": "http://你的服务器IP:3000/sse",
    "description": "腾讯云 IM 智能客服 Desk 文档知识库"
  }
}
```

### Claude Desktop

编辑 `~/Library/Application Support/Claude/claude_desktop_config.json`：

```json
{
  "mcpServers": {
    "im-desk-mcp": {
      "transport": "sse",
      "url": "http://你的服务器IP:3000/sse"
    }
  }
}
```

### Cursor

在 Cursor Settings → MCP 中添加：

```json
{
  "mcpServers": {
    "im-desk-mcp": {
      "transport": "sse",
      "url": "http://你的服务器IP:3000/sse"
    }
  }
}
```

### 本地 stdio 模式（不需要服务器）

```json
{
  "mcpServers": {
    "im-desk-mcp": {
      "command": "node",
      "args": ["/你的本地路径/im-desk-mcp/dist/index.js"]
    }
  }
}
```

---

## 11. 第八步：封装 OpenClaw Skill

OpenClaw 当前版本（2026.3.8）不支持 MCP 协议，所以我们把 MCP 服务封装成 Skill，通过 HTTP API 桥接。

### 11.1 Skill 目录结构

```
~/.openclaw/skills/im-desk-mcp-skill/
├── SKILL.md              # 技能描述文件（必须）
└── scripts/
    ├── search.sh         # 搜索入口脚本
    ├── search.mjs        # 搜索实现（通过 MCP SSE 协议调用）
    └── crawl.mjs         # 爬取脚本
```

### 11.2 SKILL.md 编写要点

SKILL.md 是 AI 理解和调用 Skill 的唯一依据。关键部分：

```yaml
---
name: im-desk-mcp
description: 腾讯云 IM 智能客服 Desk 文档搜索与智能问答
version: 1.0.0
author: 你的名字
permissions: 网络访问
---
```

**"When to use" 部分最重要**，要列出尽可能多的触发示例：

```markdown
## When to use

当用户提出以下类型的请求时，触发此 Skill：

- "搜索 IM 文档：会话转接怎么配置"
- "查一下智能客服 Desk 的 REST API"
- "IM Desk 的座席状态有哪些"
- "Desk SDK 初始化怎么做"
- 任何包含 "IM 文档"、"Desk 文档"、"智能客服文档" 关键词的请求
```

### 11.3 搜索脚本核心逻辑

Skill 脚本通过 SSE 协议与 MCP Server 通信，流程如下：

```
1. GET /sse          → 建立 SSE 连接，获取 sessionId
2. POST /messages    → 发送 initialize 请求
3. POST /messages    → 发送 notifications/initialized
4. POST /messages    → 调用 tools/call (search_im_docs)
5. 从 SSE 流读取结果  → 解析 JSON 返回给用户
```

这个流程就是 MCP 协议的标准握手 + 工具调用流程。

### 11.4 安装 Skill

```bash
# 方法 1：从 GitHub 仓库安装
git clone https://github.com/Ethanwithtech/im-desk-mcp.git
cp -r im-desk-mcp/openclaw-skill ~/.openclaw/skills/im-desk-mcp-skill

# 方法 2：从 ClawHub 安装（发布后）
clawhub install im-desk-mcp
```

### 11.5 发布到 ClawHub

```bash
clawhub publish ~/.openclaw/skills/im-desk-mcp-skill/ \
  --slug im-desk-mcp \
  --name "IM Desk 智能客服文档助手" \
  --version 1.0.0 \
  --description "腾讯云 IM 智能客服 Desk 文档搜索与问答" \
  --public \
  --license MIT
```

---

## 12. 第九步：服务守护与运维

### systemd 配置（确保开机自启）

创建 `/etc/systemd/system/im-desk-mcp.service`：

```ini
[Unit]
Description=IM Desk MCP Server (HTTP/SSE)
After=network.target docker.service
Requires=docker.service

[Service]
Type=simple
WorkingDirectory=/opt/im-desk-mcp
ExecStart=/usr/bin/node /opt/im-desk-mcp/dist/server-http.js
Restart=always
RestartSec=5
EnvironmentFile=/opt/im-desk-mcp/.env

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable im-desk-mcp
sudo systemctl start im-desk-mcp
sudo systemctl status im-desk-mcp
```

### 常用运维命令

```bash
# 查看服务状态
sudo systemctl status im-desk-mcp

# 查看日志
sudo journalctl -u im-desk-mcp -f

# 重启服务
sudo systemctl restart im-desk-mcp

# 检查 ChromaDB
docker ps | grep chroma
curl http://localhost:8000/api/v1/heartbeat

# 健康检查
curl http://localhost:3000/health
```

---

## 13. 踩坑记录与解决方案

### 踩坑 1：ChromaDB 内置 Embedding 不支持自定义 base_url

**问题**：chromadb 的 `OpenAIEmbeddingFunction` 不支持 `base_url` 参数，无法对接 SiliconFlow 等第三方服务。

**解决**：自己实现 `CustomOpenAIEmbeddingFunction`，直接用 fetch 调用 OpenAI 兼容 API。

### 踩坑 2：.env 文件未被加载

**问题**：Node.js 默认不加载 .env 文件，需要手动处理。

**解决**：在代码中使用 `dotenv` 或者在 systemd service 中配置 `EnvironmentFile`。

### 踩坑 3：大型 docx 解析失败

**问题**：95MB 的 docx 文件用 mammoth 直接解析会内存不足。

**解决**：用 Python 的 python-docx 库预处理大文件，输出为 JSON chunks，然后再导入。

### 踩坑 4：OpenClaw 不支持 MCP 协议

**问题**：OpenClaw 2026.3.8 版本没有 `mcp` 子命令，也不识别 `mcpServers` 配置。

**解决**：封装为 OpenClaw Skill，通过 HTTP API 桥接 MCP 服务。Skill 内部实现完整的 MCP SSE 协议握手。

### 踩坑 5：服务器重启后 MCP 服务挂掉

**问题**：手动启动的 Node.js 进程在服务器重启后消失。

**解决**：配置 systemd 守护进程，`Restart=always` + `enable` 开机自启。

---

## 14. 如何复用到你自己的项目

这套方案可以直接复用到任何文档知识库场景，只需要修改以下部分：

### 14.1 修改清单

| 需要修改的 | 位置 | 说明 |
|-----------|------|------|
| Tool 名称和描述 | `src/index.ts`, `src/server-http.ts` | 改成你的产品名 |
| 搜索参数 Schema | `src/tools/searchDocs.ts` | 根据需要调整 |
| 预定义爬取 URL | `src/utils/crawler.ts` | 替换为你的文档页面 |
| 爬虫选择器 | `src/utils/crawler.ts`, `src/tools/crawlPage.ts` | 适配你的文档网站 HTML 结构 |
| .env.example | 根目录 | 修改默认配置 |
| README.md | 根目录 | 修改说明文档 |
| SKILL.md | `openclaw-skill/` | 修改触发关键词和描述 |

### 14.2 通用步骤

```bash
# 1. Fork 或 clone 本项目
git clone https://github.com/Ethanwithtech/im-desk-mcp.git my-docs-mcp

# 2. 修改项目名称和 Tool 描述
# 全局替换 "im-desk" 为你的项目名

# 3. 修改爬虫 URL 列表（src/utils/crawler.ts）
# 替换 IM_DESK_DOC_URLS 为你的文档页面

# 4. 修改爬虫选择器（如果不是腾讯云文档）
# 修改 contentSelectors 数组适配你的网站

# 5. 配置 .env 并导入你的文档
cp .env.example .env
npm install && npm run build
npm run ingest -- --web          # 爬取网页
npm run ingest -- --docx xxx.docx # 导入 docx

# 6. 测试
npm run start:http
curl http://localhost:3000/health

# 7. 部署到服务器（参考第六步）
# 8. 封装 Skill（参考第八步）
```

### 14.3 适用场景举例

- **企业内部知识库**：把内部 Wiki、Confluence 文档导入，员工用 AI 搜索
- **产品文档助手**：为开源项目提供文档搜索 MCP 服务
- **技术博客检索**：把技术博客文章导入，做语义搜索
- **客服知识库**：客服人员用 AI 快速查找产品功能说明
- **合规文档检索**：法务/合规团队快速检索政策文件

---

## 参考资源

- [MCP 协议官方文档](https://modelcontextprotocol.io/)
- [ChromaDB 官方文档](https://docs.trychroma.com/)
- [SiliconFlow 平台](https://cloud.siliconflow.cn)
- [OpenClaw Skill 开发指南](https://blog.csdn.net/haolove527/article/details/157650169)
- [本项目 GitHub 仓库](https://github.com/Ethanwithtech/im-desk-mcp)
