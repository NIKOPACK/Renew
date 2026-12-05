#!/usr/bin/env python3
"""从电子书与教材资料（EPUB / PDF / DOCX / Markdown / TXT / HTML）提取目录、按章/页读取正文、检索关键词。

供 renew-course skill 使用，帮助 Agent 在制作课程前忠实通读原教材，不凭记忆编造。

用法：
  python3 .claude/skills/renew-course/scripts/extract_book.py toc <文件>
  python3 .claude/skills/renew-course/scripts/extract_book.py read <文件> --range 1..3 [--max-chars 24000]
  python3 .claude/skills/renew-course/scripts/extract_book.py search <文件> <关键词> [--limit 20]
"""
import argparse
import html
import json
import os
import posixpath
import re
import subprocess
import sys
import urllib.parse
import xml.etree.ElementTree as ET
import zipfile
from html.parser import HTMLParser


class HTMLToText(HTMLParser):
    """将 XHTML/HTML 转为保留标题层级、段落与列表结构的纯文本。"""

    BLOCK_TAGS = {'p', 'div', 'section', 'article', 'blockquote', 'pre', 'tr', 'dt', 'dd', 'figure', 'figcaption'}
    HEADINGS = {'h1': '#', 'h2': '##', 'h3': '###', 'h4': '####', 'h5': '#####', 'h6': '######'}
    SKIP_TAGS = {'script', 'style', 'nav', 'head'}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out = []
        self.skip_depth = 0
        self.in_pre = False
        self.in_li = False
        self.heading_prefix = None

    def handle_starttag(self, tag, attrs):
        tag = tag.lower()
        if tag in self.SKIP_TAGS:
            self.skip_depth += 1
            return
        if self.skip_depth:
            return
        if tag in self.HEADINGS:
            self.out.append(f'\n\n{self.HEADINGS[tag]} ')
            self.heading_prefix = tag
        elif tag == 'br':
            self.out.append('\n')
        elif tag == 'li':
            self.out.append('\n- ')
            self.in_li = True
        elif tag == 'pre':
            self.out.append('\n```\n')
            self.in_pre = True
        elif tag in ('td', 'th'):
            self.out.append(' | ')
        elif tag in self.BLOCK_TAGS:
            self.out.append('\n')

    def handle_endtag(self, tag):
        tag = tag.lower()
        if tag in self.SKIP_TAGS:
            self.skip_depth = max(0, self.skip_depth - 1)
            return
        if self.skip_depth:
            return
        if tag == self.heading_prefix:
            self.out.append('\n')
            self.heading_prefix = None
        elif tag == 'pre':
            self.out.append('\n```\n')
            self.in_pre = False
        elif tag == 'li':
            self.in_li = False
        elif tag in self.BLOCK_TAGS:
            self.out.append('\n')

    def handle_data(self, data):
        if self.skip_depth:
            return
        if self.in_pre:
            self.out.append(data)
        else:
            text = re.sub(r'[ \t\r\n]+', ' ', data)
            if text:
                self.out.append(text)

    def get_text(self):
        raw = ''.join(self.out)
        lines = [ln.rstrip() for ln in raw.split('\n')]
        text = '\n'.join(lines)
        text = re.sub(r'\n{3,}', '\n\n', text)
        return text.strip()


def html_to_text(raw_html):
    parser = HTMLToText()
    parser.feed(raw_html)
    return parser.get_text()


def _strip_ns(tag):
    return tag.split('}', 1)[-1] if '}' in tag else tag


def load_epub(path):
    """解析 EPUB（标准 ZIP + OPF + NCX/NAV），返回 {meta, units:[{index, title, href, text}], toc:[{level, title, unit}]}。"""
    with zipfile.ZipFile(path, 'r') as zf:
        names = set(zf.namelist())

        def read_zip(rel):
            rel = urllib.parse.unquote(rel.split('#', 1)[0]).lstrip('/')
            if rel in names:
                return zf.read(rel).decode('utf8', errors='replace')
            return ''

        opf_path = ''
        if 'META-INF/container.xml' in names:
            root = ET.fromstring(zf.read('META-INF/container.xml'))
            for el in root.iter():
                if _strip_ns(el.tag) == 'rootfile' and el.attrib.get('full-path'):
                    opf_path = el.attrib['full-path']
                    break
        if not opf_path:
            opf_path = next((n for n in names if n.endswith('.opf')), '')
        if not opf_path:
            raise ValueError('无效的 EPUB 文件：找不到 OPF 清单')

        opf_dir = posixpath.dirname(opf_path)
        opf_root = ET.fromstring(zf.read(opf_path))

        meta = {'format': 'epub', 'title': os.path.basename(path), 'author': ''}
        manifest = {}
        spine_ids = []
        nav_href = ''
        ncx_href = ''

        for el in opf_root.iter():
            tag = _strip_ns(el.tag)
            if tag == 'title' and el.text and meta['title'] == os.path.basename(path):
                meta['title'] = el.text.strip()
            elif tag == 'creator' and el.text and not meta['author']:
                meta['author'] = el.text.strip()
            elif tag == 'item':
                iid = el.attrib.get('id', '')
                href = el.attrib.get('href', '')
                full = posixpath.normpath(posixpath.join(opf_dir, href)) if opf_dir else href
                manifest[iid] = {'href': full, 'media': el.attrib.get('media-type', ''), 'props': el.attrib.get('properties', '')}
                if 'nav' in el.attrib.get('properties', '').split():
                    nav_href = full
                if el.attrib.get('media-type') == 'application/x-dtbncx+xml':
                    ncx_href = full
            elif tag == 'itemref':
                idref = el.attrib.get('idref')
                if idref:
                    spine_ids.append(idref)

        units = []
        href_to_idx = {}
        for iid in spine_ids:
            info = manifest.get(iid)
            if not info:
                continue
            raw = read_zip(info['href'])
            if not raw:
                continue
            txt = html_to_text(raw)
            first_h = ''
            for ln in txt.split('\n'):
                if ln.startswith('#'):
                    first_h = ln.lstrip('#').strip()
                    break
            idx = len(units) + 1
            href_key = urllib.parse.unquote(info['href']).lstrip('/')
            href_to_idx[href_key] = idx
            units.append({'index': idx, 'title': first_h or posixpath.basename(info['href']), 'href': href_key, 'text': txt})

        toc = []
        if nav_href and nav_href in names:
            nav_dir = posixpath.dirname(nav_href)
            try:
                nav_root = ET.fromstring(zf.read(nav_href))
                def walk_ol(ol, lvl):
                    for li in ol:
                        if _strip_ns(li.tag) != 'li':
                            continue
                        a = next((c for c in li if _strip_ns(c.tag) == 'a'), None)
                        if a is not None:
                            t = ''.join(a.itertext()).strip()
                            href = a.attrib.get('href', '').split('#', 1)[0]
                            full = posixpath.normpath(posixpath.join(nav_dir, href)) if nav_dir and href else href
                            u = href_to_idx.get(urllib.parse.unquote(full).lstrip('/'))
                            if t:
                                toc.append({'level': lvl, 'title': re.sub(r'\s+', ' ', t), 'unit': u})
                        for sub in li:
                            if _strip_ns(sub.tag) == 'ol':
                                walk_ol(sub, lvl + 1)
                for el in nav_root.iter():
                    if _strip_ns(el.tag) == 'nav':
                        etype = ' '.join(v for k, v in el.attrib.items() if k.endswith('type') or k == 'role')
                        if 'toc' in etype or not toc:
                            ol = next((c for c in el if _strip_ns(c.tag) == 'ol'), None)
                            if ol is not None:
                                walk_ol(ol, 1)
                                if toc:
                                    break
            except ET.ParseError:
                pass

        if not toc and ncx_href and ncx_href in names:
            ncx_dir = posixpath.dirname(ncx_href)
            try:
                ncx_root = ET.fromstring(zf.read(ncx_href))
                def walk_np(parent, lvl):
                    for np in parent:
                        if _strip_ns(np.tag) != 'navPoint':
                            continue
                        lbl = ''
                        src = ''
                        for c in np:
                            ct = _strip_ns(c.tag)
                            if ct == 'navLabel':
                                lbl = ''.join(c.itertext()).strip()
                            elif ct == 'content':
                                src = c.attrib.get('src', '').split('#', 1)[0]
                        full = posixpath.normpath(posixpath.join(ncx_dir, src)) if ncx_dir and src else src
                        u = href_to_idx.get(urllib.parse.unquote(full).lstrip('/'))
                        if lbl:
                            toc.append({'level': lvl, 'title': re.sub(r'\s+', ' ', lbl), 'unit': u})
                        walk_np(np, lvl + 1)
                for el in ncx_root.iter():
                    if _strip_ns(el.tag) == 'navMap':
                        walk_np(el, 1)
                        break
            except ET.ParseError:
                pass

        # 用 TOC 标题回填 unit 标题（通常比文件名更准确）
        for entry in toc:
            if entry['unit'] and 1 <= entry['unit'] <= len(units):
                u = units[entry['unit'] - 1]
                if u['title'] == posixpath.basename(u['href']):
                    u['title'] = entry['title']

        return {'meta': meta, 'units': units, 'toc': toc}


def load_docx(path):
    """解析 DOCX（标准 ZIP + word/document.xml），按一级/二级标题切分章节。"""
    with zipfile.ZipFile(path, 'r') as zf:
        xml_bytes = zf.read('word/document.xml')
    root = ET.fromstring(xml_bytes)
    W = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
    lines = []
    for p in root.iter(f'{W}p'):
        style = ''
        ppr = p.find(f'{W}pPr')
        if ppr is not None:
            ps = ppr.find(f'{W}pStyle')
            if ps is not None:
                style = ps.attrib.get(f'{W}val', '')
        text = ''.join(t.text or '' for t in p.iter(f'{W}t')).strip()
        if not text:
            continue
        m = re.match(r'^(?:Heading|标题)\s*(\d)', style, re.I)
        if m:
            lvl = min(6, max(1, int(m.group(1))))
            lines.append(f"\n{'#' * lvl} {text}\n")
        else:
            lines.append(text)
    return _split_markdown_text('\n'.join(lines), os.path.basename(path), 'docx')


def _split_markdown_text(text, title, fmt):
    """将 Markdown / TXT 按标题（或长度分块）切分为可按范围读取的单元。"""
    text = text.replace('\r', '')
    heading_re = re.compile(r'^(#{1,3})\s+(.+)$', re.M)
    matches = list(heading_re.finditer(text))
    units, toc = [], []
    if len(matches) >= 2:
        # 按最高层级的标题切分单元（优先 #，否则 ##）
        min_lvl = min(len(m.group(1)) for m in matches)
        splits = [m for m in matches if len(m.group(1)) <= min_lvl + 1]
        starts = [m.start() for m in splits]
        if starts[0] > 0 and text[:starts[0]].strip():
            units.append({'index': 1, 'title': '前言 / 开头', 'text': text[:starts[0]].strip()})
        for i, m in enumerate(splits):
            s = m.start()
            e = starts[i + 1] if i + 1 < len(splits) else len(text)
            idx = len(units) + 1
            t = m.group(2).strip()
            units.append({'index': idx, 'title': t, 'text': text[s:e].strip()})
            toc.append({'level': len(m.group(1)) - min_lvl + 1, 'title': t, 'unit': idx})
    else:
        # 无 Markdown 标题时，按每 ~3000 字分段
        paras = re.split(r'\n{2,}', text)
        buf = ''
        for p in paras:
            if buf and len(buf) + len(p) > 3000:
                idx = len(units) + 1
                first = buf.strip().split('\n', 1)[0][:40]
                units.append({'index': idx, 'title': f'第 {idx} 段 · {first}', 'text': buf.strip()})
                buf = ''
            buf += p + '\n\n'
        if buf.strip():
            idx = len(units) + 1
            first = buf.strip().split('\n', 1)[0][:40]
            units.append({'index': idx, 'title': f'第 {idx} 段 · {first}', 'text': buf.strip()})
    return {'meta': {'format': fmt, 'title': title, 'author': ''}, 'units': units, 'toc': toc}


def load_pdf(path):
    """解析 PDF：优先使用 pypdf / fitz / pdfplumber，若未安装则回退至仓库自带的 node + pdfjs-dist。"""
    # 1) PyMuPDF (fitz)
    try:
        import fitz  # type: ignore
        doc = fitz.open(path)
        units = [{'index': i + 1, 'title': f'第 {i + 1} 页', 'text': page.get_text('text').strip()} for i, page in enumerate(doc)]
        toc = [{'level': lvl, 'title': t.strip(), 'unit': pg} for lvl, t, pg in (doc.get_toc() or [])]
        meta_t = (doc.metadata or {}).get('title') or os.path.basename(path)
        meta_a = (doc.metadata or {}).get('author') or ''
        return {'meta': {'format': 'pdf', 'title': meta_t, 'author': meta_a}, 'units': units, 'toc': toc}
    except ImportError:
        pass
    # 2) pypdf
    try:
        from pypdf import PdfReader  # type: ignore
        reader = PdfReader(path)
        units = [{'index': i + 1, 'title': f'第 {i + 1} 页', 'text': (p.extract_text() or '').strip()} for i, p in enumerate(reader.pages)]
        toc = []
        def walk_outline(items, lvl=1):
            for it in items:
                if isinstance(it, list):
                    walk_outline(it, lvl + 1)
                else:
                    try:
                        pg = reader.get_destination_page_number(it) + 1
                    except Exception:
                        pg = None
                    t = getattr(it, 'title', '') or ''
                    if t:
                        toc.append({'level': lvl, 'title': t.strip(), 'unit': pg})
        try:
            if reader.outline:
                walk_outline(reader.outline)
        except Exception:
            pass
        md = reader.metadata or {}
        return {'meta': {'format': 'pdf', 'title': md.get('/Title') or os.path.basename(path), 'author': md.get('/Author') or ''}, 'units': units, 'toc': toc}
    except ImportError:
        pass
    # 3) Node + pdfjs-dist (Renew 仓库 devDependencies 已自带)
    repo_root = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..', '..'))
    pdfjs_legacy = os.path.join(repo_root, 'node_modules', 'pdfjs-dist', 'legacy', 'build', 'pdf.js')
    if os.path.exists(pdfjs_legacy):
        node_code = r"""
const fs = require('fs');
const pdfjs = require(process.argv[1]);
(async () => {
  const data = new Uint8Array(fs.readFileSync(process.argv[2]));
  const doc = await pdfjs.getDocument({ data, isEvalSupported: false, verbosity: 0 }).promise;
  const meta = await doc.getMetadata().catch(() => ({}));
  const units = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const p = await doc.getPage(i);
    const tc = await p.getTextContent();
    const text = tc.items.map(x => x.str + (x.hasEOL ? '\n' : '')).join('').replace(/[ \t]+\n/g, '\n').trim();
    units.push({ index: i, title: `第 ${i} 页`, text });
  }
  const outline = await doc.getOutline().catch(() => null);
  const toc = [];
  async function walk(items, lvl) {
    for (const it of items || []) {
      let pg = null;
      try {
        const dest = typeof it.dest === 'string' ? await doc.getDestination(it.dest) : it.dest;
        if (Array.isArray(dest) && dest[0]) pg = (await doc.getPageIndex(dest[0])) + 1;
      } catch {}
      if (it.title) toc.push({ level: lvl, title: it.title.trim(), unit: pg });
      if (it.items?.length) await walk(it.items, lvl + 1);
    }
  }
  await walk(outline, 1);
  console.log(JSON.stringify({
    meta: { format: 'pdf', title: meta?.info?.Title || '', author: meta?.info?.Author || '' },
    units, toc
  }));
})().catch(e => { console.error(e.message || e); process.exit(1); });
"""
        r = subprocess.run(['node', '-e', node_code, pdfjs_legacy, os.path.abspath(path)], capture_output=True, text=True)
        if r.returncode == 0 and r.stdout.strip():
            d = json.loads(r.stdout)
            if not d['meta'].get('title'):
                d['meta']['title'] = os.path.basename(path)
            return d
        raise RuntimeError(f'pdfjs-dist 解析失败: {r.stderr.strip()}')
    raise RuntimeError('解析 PDF 需要安装 pypdf / pymupdf，或在已执行 npm install 的 Renew 仓库内运行')


def load_book(path):
    ext = os.path.splitext(path)[1].lower()
    if ext == '.epub':
        return load_epub(path)
    if ext == '.pdf':
        return load_pdf(path)
    if ext == '.docx':
        return load_docx(path)
    if ext in ('.html', '.htm', '.xhtml'):
        with open(path, encoding='utf8', errors='replace') as fh:
            return _split_markdown_text(html_to_text(fh.read()), os.path.basename(path), 'html')
    with open(path, encoding='utf8', errors='replace') as fh:
        return _split_markdown_text(fh.read(), os.path.basename(path), ext.lstrip('.') or 'txt')


def parse_range(spec, total):
    if not spec:
        return 1, min(total, 5)
    m = re.match(r'^(\d+)(?:\.\.|-|,|:)?(\d+)?$', spec.strip())
    if not m:
        raise ValueError(f'无效范围 {spec!r}，格式应为如 1..5 或 3')
    a = max(1, int(m.group(1)))
    b = int(m.group(2)) if m.group(2) else a
    return a, min(total, max(a, b))


def cmd_toc(book):
    m = book['meta']
    units = book['units']
    total_chars = sum(len(u['text']) for u in units)
    unit_label = '页' if m['format'] == 'pdf' else '节/段'
    print(f"书名：{m['title']}")
    if m.get('author'):
        print(f"作者：{m['author']}")
    print(f"格式：{m['format'].upper()} · 共 {len(units)} {unit_label} · 约 {total_chars} 字")
    if m['format'] == 'pdf' and units and total_chars / len(units) < 40:
        print('提示：平均每页提取文字不足 40 字，该 PDF 可能是扫描版，需先 OCR 或按页截图阅读。')
    if book['toc']:
        print('\n【目录结构】')
        for item in book['toc']:
            indent = '  ' * max(0, item['level'] - 1)
            loc = f" [{item['unit']}]" if item['unit'] else ''
            print(f"{indent}- {item['title']}{loc}")
    print(f'\n【单元索引 (1..{len(units)})】')
    for u in units:
        chars = len(u['text'])
        if chars == 0 and m['format'] != 'pdf':
            continue
        print(f"  [{u['index']:>3}] {u['title']} ({chars} 字)")


def cmd_read(book, range_spec, max_chars):
    units = book['units']
    a, b = parse_range(range_spec, len(units))
    out, used = [], 0
    for u in units[a - 1:b]:
        header = f"=== [{u['index']}] {u['title']} ==="
        body = u['text']
        chunk = f"{header}\n{body}\n"
        if used + len(chunk) > max_chars:
            rem = max(0, max_chars - used)
            if rem > len(header) + 50:
                out.append(chunk[:rem] + '\n…（已达 --max-chars 上限，请缩小 --range 分批读取）')
            else:
                out.append(f'…（已达 --max-chars 上限，停在 [{u["index"]}] 之前，请分批读取）')
            break
        out.append(chunk)
        used += len(chunk)
    print('\n'.join(out))


def cmd_search(book, kw, limit):
    pat = re.compile(re.escape(kw), re.I)
    hits = 0
    for u in book['units']:
        for m in pat.finditer(u['text']):
            s = max(0, m.start() - 40)
            e = min(len(u['text']), m.end() + 80)
            snip = u['text'][s:e].replace('\n', ' ')
            print(f"[{u['index']:>3}] {u['title']}: …{snip}…")
            hits += 1
            if hits >= limit:
                return
    if not hits:
        print(f'未找到「{kw}」')


def main():
    ap = argparse.ArgumentParser(description='提取电子书 / 教材目录与章节文本（EPUB / PDF / DOCX / MD / TXT / HTML）')
    sub = ap.add_subparsers(dest='cmd', required=True)

    p_toc = sub.add_parser('toc', help='查看目录结构与单元索引')
    p_toc.add_argument('file', help='教材/电子书路径')

    p_read = sub.add_parser('read', help='按范围读取原文')
    p_read.add_argument('file', help='教材/电子书路径')
    p_read.add_argument('--range', default='1..5', help='单元/页码范围，如 1..3 或 12..25')
    p_read.add_argument('--max-chars', type=int, default=24000, help='最大输出字符数（默认 24000）')

    p_s = sub.add_parser('search', help='在原文中检索关键词')
    p_s.add_argument('file', help='教材/电子书路径')
    p_s.add_argument('keyword', help='检索词')
    p_s.add_argument('--limit', type=int, default=20, help='最多返回条数')

    args = ap.parse_args()
    book = load_book(args.file)
    if args.cmd == 'toc':
        cmd_toc(book)
    elif args.cmd == 'read':
        cmd_read(book, args.range, args.max_chars)
    elif args.cmd == 'search':
        cmd_search(book, args.keyword, args.limit)


if __name__ == '__main__':
    main()
