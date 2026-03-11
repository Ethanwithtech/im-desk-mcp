/**
 * 向量数据库操作 - ChromaDB 封装
 * 
 * Embedding 模式:
 * - openai: 使用外部 OpenAI 兼容 API (推荐 SiliconFlow BAAI/bge-m3，免费)
 * - chromadb: 使用 ChromaDB 内置 Embedding (需能访问 HuggingFace)
 */
import { ChromaClient, Collection, IEmbeddingFunction } from 'chromadb';
import { loadConfig } from './config.js';
import type { Config } from './config.js';

let chromaClient: ChromaClient | null = null;
let collection: Collection | null = null;

/**
 * 自定义 Embedding 函数 - 支持任意 OpenAI 兼容 API (含自定义 base_url)
 * chromadb 内置的 OpenAIEmbeddingFunction 不支持 base_url，所以自己实现
 */
class CustomOpenAIEmbeddingFunction implements IEmbeddingFunction {
  private baseUrl: string;
  private apiKey: string;
  private model: string;

  constructor(baseUrl: string, apiKey: string, model: string) {
    this.baseUrl = baseUrl.replace(/\/$/, ''); // 去掉末尾斜杠
    this.apiKey = apiKey;
    this.model = model;
  }

  async generate(texts: string[]): Promise<number[][]> {
    const url = `${this.baseUrl}/embeddings`;
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        input: texts,
        model: this.model,
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Embedding API 错误 (${response.status}): ${errText}`);
    }

    const data = await response.json() as {
      data: Array<{ embedding: number[] }>;
    };

    return data.data.map(d => d.embedding);
  }
}

function createEmbeddingFunction(config: Config): IEmbeddingFunction | undefined {
  if (config.embeddingProvider === 'openai' && config.embeddingApiKey && config.embeddingBaseUrl) {
    console.error(`📐 Embedding: ${config.embeddingModel} via ${config.embeddingBaseUrl}`);
    return new CustomOpenAIEmbeddingFunction(
      config.embeddingBaseUrl,
      config.embeddingApiKey,
      config.embeddingModel,
    );
  }
  // ChromaDB 内置 Embedding (需要能访问 HuggingFace 下载模型)
  console.error('📐 Embedding: ChromaDB 内置 (all-MiniLM-L6-v2)');
  return undefined;
}

async function getCollection(): Promise<Collection> {
  if (collection) return collection;

  const config = loadConfig();
  chromaClient = new ChromaClient({ path: config.chromaUrl });

  const embeddingFunction = createEmbeddingFunction(config);

  // 获取或创建集合
  const options: Parameters<ChromaClient['getOrCreateCollection']>[0] = {
    name: config.chromaCollection,
    metadata: {
      description: 'Tencent Cloud IM Desk documentation vectors',
      'hnsw:space': 'cosine',
    },
  };

  if (embeddingFunction) {
    options.embeddingFunction = embeddingFunction;
  }

  collection = await chromaClient.getOrCreateCollection(options);

  return collection;
}

export interface DocChunk {
  id: string;
  content: string;
  metadata: {
    source: string;
    sourceType: 'docx' | 'web' | 'manual';
    title?: string;
    section?: string;
    chunkIndex?: number;
    totalChunks?: number;
    url?: string;
  };
}

/**
 * 将文档块存入向量数据库
 * ChromaDB 内置模式下会自动生成 Embedding
 */
export async function upsertDocChunks(chunks: DocChunk[]): Promise<void> {
  const col = await getCollection();
  const batchSize = 50;

  for (let i = 0; i < chunks.length; i += batchSize) {
    const batch = chunks.slice(i, i + batchSize);

    await col.upsert({
      ids: batch.map(c => c.id),
      documents: batch.map(c => c.content),
      metadatas: batch.map(c => c.metadata as Record<string, string | number | boolean>),
    });

    console.log(`  已入库 ${Math.min(i + batchSize, chunks.length)}/${chunks.length} 个文档块`);
  }
}

/**
 * 语义搜索 - 返回最相关的文档块
 */
export async function searchDocs(
  query: string,
  topK: number = 5,
  filter?: Record<string, string>
): Promise<{
  chunks: Array<{
    id: string;
    content: string;
    metadata: Record<string, unknown>;
    distance: number;
  }>;
}> {
  const col = await getCollection();

  const results = await col.query({
    queryTexts: [query],
    nResults: topK,
    where: filter,
  });

  const chunks = (results.ids[0] || []).map((id, index) => ({
    id,
    content: results.documents[0]?.[index] || '',
    metadata: (results.metadatas[0]?.[index] || {}) as Record<string, unknown>,
    distance: results.distances?.[0]?.[index] || 0,
  }));

  return { chunks };
}

/**
 * 获取集合统计信息
 */
export async function getCollectionStats(): Promise<{
  totalDocs: number;
  collectionName: string;
}> {
  const col = await getCollection();
  const count = await col.count();
  const config = loadConfig();
  return {
    totalDocs: count,
    collectionName: config.chromaCollection,
  };
}

/**
 * 删除集合中的所有数据
 */
export async function clearCollection(): Promise<void> {
  const config = loadConfig();
  if (!chromaClient) {
    chromaClient = new ChromaClient({ path: config.chromaUrl });
  }
  try {
    await chromaClient.deleteCollection({ name: config.chromaCollection });
    collection = null;
    console.log(`已清空集合: ${config.chromaCollection}`);
  } catch {
    console.log('集合不存在或已被清空');
  }
}
