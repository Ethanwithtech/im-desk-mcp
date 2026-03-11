#!/usr/bin/env node
/**
 * IM Desk MCP Server
 * 
 * 腾讯云即时通信 IM 智能客服 (Desk) 文档知识库 MCP 服务
 * 
 * 功能:
 * 1. search_im_docs - 在知识库中语义搜索相关文档
 * 2. ask_im_question - 基于 RAG 回答 IM/Desk 产品问题
 * 3. crawl_im_page - 实时爬取腾讯云 IM 文档页面
 * 4. manage_knowledge_base - 知识库管理（导入文档/爬取网页/查看统计）
 * 
 * 架构:
 * - 向量数据库: ChromaDB (部署在 Lighthouse 云服务器)
 * - Embedding: OpenAI 兼容接口 (BAAI/bge-large-zh-v1.5)
 * - LLM: OpenAI 兼容接口 (DeepSeek-V3 / 自定义)
 * - 文档解析: mammoth (docx) + cheerio (html)
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

import { searchIMDocsSchema, searchIMDocs } from './tools/searchDocs.js';
import { askIMQuestionSchema, askIMQuestion } from './tools/askQuestion.js';
import { crawlIMPageSchema, crawlIMPage } from './tools/crawlPage.js';
import { manageKBSchema, manageKnowledgeBase } from './tools/manageKB.js';

// 创建 MCP Server 实例
const server = new McpServer({
  name: 'im-desk-mcp',
  version: '1.0.0',
  description: '腾讯云即时通信 IM 智能客服 Desk 文档知识库 - 提供文档搜索、智能问答、网页爬取和知识库管理能力',
});

// ============================================================
// 注册 Tools
// ============================================================

/**
 * Tool 1: search_im_docs
 * 在向量知识库中进行语义搜索
 */
server.tool(
  'search_im_docs',
  '在腾讯云 IM / 智能客服 Desk 知识库中搜索相关文档。支持语义搜索，返回最相关的文档片段。适用于查找特定功能、API、配置说明等。',
  searchIMDocsSchema.shape,
  async (params) => {
    const result = await searchIMDocs(params);
    return {
      content: [{ type: 'text' as const, text: result }],
    };
  }
);

/**
 * Tool 2: ask_im_question
 * RAG 问答 - 检索增强生成
 */
server.tool(
  'ask_im_question',
  '向 IM 智能客服知识库提问。基于 RAG（检索增强生成）技术，先搜索相关文档，再用 LLM 生成准确回答。适用于回答关于腾讯云 IM 产品功能、接入方式、API 使用、智能客服配置等问题。',
  askIMQuestionSchema.shape,
  async (params) => {
    const result = await askIMQuestion(params);
    return {
      content: [{ type: 'text' as const, text: result }],
    };
  }
);

/**
 * Tool 3: crawl_im_page
 * 实时爬取文档页面
 */
server.tool(
  'crawl_im_page',
  '实时爬取腾讯云 IM 文档页面内容。将网页转换为 Markdown 格式返回。适用于获取最新文档内容、查看特定页面详情。仅支持 cloud.tencent.com/document 下的页面。',
  crawlIMPageSchema.shape,
  async (params) => {
    const result = await crawlIMPage(params);
    return {
      content: [{ type: 'text' as const, text: result }],
    };
  }
);

/**
 * Tool 4: manage_knowledge_base
 * 知识库管理
 */
server.tool(
  'manage_knowledge_base',
  '管理 IM Desk 知识库。支持: stats(查看统计)、ingest_docx(导入 docx 文档)、ingest_web(爬取网页导入)、ingest_text(手动导入文本)、clear(清空知识库)。',
  manageKBSchema.shape,
  async (params) => {
    const result = await manageKnowledgeBase(params);
    return {
      content: [{ type: 'text' as const, text: result }],
    };
  }
);

// ============================================================
// 启动服务
// ============================================================

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('🚀 IM Desk MCP Server 已启动');
  console.error('📚 Tools: search_im_docs, ask_im_question, crawl_im_page, manage_knowledge_base');
}

main().catch((error) => {
  console.error('❌ MCP Server 启动失败:', error);
  process.exit(1);
});
