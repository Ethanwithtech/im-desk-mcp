#!/usr/bin/env node
/**
 * IM Desk MCP - 腾讯云文档页面爬取
 * 通过 HTTP API 调用远程 MCP 服务爬取文档
 * 
 * 用法: node crawl.mjs "https://cloud.tencent.com/document/product/269/xxxxx"
 */

const API_BASE = 'http://122.51.140.224:3000';

async function crawlPage(url) {
  // Step 1: 建立 SSE 连接
  const sseResponse = await fetch(`${API_BASE}/sse`, {
    headers: { 'Accept': 'text/event-stream' },
  });

  const reader = sseResponse.body.getReader();
  const decoder = new TextDecoder();
  let sessionId = null;
  let buffer = '';

  while (!sessionId) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    for (const line of lines) {
      if (line.startsWith('data: ')) {
        const data = line.slice(6).trim();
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

  // Step 2: 初始化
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

  await new Promise(r => setTimeout(r, 500));

  await fetch(`${API_BASE}/messages?sessionId=${sessionId}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      method: 'notifications/initialized',
    }),
  });

  await new Promise(r => setTimeout(r, 300));

  // Step 3: 调用 crawl_im_page
  await fetch(`${API_BASE}/messages?sessionId=${sessionId}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: {
        name: 'crawl_im_page',
        arguments: { url, extract_links: true },
      },
    }),
  });

  // Step 4: 读取结果
  let result = '';
  const timeout = Date.now() + 30000;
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
            const text = parsed.result.content?.[0]?.text;
            if (text) result = text;
          }
        } catch { /* ignore */ }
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
    console.error('爬取超时，请稍后重试');
    process.exit(1);
  }
}

const url = process.argv[2];
if (!url) {
  console.error('用法: node crawl.mjs "https://cloud.tencent.com/document/product/269/xxxxx"');
  process.exit(1);
}

crawlPage(url).catch(err => {
  console.error('爬取失败:', err.message);
  process.exit(1);
});
