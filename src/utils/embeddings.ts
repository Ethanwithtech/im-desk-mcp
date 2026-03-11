/**
 * Embedding 工具 - 使用 OpenAI 兼容接口生成文本向量
 */
import OpenAI from 'openai';
import { loadConfig } from './config.js';

let client: OpenAI | null = null;

function getClient(): OpenAI {
  if (!client) {
    const config = loadConfig();
    client = new OpenAI({
      baseURL: config.embeddingBaseUrl,
      apiKey: config.embeddingApiKey,
    });
  }
  return client;
}

/**
 * 生成单条文本的 embedding 向量
 */
export async function embed(text: string): Promise<number[]> {
  const config = loadConfig();
  const response = await getClient().embeddings.create({
    model: config.embeddingModel,
    input: text,
  });
  return response.data[0].embedding;
}

/**
 * 批量生成 embedding 向量
 */
export async function embedBatch(texts: string[]): Promise<number[][]> {
  const config = loadConfig();
  // 分批处理，每批最多 20 条
  const batchSize = 20;
  const results: number[][] = [];

  for (let i = 0; i < texts.length; i += batchSize) {
    const batch = texts.slice(i, i + batchSize);
    const response = await getClient().embeddings.create({
      model: config.embeddingModel,
      input: batch,
    });
    results.push(...response.data.map(d => d.embedding));
  }

  return results;
}
