/**
 * MCP Tool: search_im_docs
 * 在 IM Desk 知识库中搜索相关文档
 */
import { z } from 'zod';
import { searchDocs, getCollectionStats } from '../utils/vectordb.js';

export const searchIMDocsSchema = z.object({
  query: z.string().describe('搜索查询词，可以是问题或关键词'),
  top_k: z.number().optional().default(5).describe('返回最相关的文档数量，默认 5'),
  source_type: z
    .enum(['all', 'docx', 'web', 'manual'])
    .optional()
    .default('all')
    .describe('文档来源类型过滤: all=全部, docx=本地文档, web=网页爬取, manual=手动添加'),
});

export type SearchIMDocsInput = z.infer<typeof searchIMDocsSchema>;

export async function searchIMDocs(input: SearchIMDocsInput): Promise<string> {
  const { query, top_k, source_type } = input;

  try {
    const filter = source_type !== 'all' ? { sourceType: source_type } : undefined;
    const results = await searchDocs(query, top_k, filter);

    if (results.chunks.length === 0) {
      const stats = await getCollectionStats();
      return JSON.stringify({
        status: 'no_results',
        message: `未找到与 "${query}" 相关的文档。知识库当前共有 ${stats.totalDocs} 个文档块。`,
        suggestion: '请尝试使用不同的关键词，或先运行数据导入。',
      });
    }

    const formattedResults = results.chunks.map((chunk, index) => ({
      rank: index + 1,
      content: chunk.content,
      source: chunk.metadata.source,
      title: chunk.metadata.title,
      section: chunk.metadata.section,
      url: chunk.metadata.url || null,
      relevance_score: (1 - (chunk.distance || 0)).toFixed(4),
    }));

    return JSON.stringify({
      status: 'success',
      query,
      total_results: formattedResults.length,
      results: formattedResults,
    }, null, 2);
  } catch (error) {
    return JSON.stringify({
      status: 'error',
      message: `搜索出错: ${error instanceof Error ? error.message : String(error)}`,
    });
  }
}
