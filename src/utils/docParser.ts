/**
 * 文档解析器 - 解析 .docx 文件为 markdown 文本
 * 使用 mammoth 库进行转换
 */
import * as fs from 'fs';
import * as path from 'path';
// eslint-disable-next-line @typescript-eslint/no-require-imports
import mammoth from 'mammoth';
import { splitTextIntoChunks, cleanText } from '../utils/chunker.js';
import { DocChunk } from '../utils/vectordb.js';

// mammoth 类型补充
const mammothLib = mammoth as unknown as {
  convertToMarkdown: (options: { buffer: Buffer }) => Promise<{ value: string; messages: Array<{ message: string }> }>;
};

/**
 * 解析 docx 文件并切分为文档块
 */
export async function parseDocx(filePath: string): Promise<DocChunk[]> {
  const absolutePath = path.resolve(filePath);
  console.log(`📄 正在解析文档: ${path.basename(absolutePath)}`);

  if (!fs.existsSync(absolutePath)) {
    throw new Error(`文件不存在: ${absolutePath}`);
  }

  // 使用 mammoth 转换为 markdown
  const buffer = fs.readFileSync(absolutePath);
  const result = await mammothLib.convertToMarkdown({ buffer });

  if (result.messages.length > 0) {
    console.log(`  ⚠️ 转换提示: ${result.messages.map((m: { message: string }) => m.message).join(', ')}`);
  }

  const markdown = cleanText(result.value);
  const fileName = path.basename(absolutePath, path.extname(absolutePath));

  console.log(`  📝 文档长度: ${markdown.length} 字符`);

  // 切分为块
  const textChunks = splitTextIntoChunks(markdown, {
    chunkSize: 800,
    chunkOverlap: 150,
  });

  console.log(`  🔪 分为 ${textChunks.length} 个文本块`);

  // 构建 DocChunk
  const docChunks: DocChunk[] = textChunks.map((content, index) => {
    // 提取第一行作为 section 标题
    const firstLine = content.split('\n')[0];
    const sectionTitle = firstLine.startsWith('#')
      ? firstLine.replace(/^#+\s*/, '')
      : undefined;

    return {
      id: `docx-${fileName}-${index}`,
      content,
      metadata: {
        source: path.basename(absolutePath),
        sourceType: 'docx' as const,
        title: fileName,
        section: sectionTitle,
        chunkIndex: index,
        totalChunks: textChunks.length,
      },
    };
  });

  return docChunks;
}

/**
 * 批量解析目录中所有 docx 文件
 */
export async function parseDocxDir(dirPath: string): Promise<DocChunk[]> {
  const absoluteDir = path.resolve(dirPath);

  if (!fs.existsSync(absoluteDir)) {
    console.log(`目录不存在: ${absoluteDir}`);
    return [];
  }

  const files = fs.readdirSync(absoluteDir).filter(f => f.endsWith('.docx'));
  console.log(`📂 找到 ${files.length} 个 .docx 文件`);

  const allChunks: DocChunk[] = [];

  for (const file of files) {
    try {
      const chunks = await parseDocx(path.join(absoluteDir, file));
      allChunks.push(...chunks);
    } catch (error) {
      console.error(`  ❌ 解析失败: ${file}`, error);
    }
  }

  return allChunks;
}
