#!/usr/bin/env node
/**
 * IM Desk MCP Server - HTTP 模式 (SSE 传输)
 * 
 * 让远程 OpenClaw 客户端通过网络调用 MCP 服务
 * 
 * 启动方式:
 *   node dist/server-http.js
 *   或: MCP_PORT=3000 MCP_API_KEY=your-secret node dist/server-http.js
 * 
 * 远程客户端连接:
 *   SSE endpoint: http://<服务器IP>:3000/sse
 *   Message endpoint: http://<服务器IP>:3000/messages
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { SSEServerTransport } from '@modelcontextprotocol/sdk/server/sse.js';
import { createServer, IncomingMessage, ServerResponse } from 'http';
import { URL } from 'url';

import { searchIMDocsSchema, searchIMDocs } from './tools/searchDocs.js';
import { askIMQuestionSchema, askIMQuestion } from './tools/askQuestion.js';
import { crawlIMPageSchema, crawlIMPage } from './tools/crawlPage.js';
import { manageKBSchema, manageKnowledgeBase } from './tools/manageKB.js';

// ============================================================
// 配置
// ============================================================
const PORT = parseInt(process.env.MCP_PORT || '3000');
const API_KEY = process.env.MCP_API_KEY || ''; // 可选：设置后需要客户端带上 Bearer token

// ============================================================
// 创建 MCP Server（和 stdio 版本共享相同的 Tools）
// ============================================================
function createMcpServer(): McpServer {
  const server = new McpServer({
    name: 'im-desk-mcp',
    version: '1.0.0',
    description: '腾讯云即时通信 IM 智能客服 Desk 文档知识库 - 提供文档搜索、智能问答、网页爬取和知识库管理能力',
  });

  server.tool(
    'search_im_docs',
    '在腾讯云 IM / 智能客服 Desk 知识库中搜索相关文档。支持语义搜索，返回最相关的文档片段。',
    searchIMDocsSchema.shape,
    async (params) => ({
      content: [{ type: 'text' as const, text: await searchIMDocs(params) }],
    })
  );

  server.tool(
    'ask_im_question',
    '向 IM 智能客服知识库提问。基于 RAG 技术，先搜索相关文档，再生成准确回答。',
    askIMQuestionSchema.shape,
    async (params) => ({
      content: [{ type: 'text' as const, text: await askIMQuestion(params) }],
    })
  );

  server.tool(
    'crawl_im_page',
    '实时爬取腾讯云 IM 文档页面内容，转换为 Markdown 返回。',
    crawlIMPageSchema.shape,
    async (params) => ({
      content: [{ type: 'text' as const, text: await crawlIMPage(params) }],
    })
  );

  server.tool(
    'manage_knowledge_base',
    '管理 IM Desk 知识库。支持: stats、ingest_docx、ingest_web、ingest_text、clear。',
    manageKBSchema.shape,
    async (params) => ({
      content: [{ type: 'text' as const, text: await manageKnowledgeBase(params) }],
    })
  );

  return server;
}

// ============================================================
// HTTP 服务器 + SSE 传输
// ============================================================

// 存储活跃的 SSE 传输连接 (sessionId -> transport)
const transports = new Map<string, SSEServerTransport>();

/**
 * 简单的 API Key 鉴权
 */
function checkAuth(req: IncomingMessage): boolean {
  if (!API_KEY) return true; // 未配置则不鉴权
  const authHeader = req.headers.authorization || '';
  return authHeader === `Bearer ${API_KEY}`;
}

/**
 * 设置 CORS 头
 */
function setCorsHeaders(res: ServerResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
}

/**
 * 读取请求体
 */
function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf-8')));
    req.on('error', reject);
  });
}

const httpServer = createServer(async (req: IncomingMessage, res: ServerResponse) => {
  const url = new URL(req.url || '/', `http://localhost:${PORT}`);
  const pathname = url.pathname;

  // CORS 预检
  if (req.method === 'OPTIONS') {
    setCorsHeaders(res);
    res.writeHead(204);
    res.end();
    return;
  }

  setCorsHeaders(res);

  // ---- 健康检查 ----
  if (pathname === '/health' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      status: 'ok',
      service: 'im-desk-mcp',
      version: '1.0.0',
      transport: 'sse',
      activeSessions: transports.size,
    }));
    return;
  }

  // ---- SSE 连接端点 ----
  if (pathname === '/sse' && req.method === 'GET') {
    if (!checkAuth(req)) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unauthorized' }));
      return;
    }

    console.error(`📡 新的 SSE 连接来自: ${req.socket.remoteAddress}`);

    // 为每个连接创建独立的 MCP Server 和 SSE Transport
    const server = createMcpServer();
    const transport = new SSEServerTransport('/messages', res);

    // 用 sessionId 跟踪连接
    const sessionId = transport.sessionId;
    transports.set(sessionId, transport);

    console.error(`   SessionId: ${sessionId}`);

    // 连接关闭时清理
    res.on('close', () => {
      console.error(`📡 SSE 连接断开: ${sessionId}`);
      transports.delete(sessionId);
    });

    await server.connect(transport);
    return;
  }

  // ---- 消息接收端点 ----
  if (pathname === '/messages' && req.method === 'POST') {
    if (!checkAuth(req)) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unauthorized' }));
      return;
    }

    // 从 URL 参数获取 sessionId
    const sessionId = url.searchParams.get('sessionId');

    if (!sessionId || !transports.has(sessionId)) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Invalid or missing sessionId' }));
      return;
    }

    const transport = transports.get(sessionId)!;

    // 读取请求体并传给 transport
    const body = await readBody(req);

    // SSEServerTransport 的 handlePostMessage 需要 req 和 res
    // 我们需要把 body 注入到 req 中
    // 创建一个代理来让 transport 处理
    try {
      await transport.handlePostMessage(req, res, body);
    } catch (error) {
      console.error('❌ 处理消息失败:', error);
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Internal server error' }));
      }
    }
    return;
  }

  // ---- 根路径 - 服务信息 ----
  if (pathname === '/' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      name: 'im-desk-mcp',
      description: '腾讯云 IM 智能客服 Desk 文档知识库 MCP 服务',
      version: '1.0.0',
      transport: 'sse',
      endpoints: {
        sse: '/sse (GET) - 建立 SSE 连接',
        messages: '/messages?sessionId=xxx (POST) - 发送 MCP 消息',
        health: '/health (GET) - 健康检查',
      },
      tools: [
        'search_im_docs - 语义搜索文档',
        'ask_im_question - RAG 智能问答',
        'crawl_im_page - 爬取文档页面',
        'manage_knowledge_base - 知识库管理',
      ],
      auth: API_KEY ? '需要 Bearer token' : '无需鉴权（建议配置 MCP_API_KEY）',
    }));
    return;
  }

  // ---- 404 ----
  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Not found' }));
});

// ============================================================
// 启动
// ============================================================
httpServer.listen(PORT, '0.0.0.0', () => {
  console.error('');
  console.error('============================================');
  console.error('🚀 IM Desk MCP Server (HTTP/SSE 模式) 已启动');
  console.error(`📡 监听地址: http://0.0.0.0:${PORT}`);
  console.error(`🔗 SSE 端点: http://0.0.0.0:${PORT}/sse`);
  console.error(`📨 消息端点: http://0.0.0.0:${PORT}/messages`);
  console.error(`❤️  健康检查: http://0.0.0.0:${PORT}/health`);
  console.error(`🔐 鉴权: ${API_KEY ? '已启用' : '未启用 (建议设置 MCP_API_KEY)'}`);
  console.error('============================================');
  console.error('');
  console.error('📋 其他 OpenClaw 客户端连接方式:');
  console.error('');
  console.error('  在 OpenClaw 的 mcpServers 配置中添加:');
  console.error('  {');
  console.error('    "im-desk-mcp": {');
  console.error('      "transport": "sse",');
  console.error(`      "url": "http://<服务器公网IP>:${PORT}/sse"`);
  console.error('    }');
  console.error('  }');
  console.error('');
});
