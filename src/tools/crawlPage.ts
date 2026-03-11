/**
 * MCP Tool: crawl_im_page
 * 实时爬取指定的腾讯云 IM 文档页面
 */
import { z } from 'zod';
import * as cheerio from 'cheerio';
import TurndownService from 'turndown';
import { cleanText } from '../utils/chunker.js';

const turndown = new TurndownService({
  headingStyle: 'atx',
  codeBlockStyle: 'fenced',
});

export const crawlIMPageSchema = z.object({
  url: z
    .string()
    .url()
    .describe('要爬取的腾讯云文档 URL，例如 https://cloud.tencent.com/document/product/269/xxxxx'),
  extract_links: z
    .boolean()
    .optional()
    .default(false)
    .describe('是否同时提取页面中的子文档链接'),
});

export type CrawlIMPageInput = z.infer<typeof crawlIMPageSchema>;

export async function crawlIMPage(input: CrawlIMPageInput): Promise<string> {
  const { url, extract_links } = input;

  try {
    // 验证 URL 是否为腾讯云文档
    if (!url.includes('cloud.tencent.com/document')) {
      return JSON.stringify({
        status: 'error',
        message: '仅支持爬取 cloud.tencent.com/document 下的文档页面',
      });
    }

    const response = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
        'Accept': 'text/html,application/xhtml+xml',
        'Accept-Language': 'zh-CN,zh;q=0.9',
      },
    });

    if (!response.ok) {
      return JSON.stringify({
        status: 'error',
        message: `HTTP 请求失败: ${response.status} ${response.statusText}`,
      });
    }

    const html = await response.text();
    const $ = cheerio.load(html);

    // 提取标题
    const title = $('h1').first().text().trim()
      || $('title').text().trim().replace(/_腾讯云$/, '')
      || '未知标题';

    // 提取正文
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
        el.find('script, style, .J-navTree, .nav-tree, .feedback-wrap, .share-wrap').remove();
        contentHtml = el.html() || '';
        break;
      }
    }

    if (!contentHtml) {
      $('script, style, nav, header, footer').remove();
      contentHtml = $('body').html() || '';
    }

    const markdown = cleanText(turndown.turndown(contentHtml));

    // 可选：提取子链接
    let subLinks: string[] = [];
    if (extract_links) {
      $('a[href*="/document/product/269/"]').each((_, el) => {
        const href = $(el).attr('href');
        if (href) {
          const fullUrl = href.startsWith('http')
            ? href
            : `https://cloud.tencent.com${href}`;
          const cleanUrl = fullUrl.split('?')[0].split('#')[0];
          if (!subLinks.includes(cleanUrl)) {
            subLinks.push(cleanUrl);
          }
        }
      });
    }

    return JSON.stringify({
      status: 'success',
      url,
      title,
      content: markdown,
      content_length: markdown.length,
      ...(extract_links && { sub_links: subLinks, sub_links_count: subLinks.length }),
    }, null, 2);
  } catch (error) {
    return JSON.stringify({
      status: 'error',
      message: `爬取失败: ${error instanceof Error ? error.message : String(error)}`,
    });
  }
}
