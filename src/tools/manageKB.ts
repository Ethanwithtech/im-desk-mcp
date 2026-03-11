/**
 * MCP Tool: manage_knowledge_base
 * 知识库管理 - 查看统计、触发导入等
 */
import { z } from 'zod';
import { getCollectionStats, clearCollection, upsertDocChunks } from '../utils/vectordb.js';
import { parseDocx } from '../utils/docParser.js';
import { crawlIMDocs } from '../utils/crawler.js';
import { splitTextIntoChunks } from '../utils/chunker.js';
import type { DocChunk } from '../utils/vectordb.js';

export const manageKBSchema = z.object({
  action: z
    .enum(['stats', 'ingest_docx', 'ingest_web', 'ingest_text', 'clear'])
    .describe('操作类型: stats=查看统计, ingest_docx=导入 docx 文件, ingest_web=爬取并导入网页文档, ingest_text=手动导入文本, clear=清空知识库'),
  file_path: z
    .string()
    .optional()
    .describe('docx 文件路径（ingest_docx 时必填）'),
  urls: z
    .array(z.string())
    .optional()
    .describe('要爬取的 URL 列表（ingest_web 时可选，不填则使用预定义列表）'),
  text: z
    .string()
    .optional()
    .describe('要导入的文本内容（ingest_text 时必填）'),
  title: z
    .string()
    .optional()
    .describe('文本标题（ingest_text 时可选）'),
});

export type ManageKBInput = z.infer<typeof manageKBSchema>;

export async function manageKnowledgeBase(input: ManageKBInput): Promise<string> {
  const { action } = input;

  try {
    switch (action) {
      case 'stats': {
        const stats = await getCollectionStats();
        return JSON.stringify({
          status: 'success',
          action: 'stats',
          collection_name: stats.collectionName,
          total_documents: stats.totalDocs,
          message: stats.totalDocs > 0
            ? `知识库包含 ${stats.totalDocs} 个文档块，可以正常查询。`
            : '知识库为空，请先导入文档数据。',
        });
      }

      case 'ingest_docx': {
        if (!input.file_path) {
          return JSON.stringify({
            status: 'error',
            message: '请提供 file_path 参数（docx 文件路径）',
          });
        }

        const chunks = await parseDocx(input.file_path);
        await upsertDocChunks(chunks);

        return JSON.stringify({
          status: 'success',
          action: 'ingest_docx',
          file: input.file_path,
          chunks_ingested: chunks.length,
          message: `成功导入 ${chunks.length} 个文档块`,
        });
      }

      case 'ingest_web': {
        const chunks = await crawlIMDocs(input.urls);
        await upsertDocChunks(chunks);

        return JSON.stringify({
          status: 'success',
          action: 'ingest_web',
          urls_crawled: input.urls?.length || 'all predefined',
          chunks_ingested: chunks.length,
          message: `成功爬取并导入 ${chunks.length} 个文档块`,
        });
      }

      case 'ingest_text': {
        if (!input.text) {
          return JSON.stringify({
            status: 'error',
            message: '请提供 text 参数（要导入的文本内容）',
          });
        }

        const textChunks = splitTextIntoChunks(input.text);
        const title = input.title || '手动导入';
        const docChunks: DocChunk[] = textChunks.map((content, index) => ({
          id: `manual-${Date.now()}-${index}`,
          content,
          metadata: {
            source: 'manual_input',
            sourceType: 'manual' as const,
            title,
            chunkIndex: index,
            totalChunks: textChunks.length,
          },
        }));

        await upsertDocChunks(docChunks);

        return JSON.stringify({
          status: 'success',
          action: 'ingest_text',
          title,
          chunks_ingested: docChunks.length,
          message: `成功导入 ${docChunks.length} 个文档块`,
        });
      }

      case 'clear': {
        await clearCollection();
        return JSON.stringify({
          status: 'success',
          action: 'clear',
          message: '知识库已清空',
        });
      }

      default:
        return JSON.stringify({
          status: 'error',
          message: `未知操作: ${action}`,
        });
    }
  } catch (error) {
    return JSON.stringify({
      status: 'error',
      action,
      message: `操作失败: ${error instanceof Error ? error.message : String(error)}`,
    });
  }
}
