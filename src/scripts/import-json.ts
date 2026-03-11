/**
 * JSON 导入脚本 - 将本地预处理好的 JSON 文档块导入向量数据库
 * 配合 local-parse.ts 使用
 * 
 * 用法:
 *   npx tsx src/scripts/import-json.ts <json文件路径>
 */
import * as fs from 'fs';
import { upsertDocChunks, getCollectionStats } from '../utils/vectordb.js';
import type { DocChunk } from '../utils/vectordb.js';

async function main() {
  const args = process.argv.slice(2);

  if (args.length === 0) {
    console.log('用法: npx tsx src/scripts/import-json.ts <json文件路径>');
    return;
  }

  const jsonFile = args[0];

  if (!fs.existsSync(jsonFile)) {
    console.error(`❌ 文件不存在: ${jsonFile}`);
    process.exit(1);
  }

  console.log(`📂 读取 JSON: ${jsonFile}`);
  const content = fs.readFileSync(jsonFile, 'utf-8');
  const chunks: DocChunk[] = JSON.parse(content);

  console.log(`📦 共 ${chunks.length} 个文档块，开始导入...`);

  // 分小批导入，降低内存压力
  const batchSize = 20;
  for (let i = 0; i < chunks.length; i += batchSize) {
    const batch = chunks.slice(i, i + batchSize);
    await upsertDocChunks(batch);
    console.log(`  ✅ 已导入 ${Math.min(i + batchSize, chunks.length)}/${chunks.length}`);
  }

  const stats = await getCollectionStats();
  console.log(`\n✅ 导入完成！知识库共 ${stats.totalDocs} 个文档块`);
}

main().catch((error) => {
  console.error('❌ 导入失败:', error);
  process.exit(1);
});
