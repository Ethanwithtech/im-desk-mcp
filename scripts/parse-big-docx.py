#!/usr/bin/env python3
"""
大文档预处理脚本 (Python 版)
用 python-docx 逐段落解析大 docx，内存友好，可处理 95MB+ 文档

用法:
    python3 scripts/parse-big-docx.py <docx文件路径> [输出JSON路径]

示例:
    python3 scripts/parse-big-docx.py "../TCCC-Desk-Extension-Market/即时通信 IM_默认版本_智能客服（Desk）_1-16.1.8.1.docx" ./big-doc-chunks.json
"""

import sys
import os
import json
import re
import time
import hashlib
from typing import List, Dict, Optional

# python-docx
from docx import Document
from docx.table import Table
from docx.opc.constants import RELATIONSHIP_TYPE as RT


def extract_paragraphs_and_tables(doc_path: str) -> str:
    """
    逐段落 + 逐表格提取文档内容，转为 markdown 格式文本。
    python-docx 按需读取，不会将整个文件一次性加载到内存。
    """
    print(f"📄 正在打开文档: {os.path.basename(doc_path)}")
    doc = Document(doc_path)

    parts: List[str] = []
    total_paragraphs = len(doc.paragraphs)
    print(f"   段落总数: {total_paragraphs}")
    print(f"   表格总数: {len(doc.tables)}")

    # 构建文档体的 block 级别迭代器（段落和表格按文档顺序交替出现）
    # python-docx 的 doc.element.body 按文档顺序包含所有块级元素
    from docx.oxml.ns import qn

    para_index = 0
    table_index = 0
    paragraphs = doc.paragraphs
    tables = doc.tables

    # 用 XML 元素顺序来确保段落和表格的正确交替
    body = doc.element.body
    progress_counter = 0
    progress_total = len(body)

    for child in body:
        progress_counter += 1
        if progress_counter % 500 == 0:
            print(f"   进度: {progress_counter}/{progress_total} 元素...")

        # 段落
        if child.tag == qn('w:p'):
            if para_index < len(paragraphs):
                para = paragraphs[para_index]
                text = para.text.strip()
                if text:
                    # 根据段落样式判断标题级别
                    style_name = para.style.name if para.style else ''
                    if style_name.startswith('Heading'):
                        try:
                            level = int(style_name.replace('Heading', '').strip())
                            level = min(level, 4)  # 最多 4 级
                        except ValueError:
                            level = 2
                        parts.append(f"\n{'#' * level} {text}\n")
                    elif style_name in ('Title', 'Subtitle'):
                        parts.append(f"\n# {text}\n")
                    else:
                        parts.append(text)
                para_index += 1

        # 表格
        elif child.tag == qn('w:tbl'):
            if table_index < len(tables):
                table = tables[table_index]
                md_table = table_to_markdown(table)
                if md_table:
                    parts.append(f"\n{md_table}\n")
                table_index += 1

    print(f"   ✅ 提取完成: {para_index} 段落, {table_index} 表格")
    return '\n'.join(parts)


def table_to_markdown(table: Table) -> str:
    """将 docx 表格转为 markdown 表格"""
    rows = []
    for row in table.rows:
        cells = []
        for cell in row.cells:
            # 取单元格的纯文本，替换换行为空格
            cell_text = cell.text.strip().replace('\n', ' ')
            cells.append(cell_text)
        rows.append(cells)

    if not rows:
        return ''

    # 构建 markdown 表格
    lines = []
    # 表头
    lines.append('| ' + ' | '.join(rows[0]) + ' |')
    lines.append('| ' + ' | '.join(['---'] * len(rows[0])) + ' |')
    # 表体
    for row in rows[1:]:
        # 补齐列数
        while len(row) < len(rows[0]):
            row.append('')
        lines.append('| ' + ' | '.join(row[:len(rows[0])]) + ' |')

    return '\n'.join(lines)


def clean_text(text: str) -> str:
    """清理文本"""
    text = text.replace('\r\n', '\n')
    text = text.replace('\t', '  ')
    text = re.sub(r' {3,}', '  ', text)
    text = re.sub(r'\n{4,}', '\n\n\n', text)
    return text.strip()


def split_into_chunks(text: str, chunk_size: int = 800, overlap: int = 150) -> List[str]:
    """
    智能分块：
    1. 先按 markdown 标题分割大块
    2. 大块再按段落分
    3. 单个超长段落强制切
    """
    chunks: List[str] = []

    # 按标题分割
    sections = re.split(r'(?=^#{1,3}\s)', text, flags=re.MULTILINE)

    for section in sections:
        section = section.strip()
        if not section:
            continue

        if len(section) <= chunk_size:
            chunks.append(section)
        else:
            # 按段落再分
            paragraphs = re.split(r'\n\n+', section)
            current_chunk = ''

            for para in paragraphs:
                candidate = (current_chunk + '\n\n' + para) if current_chunk else para

                if len(candidate) > chunk_size and current_chunk:
                    chunks.append(current_chunk.strip())
                    # 保留 overlap
                    overlap_text = current_chunk[-overlap:] if len(current_chunk) > overlap else current_chunk
                    current_chunk = overlap_text + '\n\n' + para
                elif len(para) > chunk_size:
                    if current_chunk:
                        chunks.append(current_chunk.strip())
                        current_chunk = ''
                    # 强制按字符数切
                    sub_chunks = split_by_size(para, chunk_size, overlap)
                    chunks.extend(sub_chunks)
                else:
                    current_chunk = candidate

            if current_chunk.strip():
                chunks.append(current_chunk.strip())

    # 过滤太短的块
    return [c for c in chunks if len(c) > 20]


def split_by_size(text: str, size: int, overlap: int) -> List[str]:
    """按固定大小切分"""
    chunks = []
    start = 0
    while start < len(text):
        end = min(start + size, len(text))
        chunks.append(text[start:end].strip())
        start = end - overlap
        if start >= len(text):
            break
    return chunks


def build_doc_chunks(chunks: List[str], source_file: str) -> List[Dict]:
    """构建文档块数据结构，与 TypeScript DocChunk 兼容"""
    file_name = os.path.splitext(os.path.basename(source_file))[0]
    doc_chunks = []

    for i, content in enumerate(chunks):
        # 提取第一行作为 section
        first_line = content.split('\n')[0]
        section = re.sub(r'^#+\s*', '', first_line) if first_line.startswith('#') else None

        doc_chunk = {
            'id': f'docx-{file_name}-{i}',
            'content': content,
            'metadata': {
                'source': os.path.basename(source_file),
                'sourceType': 'docx',
                'title': file_name,
                'chunkIndex': i,
                'totalChunks': len(chunks),
            }
        }
        if section:
            doc_chunk['metadata']['section'] = section

        doc_chunks.append(doc_chunk)

    return doc_chunks


def main():
    if len(sys.argv) < 2:
        print("""
📄 大文档预处理工具 (Python 版)

用法:
    python3 scripts/parse-big-docx.py <docx文件路径> [输出JSON路径]

示例:
    python3 scripts/parse-big-docx.py "../TCCC-Desk-Extension-Market/即时通信 IM_默认版本_智能客服（Desk）_1-16.1.8.1.docx"

输出:
    生成 chunks.json 文件，可 scp 传到服务器后用 import-json.ts 导入向量数据库
""")
        return

    input_file = sys.argv[1]
    if not os.path.exists(input_file):
        print(f"❌ 文件不存在: {input_file}")
        sys.exit(1)

    # 默认输出路径
    if len(sys.argv) > 2:
        output_file = sys.argv[2]
    else:
        base = os.path.splitext(os.path.basename(input_file))[0]
        output_file = os.path.join(os.path.dirname(input_file) or '.', f'{base}_chunks.json')

    file_size = os.path.getsize(input_file) / 1024 / 1024
    print(f"📄 输入文件: {input_file} ({file_size:.1f}MB)")
    print(f"📝 输出文件: {output_file}")
    print()

    start_time = time.time()

    # 1. 提取文本
    print("=" * 50)
    print("步骤 1/3: 提取文档内容")
    print("=" * 50)
    raw_text = extract_paragraphs_and_tables(input_file)
    print(f"   原始文本长度: {len(raw_text)} 字符")

    # 2. 清理文本
    print()
    print("=" * 50)
    print("步骤 2/3: 清理与分块")
    print("=" * 50)
    cleaned = clean_text(raw_text)
    print(f"   清理后长度: {len(cleaned)} 字符")

    chunks = split_into_chunks(cleaned, chunk_size=800, overlap=150)
    print(f"   分块数量: {len(chunks)}")

    # 3. 构建输出
    print()
    print("=" * 50)
    print("步骤 3/3: 生成 JSON")
    print("=" * 50)
    doc_chunks = build_doc_chunks(chunks, input_file)

    with open(output_file, 'w', encoding='utf-8') as f:
        json.dump(doc_chunks, f, ensure_ascii=False, indent=2)

    output_size = os.path.getsize(output_file) / 1024 / 1024
    elapsed = time.time() - start_time

    print(f"   ✅ 已保存: {output_file} ({output_size:.2f}MB)")
    print()
    print("=" * 50)
    print(f"📊 总计: {len(doc_chunks)} 个文档块, 耗时 {elapsed:.1f}s")
    print("=" * 50)
    print()
    print("📋 下一步:")
    print(f'  1. 传到服务器:')
    print(f'     scp "{output_file}" ubuntu@122.51.140.224:/tmp/big-doc-chunks.json')
    print(f'  2. 在服务器上导入:')
    print(f'     cd /opt/im-desk-mcp && npx tsx src/scripts/import-json.ts /tmp/big-doc-chunks.json')


if __name__ == '__main__':
    main()
