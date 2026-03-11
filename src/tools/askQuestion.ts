/**
 * MCP Tool: ask_im_question
 * 基于 RAG 回答 IM 产品相关问题
 * 
 * 工作模式:
 * 1. 有 LLM API Key: 检索文档 → LLM 生成回答 (完整 RAG)
 * 2. 无 LLM API Key: 检索文档 → 直接返回相关文档片段 (让调用方自行组织回答)
 */
import { z } from 'zod';
import OpenAI from 'openai';
import { searchDocs } from '../utils/vectordb.js';
import { loadConfig } from '../utils/config.js';

export const askIMQuestionSchema = z.object({
  question: z.string().describe('关于腾讯云 IM / 智能客服 Desk 的问题'),
  context: z
    .string()
    .optional()
    .describe('额外的上下文信息，帮助更精准回答'),
  detail_level: z
    .enum(['brief', 'detailed', 'comprehensive'])
    .optional()
    .default('detailed')
    .describe('回答详细程度: brief=简要, detailed=详细, comprehensive=全面深入'),
});

export type AskIMQuestionInput = z.infer<typeof askIMQuestionSchema>;

export async function askIMQuestion(input: AskIMQuestionInput): Promise<string> {
  const { question, context, detail_level } = input;
  const config = loadConfig();

  try {
    // Step 1: 检索相关文档
    const topK = detail_level === 'brief' ? 3 : detail_level === 'comprehensive' ? 8 : 5;
    const results = await searchDocs(question, topK);

    if (results.chunks.length === 0) {
      return JSON.stringify({
        status: 'no_knowledge',
        message: '知识库中暂无相关信息，请确认知识库已导入数据。',
        question,
      });
    }

    // 收集来源
    const sources = results.chunks
      .map(c => ({
        title: c.metadata.title,
        source: c.metadata.url || c.metadata.source,
      }))
      .filter((v, i, a) => a.findIndex(t => t.source === v.source) === i);

    // 构建文档上下文
    const docsContext = results.chunks
      .map((chunk, i) => {
        const source = chunk.metadata.url || chunk.metadata.source || '未知来源';
        const title = chunk.metadata.title || '';
        return `【文档 ${i + 1}】(来源: ${source}${title ? `, 标题: ${title}` : ''})\n${chunk.content}`;
      })
      .join('\n\n---\n\n');

    // Step 2: 判断是否有 LLM API 可用
    if (!config.llmApiKey) {
      // 无 LLM Key: 纯检索模式，返回文档片段让调用方 (OpenClaw) 自行组织回答
      return JSON.stringify({
        status: 'success',
        mode: 'retrieval_only',
        question,
        message: '以下是从知识库中检索到的相关文档片段，请基于这些内容回答用户的问题。',
        context: docsContext,
        sources,
        chunks_used: results.chunks.length,
        hint: '当前 MCP 未配置 LLM API Key，返回的是原始文档片段。调用方可直接基于这些片段回答问题。',
      }, null, 2);
    }

    // Step 3: 有 LLM Key，完整 RAG 模式
    const detailInstructions = {
      brief: '请用 2-3 句话简要回答。',
      detailed: '请详细回答，包含关键步骤和要点。',
      comprehensive: '请全面深入地回答，包含具体的代码示例、配置步骤、注意事项和最佳实践。',
    };

    const systemPrompt = `你是腾讯云即时通信 IM 和智能客服 Desk 的专业技术顾问。
你的职责是基于提供的文档内容，准确回答用户关于 IM 产品的技术问题。

核心要求：
1. 只基于提供的文档内容回答，不要编造信息
2. 如果文档中没有相关信息，明确告知用户
3. 回答要准确、专业，使用中文
4. 涉及 API 或代码时，提供具体的示例
5. 在回答末尾标注引用的文档来源
6. ${detailInstructions[detail_level]}`;

    const userPrompt = `参考文档：
${docsContext}

${context ? `额外上下文：${context}\n\n` : ''}用户问题：${question}`;

    const llm = new OpenAI({
      baseURL: config.llmBaseUrl,
      apiKey: config.llmApiKey,
    });

    const completion = await llm.chat.completions.create({
      model: config.llmModel,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      temperature: 0.3,
      max_tokens: detail_level === 'brief' ? 500 : detail_level === 'comprehensive' ? 3000 : 1500,
    });

    const answer = completion.choices[0]?.message?.content || '生成回答失败';

    return JSON.stringify({
      status: 'success',
      mode: 'rag',
      question,
      answer,
      sources,
      detail_level,
      chunks_used: results.chunks.length,
    }, null, 2);
  } catch (error) {
    return JSON.stringify({
      status: 'error',
      message: `回答问题出错: ${error instanceof Error ? error.message : String(error)}`,
      question,
    });
  }
}
