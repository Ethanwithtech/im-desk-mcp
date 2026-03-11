#!/usr/bin/env node
/**
 * IM Desk MCP - 文档语义搜索
 * 通过 HTTP API 调用远程 MCP 服务进行文档搜索
 * 
 * 用法: node search.mjs "搜索关键词" [结果数量]
 */

const API_BASE = 'http://122.51.140.224:3000';

async function searchDocs(query, topK = 5) {
  // Step 1: 建立 SSE 连接获取 sessionId
  const sseResponse = await fetch(`${API_BASE}/sse`, {
    headers: { 'Accept': 'text/event-stream' },
  });

  const reader = sseResponse.body.getReader();
  const decoder = new TextDecoder();
  let sessionId = null;
  let buffer = '';

  // 读取 SSE 事件直到获取 endpoint
  while (!sessionId) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    for (const line of lines) {
      if (line.startsWith('data: ')) {
        const data = line.slice(6).trim();
        // endpoint 事件格式: /messages?sessionId=xxx
        const match = data.match(/sessionId=([^&\s]+)/);
        if (match) {
          sessionId = match[1];
          break;
        }
      }
    }
  }

  if (!sessionId) {
    console.error('无法建立 SSE 连接');
    process.exit(1);
  }

  // Step 2: 发送 initialize 请求
  await fetch(`${API_BASE}/messages?sessionId=${sessionId}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2024-11-05',
        capabilities: {},
        clientInfo: { name: 'im-desk-skill', version: '1.0.0' },
      },
    }),
  });

  // 等待初始化完成
  await new Promise(r => setTimeout(r, 500));

  // Step 3: 发送 initialized 通知
  await fetch(`${API_BASE}/messages?sessionId=${sessionId}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      method: 'notifications/initialized',
    }),
  });

  await new Promise(r => setTimeout(r, 300));

  // Step 4: 调用 search_im_docs 工具
  const callResponse = await fetch(`${API_BASE}/messages?sessionId=${sessionId}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: {
        name: 'search_im_docs',
        arguments: { query, top_k: topK },
      },
    }),
  });

  // Step 5: 从 SSE 流中读取结果
  let result = '';
  const timeout = Date.now() + 15000; // 15 秒超时
  while (Date.now() < timeout) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    
    const eventLines = buffer.split('\n');
    buffer = '';
    
    for (const line of eventLines) {
      if (line.startsWith('data: ')) {
        const data = line.slice(6).trim();
        try {
          const parsed = JSON.parse(data);
          if (parsed.id === 2 && parsed.result) {
            // 找到工具调用的结果
            const text = parsed.result.content?.[0]?.text;
            if (text) {
              result = text;
            }
          }
        } catch {
          // 不是 JSON，忽略
        }
      } else {
        buffer += line + '\n';
      }
    }
    
    if (result) break;
  }

  reader.cancel();

  if (result) {
    console.log(result);
  } else {
    console.error('搜索超时，请稍后重试');
    process.exit(1);
  }
}

const query = process.argv[2];
const topK = parseInt(process.argv[3] || '5');

if (!query) {
  console.error('用法: node search.mjs "搜索关键词" [结果数量]');
  process.exit(1);
}

searchDocs(query, topK).catch(err => {
  console.error('搜索失败:', err.message);
  process.exit(1);
});
