/**
 * 配置管理 - 所有环境变量和配置项集中管理
 * 
 * 适配方案:
 * - ChromaDB: 本地 Docker 部署，使用内置 Embedding (无需任何 API key)
 * - LLM: 可选配置。不配置时 ask_im_question 返回原始检索结果
 *   推荐: 腾讯云混元 OpenAI 兼容 API (https://api.hunyuan.cloud.tencent.com/v1)
 *   注意: Coding Plan API 禁止用于自动化后端，不要用在这里
 */

export interface Config {
  // ChromaDB 配置
  chromaUrl: string;
  chromaCollection: string;

  // Embedding 配置
  embeddingProvider: 'chromadb' | 'openai';
  embeddingBaseUrl: string;
  embeddingApiKey: string;
  embeddingModel: string;

  // LLM 配置 (可选 - 用于 RAG 问答)
  llmBaseUrl: string;
  llmApiKey: string;
  llmModel: string;

  // 爬虫配置
  crawlBaseUrl: string;
  crawlMaxPages: number;
  crawlDelay: number;

  // 数据目录
  dataDir: string;
  docsDir: string;
  crawledDir: string;
}

export function loadConfig(): Config {
  return {
    // ChromaDB - Docker 本地部署
    chromaUrl: process.env.CHROMA_URL || 'http://localhost:8000',
    chromaCollection: process.env.CHROMA_COLLECTION || 'im-desk-docs',

    // Embedding - 默认用 ChromaDB 内置 (免费，无需 API)
    embeddingProvider: (process.env.EMBEDDING_PROVIDER || 'chromadb') as 'chromadb' | 'openai',
    embeddingBaseUrl: process.env.EMBEDDING_BASE_URL || '',
    embeddingApiKey: process.env.EMBEDDING_API_KEY || '',
    embeddingModel: process.env.EMBEDDING_MODEL || '',

    // LLM - 可选。推荐腾讯云混元 OpenAI 兼容接口
    // 如果不配置，ask_im_question 将返回检索到的原始文档片段
    llmBaseUrl: process.env.LLM_BASE_URL || '',
    llmApiKey: process.env.LLM_API_KEY || '',
    llmModel: process.env.LLM_MODEL || '',

    // 爬虫
    crawlBaseUrl: process.env.CRAWL_BASE_URL || 'https://cloud.tencent.com/document/product/269',
    crawlMaxPages: parseInt(process.env.CRAWL_MAX_PAGES || '100'),
    crawlDelay: parseInt(process.env.CRAWL_DELAY || '1000'),

    // 数据目录
    dataDir: process.env.DATA_DIR || './data',
    docsDir: process.env.DOCS_DIR || './data/docs',
    crawledDir: process.env.CRAWLED_DIR || './data/crawled',
  };
}
