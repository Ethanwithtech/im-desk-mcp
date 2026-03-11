/**
 * 网页爬虫 - 爬取腾讯云 IM 文档
 * 专门针对 cloud.tencent.com/document/product/269 下的文档
 */
import * as fs from 'fs';
import * as path from 'path';
import * as cheerio from 'cheerio';
import TurndownService from 'turndown';
import { splitTextIntoChunks, cleanText } from '../utils/chunker.js';
import { DocChunk } from '../utils/vectordb.js';
import { loadConfig } from '../utils/config.js';

const turndown = new TurndownService({
  headingStyle: 'atx',
  codeBlockStyle: 'fenced',
});

// 腾讯云 IM 文档的已知重要页面列表
const IM_DESK_DOC_URLS: string[] = [
  // 智能客服核心文档
  'https://cloud.tencent.com/document/product/269/105570',  // 开发指引
  'https://cloud.tencent.com/document/product/269/96059',   // 快速入门
  'https://cloud.tencent.com/document/product/269/102783',  // Web 接入
  'https://cloud.tencent.com/document/product/269/97537',   // uni-app 接入
  'https://cloud.tencent.com/document/product/269/97538',   // 微信小程序
  'https://cloud.tencent.com/document/product/269/113293',  // Flutter 接入
  'https://cloud.tencent.com/document/product/269/110808',  // iOS 接入
  'https://cloud.tencent.com/document/product/269/110809',  // Android 接入

  // IM 核心功能文档
  'https://cloud.tencent.com/document/product/269/1519',    // 产品概述
  'https://cloud.tencent.com/document/product/269/36887',   // SDK 下载
  'https://cloud.tencent.com/document/product/269/32578',   // 应用管理

  // 服务端 API
  'https://cloud.tencent.com/document/product/269/32688',   // REST API 概述
  'https://cloud.tencent.com/document/product/269/1520',    // REST API 接口列表

  // 会话与消息
  'https://cloud.tencent.com/document/product/269/2282',    // 单聊消息
  'https://cloud.tencent.com/document/product/269/1615',    // 群组消息
  'https://cloud.tencent.com/document/product/269/3663',    // 消息格式描述
];

/**
 * 抓取单个页面并提取正文内容
 */
async function fetchPage(url: string): Promise<{ title: string; content: string } | null> {
  try {
    const response = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
        'Accept': 'text/html,application/xhtml+xml',
        'Accept-Language': 'zh-CN,zh;q=0.9',
      },
    });

    if (!response.ok) {
      console.log(`  ⚠️ HTTP ${response.status}: ${url}`);
      return null;
    }

    const html = await response.text();
    const $ = cheerio.load(html);

    // 提取标题
    const title = $('h1').first().text().trim()
      || $('title').text().trim().replace(/_腾讯云$/, '')
      || '未知标题';

    // 腾讯云文档的正文区域
    const contentSelectors = [
      '.J-articleContent',
      '.markdown-text-box',
      '.rno-markdown',
      '.document-content',
      'article',
      '.content-body',
      'main',
    ];

    let contentHtml = '';
    for (const selector of contentSelectors) {
      const el = $(selector);
      if (el.length > 0) {
        // 移除不需要的元素
        el.find('script, style, .J-navTree, .nav-tree, .feedback-wrap, .share-wrap').remove();
        contentHtml = el.html() || '';
        break;
      }
    }

    if (!contentHtml) {
      // 降级：取 body 中的文本
      $('script, style, nav, header, footer').remove();
      contentHtml = $('body').html() || '';
    }

    // 转换为 markdown
    const markdown = turndown.turndown(contentHtml);
    const cleaned = cleanText(markdown);

    if (cleaned.length < 50) {
      console.log(`  ⚠️ 内容过短，跳过: ${url}`);
      return null;
    }

    return { title, content: cleaned };
  } catch (error) {
    console.error(`  ❌ 爬取失败: ${url}`, error);
    return null;
  }
}

/**
 * 爬取所有预定义的 IM Desk 文档页面
 */
export async function crawlIMDocs(
  urls?: string[],
  options?: { saveDir?: string; delay?: number }
): Promise<DocChunk[]> {
  const config = loadConfig();
  const targetUrls = urls || IM_DESK_DOC_URLS;
  const delay = options?.delay || config.crawlDelay;
  const saveDir = options?.saveDir || config.crawledDir;

  // 确保保存目录存在
  if (saveDir) {
    fs.mkdirSync(saveDir, { recursive: true });
  }

  console.log(`🌐 开始爬取 ${targetUrls.length} 个文档页面...`);

  const allChunks: DocChunk[] = [];

  for (let i = 0; i < targetUrls.length; i++) {
    const url = targetUrls[i];
    console.log(`\n[${i + 1}/${targetUrls.length}] ${url}`);

    const page = await fetchPage(url);
    if (!page) continue;

    console.log(`  📑 标题: ${page.title} (${page.content.length} 字)`);

    // 保存原始 markdown 文件
    if (saveDir) {
      const docId = url.split('/').pop() || 'unknown';
      const savePath = path.join(saveDir, `${docId}.md`);
      fs.writeFileSync(savePath, `# ${page.title}\n\n> 来源: ${url}\n\n${page.content}`);
    }

    // 切分为块
    const textChunks = splitTextIntoChunks(page.content, {
      chunkSize: 800,
      chunkOverlap: 150,
    });

    const docId = url.split('/').pop() || 'unknown';

    const docChunks: DocChunk[] = textChunks.map((content, index) => {
      const firstLine = content.split('\n')[0];
      const sectionTitle = firstLine.startsWith('#')
        ? firstLine.replace(/^#+\s*/, '')
        : undefined;

      return {
        id: `web-${docId}-${index}`,
        content,
        metadata: {
          source: url,
          sourceType: 'web' as const,
          title: page.title,
          section: sectionTitle,
          url: url,
          chunkIndex: index,
          totalChunks: textChunks.length,
        },
      };
    });

    allChunks.push(...docChunks);
    console.log(`  🔪 分为 ${textChunks.length} 个文本块`);

    // 请求间隔，避免被限流
    if (i < targetUrls.length - 1) {
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }

  console.log(`\n✅ 爬取完成，共 ${allChunks.length} 个文档块`);
  return allChunks;
}

/**
 * 发现文档页面中的子链接（用于递归爬取）
 */
export async function discoverDocLinks(baseUrl: string): Promise<string[]> {
  try {
    const response = await fetch(baseUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
      },
    });
    const html = await response.text();
    const $ = cheerio.load(html);

    const links = new Set<string>();

    $('a[href*="/document/product/269/"]').each((_, el) => {
      const href = $(el).attr('href');
      if (href) {
        // 规范化 URL
        const fullUrl = href.startsWith('http')
          ? href
          : `https://cloud.tencent.com${href}`;

        // 只收集 IM 产品下的文档
        if (fullUrl.includes('/document/product/269/')) {
          const cleanUrl = fullUrl.split('?')[0].split('#')[0];
          links.add(cleanUrl);
        }
      }
    });

    return Array.from(links);
  } catch (error) {
    console.error(`发现链接失败: ${baseUrl}`, error);
    return [];
  }
}
