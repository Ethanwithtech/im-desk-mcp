/**
 * 本地预处理脚本 - 在 Mac 上解析大 docx 文档，输出 JSON 文件
 * 然后将 JSON 传到服务器导入向量数据库
 * 
 * 用法:
 *   npx tsx src/scripts/local-parse.ts <docx文件路径> [输出JSON路径]
 */
import * as fs from 'fs';
import * as path from 'path';
import { parseDocx } from '../utils/docParser.js';

async function main() {
  const args = process.argv.slice(2);

  if (args.length === 0) {
    console.log(`
📄 本地文档预处理工具

用法:
  npx tsx src/scripts/local-parse.ts <docx文件路径> [输出JSON路径]

示例:
  npx tsx src/scripts/local-parse.ts "../TCCC-Desk-Extension-Market/即时通信 IM_默认版本_智能客服（Desk）_1-16.1.8.1.docx"

输出:
  生成 chunks.json 文件，可 scp 传到服务器后用 import-json.ts 导入向量数据库
`);
    return;
  }

  const inputFile = args[0];
  const outputFile = args[1] || path.join(
    path.dirname(inputFile),
    path.basename(inputFile, path.extname(inputFile)) + '_chunks.json'
  );

  console.log(`📄 解析文档: ${inputFile}`);
  console.log(`📝 输出文件: ${outputFile}`);
  console.log('');

  const startTime = Date.now();
  const chunks = await parseDocx(inputFile);
  const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);

  console.log(`\n⏱  解析耗时: ${elapsed}s`);
  console.log(`📦 共 ${chunks.length} 个文档块`);

  // 写入 JSON
  fs.writeFileSync(outputFile, JSON.stringify(chunks, null, 2), 'utf-8');
  const fileSize = (fs.statSync(outputFile).size / 1024 / 1024).toFixed(2);
  console.log(`💾 已保存到: ${outputFile} (${fileSize}MB)`);

  console.log(`
📋 下一步:
  1. 传到服务器: scp "${outputFile}" ubuntu@122.51.140.224:/tmp/chunks.json
  2. 在服务器上导入: cd /opt/im-desk-mcp && npx tsx src/scripts/import-json.ts /tmp/chunks.json
`);
}

main().catch((error) => {
  console.error('❌ 解析失败:', error);
  process.exit(1);
});
