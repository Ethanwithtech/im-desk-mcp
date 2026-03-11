/**
 * 文本分块工具 - 将长文本切分为适合向量检索的块
 */

export interface ChunkOptions {
  chunkSize?: number;      // 每块最大字符数
  chunkOverlap?: number;   // 块之间重叠的字符数
  separator?: string;      // 分隔符
}

const DEFAULT_OPTIONS: Required<ChunkOptions> = {
  chunkSize: 800,
  chunkOverlap: 150,
  separator: '\n',
};

/**
 * 按段落/标题智能分块
 * 优先按 markdown 标题 (##, ###) 分割，然后按段落，最后按字符数
 */
export function splitTextIntoChunks(
  text: string,
  options?: ChunkOptions
): string[] {
  const opts = { ...DEFAULT_OPTIONS, ...options };
  const chunks: string[] = [];

  // 先按 markdown 标题分割大块
  const sections = text.split(/(?=^#{1,3}\s)/m);

  for (const section of sections) {
    const trimmed = section.trim();
    if (!trimmed) continue;

    if (trimmed.length <= opts.chunkSize) {
      chunks.push(trimmed);
    } else {
      // 大块按段落再分
      const paragraphs = trimmed.split(/\n\n+/);
      let currentChunk = '';

      for (const para of paragraphs) {
        const candidate = currentChunk ? currentChunk + '\n\n' + para : para;

        if (candidate.length > opts.chunkSize && currentChunk) {
          chunks.push(currentChunk.trim());
          // 保留 overlap
          const overlapText = currentChunk.slice(-opts.chunkOverlap);
          currentChunk = overlapText + '\n\n' + para;
        } else if (para.length > opts.chunkSize) {
          // 单个段落就超长了，强制按字符数切分
          if (currentChunk) {
            chunks.push(currentChunk.trim());
            currentChunk = '';
          }
          const subChunks = splitBySize(para, opts.chunkSize, opts.chunkOverlap);
          chunks.push(...subChunks);
        } else {
          currentChunk = candidate;
        }
      }

      if (currentChunk.trim()) {
        chunks.push(currentChunk.trim());
      }
    }
  }

  return chunks.filter(c => c.length > 20); // 过滤太短的块
}

/**
 * 按固定字符数切分
 */
function splitBySize(text: string, size: number, overlap: number): string[] {
  const chunks: string[] = [];
  let start = 0;

  while (start < text.length) {
    const end = Math.min(start + size, text.length);
    chunks.push(text.slice(start, end).trim());
    start = end - overlap;
    if (start >= text.length) break;
  }

  return chunks;
}

/**
 * 清理文本 - 去除多余空白、特殊字符
 */
export function cleanText(text: string): string {
  return text
    .replace(/\r\n/g, '\n')           // 统一换行
    .replace(/\t/g, '  ')             // Tab 转空格
    .replace(/ {3,}/g, '  ')          // 多余空格
    .replace(/\n{4,}/g, '\n\n\n')     // 多余空行
    .trim();
}
