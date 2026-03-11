/**
 * 数据导入脚本 - 将 docx 文档和网页数据导入向量知识库
 * 
 * 使用方式:
 *   npx tsx src/scripts/ingest.ts --docx <file_path>
 *   npx tsx src/scripts/ingest.ts --dir <directory_path>
 *   npx tsx src/scripts/ingest.ts --web
 *   npx tsx src/scripts/ingest.ts --all
 */
import * as path from 'path';
import { parseDocx, parseDocxDir } from '../utils/docParser.js';
import { crawlIMDocs } from '../utils/crawler.js';
import { upsertDocChunks, getCollectionStats } from '../utils/vectordb.js';

async function main() {
  const args = process.argv.slice(2);

  if (args.length === 0) {
    console.log(`
📚 IM Desk 知识库导入工具

用法:
  npx tsx src/scripts/ingest.ts --docx <file_path>    导入单个 docx 文件
  npx tsx src/scripts/ingest.ts --dir <directory>      导入目录下所有 docx 文件
  npx tsx src/scripts/ingest.ts --web                  爬取预定义的网页文档
  npx tsx src/scripts/ingest.ts --web-url <url>        爬取指定 URL
  npx tsx src/scripts/ingest.ts --all                  导入所有（docx + web）

环境变量:
  CHROMA_URL          ChromaDB 服务地址 (默认: http://localhost:8000)
  EMBEDDING_BASE_URL  Embedding API 地址
  EMBEDDING_API_KEY   Embedding API 密钥
  EMBEDDING_MODEL     Embedding 模型名称
`);
    return;
  }

  const command = args[0];

  switch (command) {
    case '--docx': {
      const filePath = args[1];
      if (!filePath) {
        console.error('❌ 请提供 docx 文件路径');
        process.exit(1);
      }
      console.log(`\n📄 导入 docx 文件: ${filePath}`);
      const chunks = await parseDocx(path.resolve(filePath));
      console.log(`\n⬆️  正在上传到向量数据库...`);
      await upsertDocChunks(chunks);
      break;
    }

    case '--dir': {
      const dirPath = args[1] || './data/docs';
      console.log(`\n📂 导入目录: ${dirPath}`);
      const chunks = await parseDocxDir(dirPath);
      if (chunks.length > 0) {
        console.log(`\n⬆️  正在上传 ${chunks.length} 个文档块到向量数据库...`);
        await upsertDocChunks(chunks);
      }
      break;
    }

    case '--web': {
      console.log(`\n🌐 爬取预定义的 IM 文档页面...`);
      const chunks = await crawlIMDocs();
      if (chunks.length > 0) {
        console.log(`\n⬆️  正在上传 ${chunks.length} 个文档块到向量数据库...`);
        await upsertDocChunks(chunks);
      }
      break;
    }

    case '--web-url': {
      const url = args[1];
      if (!url) {
        console.error('❌ 请提供 URL');
        process.exit(1);
      }
      console.log(`\n🌐 爬取指定 URL: ${url}`);
      const chunks = await crawlIMDocs([url]);
      if (chunks.length > 0) {
        console.log(`\n⬆️  正在上传 ${chunks.length} 个文档块到向量数据库...`);
        await upsertDocChunks(chunks);
      }
      break;
    }

    case '--all': {
      console.log(`\n🔄 导入全部数据...\n`);

      // 1. 导入本地 docx
      console.log('=== Phase 1: 本地文档 ===');
      const docChunks = await parseDocxDir('./data/docs');
      if (docChunks.length > 0) {
        await upsertDocChunks(docChunks);
      }

      // 2. 爬取网页
      console.log('\n=== Phase 2: 网页文档 ===');
      const webChunks = await crawlIMDocs();
      if (webChunks.length > 0) {
        await upsertDocChunks(webChunks);
      }
      break;
    }

    default:
      console.error(`❌ 未知命令: ${command}`);
      process.exit(1);
  }

  // 显示统计
  const stats = await getCollectionStats();
  console.log(`\n✅ 导入完成！知识库共 ${stats.totalDocs} 个文档块`);
}

main().catch((error) => {
  console.error('❌ 导入失败:', error);
  process.exit(1);
});
