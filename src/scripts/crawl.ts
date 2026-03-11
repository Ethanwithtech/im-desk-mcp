/**
 * 独立爬虫脚本 - 仅爬取文档，保存为 markdown，不入库
 * 
 * 使用方式:
 *   npx tsx src/scripts/crawl.ts                    爬取预定义页面
 *   npx tsx src/scripts/crawl.ts --discover         先发现链接，再爬取
 *   npx tsx src/scripts/crawl.ts --url <url>        爬取指定 URL
 */
import * as fs from 'fs';
import * as path from 'path';
import { crawlIMDocs, discoverDocLinks } from '../utils/crawler.js';
import { loadConfig } from '../utils/config.js';

async function main() {
  const args = process.argv.slice(2);
  const config = loadConfig();
  const outputDir = config.crawledDir;

  fs.mkdirSync(outputDir, { recursive: true });

  if (args[0] === '--discover') {
    console.log('🔍 发现 IM 文档链接...');
    const links = await discoverDocLinks(config.crawlBaseUrl);
    console.log(`找到 ${links.length} 个文档链接:`);
    links.forEach(l => console.log(`  ${l}`));

    // 保存链接列表
    const linksFile = path.join(outputDir, '_discovered_links.json');
    fs.writeFileSync(linksFile, JSON.stringify(links, null, 2));
    console.log(`\n链接已保存到: ${linksFile}`);

    // 询问是否爬取
    console.log(`\n开始爬取这 ${links.length} 个页面...`);
    await crawlIMDocs(links, { saveDir: outputDir });
  } else if (args[0] === '--url') {
    const url = args[1];
    if (!url) {
      console.error('❌ 请提供 URL');
      process.exit(1);
    }
    await crawlIMDocs([url], { saveDir: outputDir });
  } else {
    // 默认：爬取预定义列表
    await crawlIMDocs(undefined, { saveDir: outputDir });
  }

  console.log(`\n📁 爬取结果保存在: ${outputDir}`);
}

main().catch((error) => {
  console.error('❌ 爬取失败:', error);
  process.exit(1);
});
