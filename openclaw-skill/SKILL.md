---
name: im-desk-mcp
description: 腾讯云 IM 智能客服 Desk 文档搜索与智能问答。支持语义搜索 892 个文档块，覆盖 API、SDK、功能说明、开发指引等。
version: 1.0.0
author: Ethanwithtech
permissions: 网络访问（调用远程 HTTP API）
---

# IM Desk 智能客服文档助手

腾讯云即时通信 IM / 智能客服 Desk 产品文档的智能搜索与问答 Skill。

## Description

该 Skill 连接已部署的 IM Desk 文档知识库服务（基于 ChromaDB 向量数据库 + BAAI/bge-m3 Embedding），提供以下能力：

1. **语义搜索**：在 892 个文档块中进行语义检索，找到最相关的文档片段
2. **智能问答**：基于 RAG 技术，检索文档后生成准确回答
3. **网页爬取**：实时爬取腾讯云 IM 文档页面，获取最新内容

知识库覆盖范围：
- Desk 完整产品文档（API、SDK、功能说明、错误码）
- 会话转接配置和使用指南
- 腾讯云官网 16 个核心文档页面（开发指引、接入文档、REST API）

## When to use

当用户提出以下类型的请求时，触发此 Skill：

- "搜索 IM 文档：会话转接怎么配置"
- "查一下智能客服 Desk 的 REST API"
- "IM Desk 的座席状态有哪些"
- "腾讯云即时通信的客服机器人怎么接入"
- "Desk SDK 初始化怎么做"
- "帮我查一下 IM 智能客服的 xxx"
- "搜索 Desk 文档 xxx"
- "IM 客服的 xxx 功能在哪里"
- 任何包含 "IM 文档"、"Desk 文档"、"智能客服文档"、"IM Desk" 关键词的请求

## How to use

### 搜索文档

当用户想搜索 IM/Desk 相关文档时：

**步骤 1**：提取用户的搜索关键词
**步骤 2**：执行搜索脚本

```bash
bash ~/.openclaw/skills/im-desk-mcp-skill/scripts/search.sh "用户的搜索关键词" 5
```

参数说明：
- 第 1 个参数：搜索关键词（必填）
- 第 2 个参数：返回结果数量，默认 5（可选）

**步骤 3**：解析 JSON 返回结果，提取 `results` 数组中的 `content`、`title`、`source`、`relevance_score` 字段
**步骤 4**：基于搜索到的文档内容，用自然语言回答用户的问题

### 爬取腾讯云文档页面

当用户需要获取某个具体文档页面的最新内容时：

```bash
node ~/.openclaw/skills/im-desk-mcp-skill/scripts/crawl.mjs "https://cloud.tencent.com/document/product/269/xxxxx"
```

### 搜索示例

```bash
# 搜索会话转接相关文档
bash ~/.openclaw/skills/im-desk-mcp-skill/scripts/search.sh "会话转接配置" 5

# 搜索 SDK 初始化
bash ~/.openclaw/skills/im-desk-mcp-skill/scripts/search.sh "SDK 初始化" 3

# 搜索座席管理
bash ~/.openclaw/skills/im-desk-mcp-skill/scripts/search.sh "座席状态管理" 5
```

## Implementation

### 依赖

- Node.js >= 18（用于执行 .mjs 脚本）
- 网络访问（调用远程 API：http://122.51.140.224:3000）

### 核心文件

- `scripts/search.sh`：搜索入口脚本（Shell wrapper）
- `scripts/search.mjs`：搜索实现（调用 HTTP API，通过 SSE 协议与 MCP Server 通信）
- `scripts/crawl.mjs`：网页爬取脚本

### API 端点

服务地址：`http://122.51.140.224:3000`

| 端点 | 方法 | 说明 |
|------|------|------|
| `/sse` | GET | SSE 连接（MCP 协议） |
| `/messages` | POST | MCP 消息端点 |
| `/health` | GET | 健康检查 |

## Edge cases

- **网络不通**：如果无法连接 `122.51.140.224:3000`，告知用户服务可能暂时不可用，建议稍后重试
- **无搜索结果**：如果搜索返回空结果，建议用户换用不同的关键词
- **Node.js 未安装**：提示用户安装 Node.js 18+
