#!/usr/bin/env python3
"""从电子书与教材资料（EPUB / PDF / DOCX / Markdown / TXT / HTML）提取目录、无截断全文、六维信息清单、图片与课程覆盖率审计。

供 renew-course skill 使用，帮助 Agent 在制作课程前忠实通读原教材，不凭记忆编造、不遗漏重点内容。

用法：
  python3 .claude/skills/renew-course/scripts/extract_book.py toc <文件>
  python3 .claude/skills/renew-course/scripts/extract_book.py read <文件> --range 1..3 [--offset 0] [--max-chars 40000] [--full] [--out 路径]
  python3 .claude/skills/renew-course/scripts/extract_book.py inventory <文件> [--range 1..5]
  python3 .claude/skills/renew-course/scripts/extract_book.py search <文件> <关键词> [--limit 20]
  python3 .claude/skills/renew-course/scripts/extract_book.py images <文件> --out <目录> [--range 1..5]
  python3 .claude/skills/renew-course/scripts/extract_book.py render-pages <PDF文件> --out <目录> --range 1..5 [--dpi 180]
  python3 .claude/skills/renew-course/scripts/extract_book.py audit <教材> <课程.md|.txt> [--range 1..10] [--min-kp-chars 250]
"""
import argparse
import json
import os
import posixpath
import re
import shutil
import struct
import subprocess
import sys
import urllib.parse
import xml.etree.ElementTree as ET
import zipfile
from collections import Counter
from html.parser import HTMLParser


class HTMLToText(HTMLParser):
    """将 XHTML/HTML 转为保留标题层级、Markdown 表格、段落、列表与插图标记的纯文本。"""

    BLOCK_TAGS = {'p', 'div', 'section', 'article', 'blockquote', 'pre', 'dt', 'dd', 'figure', 'figcaption'}
    HEADINGS = {'h1': '#', 'h2': '##', 'h3': '###', 'h4': '####', 'h5': '#####', 'h6': '######'}
    SKIP_TAGS = {'script', 'style', 'nav', 'head'}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out = []
        self.skip_depth = 0
        self.in_pre = False
        self.heading_prefix = None
        self.table_depth = 0
        self.table_rows = []
        self.cur_row = None
        self.cur_cell = None
        self.in_caption = False
        self.caption_buf = []

    def _emit_table(self):
        rows = [[re.sub(r'\s+', ' ', c).strip().replace('|', '\\|') for c in r] for r in self.table_rows if any(c.strip() for c in r)]
        self.table_rows = []
        if not rows:
            return
        ncols = max(len(r) for r in rows)
        if ncols <= 0:
            return
        rows = [r + [''] * (ncols - len(r)) for r in rows]
        lines = ['| ' + ' | '.join(rows[0]) + ' |', '| ' + ' | '.join(['---'] * ncols) + ' |']
        for r in rows[1:]:
            lines.append('| ' + ' | '.join(r) + ' |')
        self.out.append('\n\n' + '\n'.join(lines) + '\n\n')

    def handle_starttag(self, tag, attrs):
        tag = tag.lower()
        if tag in self.SKIP_TAGS:
            self.skip_depth += 1
            return
        if self.skip_depth:
            return
        if tag == 'table':
            if self.table_depth == 0:
                self.table_rows = []
                self.cur_row = None
                self.cur_cell = None
            self.table_depth += 1
            return
        if self.table_depth == 1:
            if tag == 'caption':
                self.in_caption = True
                self.caption_buf = []
                return
            if tag == 'tr':
                self.cur_row = []
                return
            if tag in ('td', 'th'):
                self.cur_cell = []
                return
        if tag in self.HEADINGS:
            self.out.append(f'\n\n{self.HEADINGS[tag]} ')
            self.heading_prefix = tag
        elif tag == 'br':
            if self.cur_cell is not None:
                self.cur_cell.append(' ')
            else:
                self.out.append('\n')
        elif tag == 'li':
            if self.cur_cell is not None:
                self.cur_cell.append(' ')
            else:
                self.out.append('\n- ')
        elif tag == 'pre':
            self.out.append('\n```\n')
            self.in_pre = True
        elif tag == 'img':
            amap = {k.lower(): (v or '') for k, v in attrs}
            src = urllib.parse.unquote(amap.get('src', '').split('#', 1)[0].split('?', 1)[0])
            alt = re.sub(r'\s+', ' ', amap.get('alt', '')).strip()
            name = posixpath.basename(src) if src else ''
            if name:
                marker = f"[插图: {name}{f' | {alt}' if alt else ''}]"
                if self.cur_cell is not None:
                    self.cur_cell.append(f' {marker} ')
                else:
                    self.out.append(f'\n{marker}\n')
        elif tag in self.BLOCK_TAGS and self.cur_cell is None:
            self.out.append('\n')

    def handle_endtag(self, tag):
        tag = tag.lower()
        if tag in self.SKIP_TAGS:
            self.skip_depth = max(0, self.skip_depth - 1)
            return
        if self.skip_depth:
            return
        if tag == 'table' and self.table_depth > 0:
            self.table_depth -= 1
            if self.table_depth == 0:
                if self.cur_cell is not None and self.cur_row is not None:
                    self.cur_row.append(''.join(self.cur_cell))
                    self.cur_cell = None
                if self.cur_row is not None:
                    self.table_rows.append(self.cur_row)
                    self.cur_row = None
                self._emit_table()
            return
        if self.table_depth == 1:
            if tag == 'caption' and self.in_caption:
                self.in_caption = False
                cap = re.sub(r'\s+', ' ', ''.join(self.caption_buf)).strip()
                self.caption_buf = []
                if cap:
                    self.out.append(f'\n\n{cap}\n')
                return
            if tag in ('td', 'th') and self.cur_cell is not None:
                if self.cur_row is None:
                    self.cur_row = []
                self.cur_row.append(''.join(self.cur_cell))
                self.cur_cell = None
                return
            if tag == 'tr' and self.cur_row is not None:
                self.table_rows.append(self.cur_row)
                self.cur_row = None
                return
        if tag == self.heading_prefix:
            self.out.append('\n')
            self.heading_prefix = None
        elif tag == 'pre':
            self.out.append('\n```\n')
            self.in_pre = False
        elif tag in self.BLOCK_TAGS and self.cur_cell is None:
            self.out.append('\n')

    def handle_data(self, data):
        if self.skip_depth:
            return
        if self.in_caption:
            self.caption_buf.append(data)
            return
        if self.cur_cell is not None:
            self.cur_cell.append(re.sub(r'[ \t\r\n]+', ' ', data))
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

        meta = {'format': 'epub', 'title': os.path.basename(path), 'author': '', 'cover_href': ''}
        manifest = {}
        spine_ids = []
        nav_href = ''
        ncx_href = ''
        cover_id = ''

        for el in opf_root.iter():
            tag = _strip_ns(el.tag)
            if tag == 'title' and el.text and meta['title'] == os.path.basename(path):
                meta['title'] = el.text.strip()
            elif tag == 'creator' and el.text and not meta['author']:
                meta['author'] = el.text.strip()
            elif tag == 'meta' and el.attrib.get('name', '').lower() == 'cover':
                cover_id = el.attrib.get('content', '')
            elif tag == 'item':
                iid = el.attrib.get('id', '')
                href = el.attrib.get('href', '')
                full = posixpath.normpath(posixpath.join(opf_dir, href)) if opf_dir else href
                props = el.attrib.get('properties', '')
                media = el.attrib.get('media-type', '')
                manifest[iid] = {'href': full, 'media': media, 'props': props}
                if 'nav' in props.split():
                    nav_href = full
                if 'cover-image' in props.split() and not meta['cover_href']:
                    meta['cover_href'] = urllib.parse.unquote(full).lstrip('/')
                if media == 'application/x-dtbncx+xml':
                    ncx_href = full
            elif tag == 'itemref':
                idref = el.attrib.get('idref')
                if idref:
                    spine_ids.append(idref)

        if not meta['cover_href'] and cover_id and cover_id in manifest:
            meta['cover_href'] = urllib.parse.unquote(manifest[cover_id]['href']).lstrip('/')
        if not meta['cover_href']:
            for iid, info in manifest.items():
                if info['media'].startswith('image/') and ('cover' in iid.lower() or 'cover' in info['href'].lower()):
                    meta['cover_href'] = urllib.parse.unquote(info['href']).lstrip('/')
                    break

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

        for entry in toc:
            if entry['unit'] and 1 <= entry['unit'] <= len(units):
                u = units[entry['unit'] - 1]
                if u['title'] == posixpath.basename(u['href']):
                    u['title'] = entry['title']

        return {'meta': meta, 'units': units, 'toc': toc}


def load_docx(path):
    """解析 DOCX（按文档原始顺序还原标题、正文、Word 表格为 Markdown 表格，并还原内嵌插图位置）。"""
    W = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
    R_NS = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}'
    A_NS = '{http://schemas.openxmlformats.org/drawingml/2006/main}'
    with zipfile.ZipFile(path, 'r') as zf:
        xml_bytes = zf.read('word/document.xml')
        rels = {}
        if 'word/_rels/document.xml.rels' in zf.namelist():
            rels_root = ET.fromstring(zf.read('word/_rels/document.xml.rels'))
            for rel in rels_root:
                rid = rel.attrib.get('Id', '')
                tgt = rel.attrib.get('Target', '')
                if rid and tgt:
                    rels[rid] = posixpath.basename(tgt)
    root = ET.fromstring(xml_bytes)
    body = root.find(f'{W}body')

    def extract_para(p):
        style = ''
        ppr = p.find(f'{W}pPr')
        if ppr is not None:
            ps = ppr.find(f'{W}pStyle')
            if ps is not None:
                style = ps.attrib.get(f'{W}val', '')
        imgs = []
        for blip in p.iter(f'{A_NS}blip'):
            rid = blip.attrib.get(f'{R_NS}embed', '')
            if rid in rels:
                imgs.append(rels[rid])
        text = ''.join(t.text or '' for t in p.iter(f'{W}t')).strip()
        return style, text, imgs

    lines = []
    nodes = list(body) if body is not None else list(root.iter(f'{W}p'))
    for node in nodes:
        tag = _strip_ns(node.tag)
        if tag == 'p':
            style, text, imgs = extract_para(node)
            m = re.match(r'^(?:Heading|标题)\s*(\d)', style, re.I)
            if text:
                if m:
                    lvl = min(6, max(1, int(m.group(1))))
                    lines.append(f"\n{'#' * lvl} {text}\n")
                else:
                    lines.append(text)
            for im in imgs:
                lines.append(f"[插图: {im}]")
        elif tag == 'tbl':
            rows = []
            for tr in node.findall(f'{W}tr'):
                row = []
                for tc in tr.findall(f'{W}tc'):
                    cell_parts = []
                    for cp in tc.iter(f'{W}p'):
                        _, ct, cimgs = extract_para(cp)
                        if ct:
                            cell_parts.append(ct)
                        for im in cimgs:
                            cell_parts.append(f"[插图: {im}]")
                    cell = re.sub(r'\s+', ' ', ' '.join(cell_parts)).strip().replace('|', '\\|')
                    row.append(cell)
                if any(row):
                    rows.append(row)
            if rows:
                ncols = max(len(r) for r in rows)
                rows = [r + [''] * (ncols - len(r)) for r in rows]
                lines.append('')
                lines.append('| ' + ' | '.join(rows[0]) + ' |')
                lines.append('| ' + ' | '.join(['---'] * ncols) + ' |')
                for r in rows[1:]:
                    lines.append('| ' + ' | '.join(r) + ' |')
                lines.append('')
    return _split_markdown_text('\n'.join(lines), os.path.basename(path), 'docx')


def _split_markdown_text(text, title, fmt):
    """将 Markdown / TXT 按标题（或长度分块）切分为可按范围读取的单元。"""
    text = text.replace('\r', '')
    heading_re = re.compile(r'^(#{1,3})\s+(.+)$', re.M)
    matches = list(heading_re.finditer(text))
    units, toc = [], []
    if len(matches) >= 2:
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
    """解析 PDF：优先使用 pymupdf (fitz) 并标出位图/矢量图页线索；回退 pypdf 或 node+pdfjs-dist。"""
    try:
        import fitz  # type: ignore
        doc = fitz.open(path)
        units = []
        for i, page in enumerate(doc):
            txt = page.get_text('text').strip()
            n_img = len(page.get_images(full=True))
            try:
                n_draw = len(page.get_drawings())
            except Exception:
                n_draw = 0
            if n_img > 0 or n_draw >= 4:
                txt = (txt + f'\n[本页含图表线索：位图 {n_img} / 矢量绘图 {n_draw}]').strip()
            units.append({'index': i + 1, 'title': f'第 {i + 1} 页', 'text': txt})
        toc = [{'level': lvl, 'title': t.strip(), 'unit': pg} for lvl, t, pg in (doc.get_toc() or [])]
        meta_t = (doc.metadata or {}).get('title') or os.path.basename(path)
        meta_a = (doc.metadata or {}).get('author') or ''
        return {'meta': {'format': 'pdf', 'title': meta_t, 'author': meta_a}, 'units': units, 'toc': toc}
    except ImportError:
        pass
    try:
        from pypdf import PdfReader  # type: ignore
        reader = PdfReader(path)
        units = []
        for i, p in enumerate(reader.pages):
            txt = (p.extract_text() or '').strip()
            n_img = len(getattr(p, 'images', []) or [])
            if n_img:
                txt = (txt + f'\n[本页含图表线索：位图 {n_img}]').strip()
            units.append({'index': i + 1, 'title': f'第 {i + 1} 页', 'text': txt})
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
        return 1, total
    m = re.match(r'^(\d+)(?:\.\.|-|,|:)?(\d+)?$', spec.strip())
    if not m:
        raise ValueError(f'无效范围 {spec!r}，格式应为如 1..5 或 3')
    a = max(1, int(m.group(1)))
    b = int(m.group(2)) if m.group(2) else a
    return a, min(total, max(a, b))


def range_text(book, range_spec=None):
    units = book['units']
    if not units:
        return 1, 0, ''
    a, b = parse_range(range_spec, len(units))
    parts = [f"=== [{u['index']}] {u['title']} ===\n{u['text']}" for u in units[a - 1:b]]
    return a, b, '\n\n'.join(parts)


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
        print('提示：平均每页提取文字不足 40 字，该 PDF 可能是扫描版，需先 OCR 或用 render-pages 转成图片后逐页阅读。')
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


def cmd_read(book, range_spec, max_chars, offset=0, full=False, out_path=None):
    a, b, full_text = range_text(book, range_spec or f'1..{min(len(book["units"]), 5)}')
    total = len(full_text)
    if out_path:
        os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
        with open(out_path, 'w', encoding='utf8') as fh:
            fh.write(full_text)
        print(f"已导出单元 {a}..{b} 完整原文到 {out_path}（共 {total} 字符）")
        return
    off = max(0, min(offset, total))
    if full or off + max_chars >= total:
        print(full_text[off:])
        if off > 0:
            print(f"\n[已完整读取单元 {a}..{b}：{off}..{total} / {total} 字符]")
        return
    end = off + max_chars
    snap = full_text.rfind('\n', off, end)
    if snap > off + max_chars // 2:
        end = snap
    print(full_text[off:end])
    print(f"\n…（已输出范围 {a}..{b} 的 {off}..{end} / {total} 字符；请用 `--range {a}..{b} --offset {end}` 继续读取，或加 `--full` 一次输出）")


def _clean_title(s):
    return re.sub(r'^[#\d.、\s（）()]+', '', str(s or '')).strip()


def extract_inventory_data(text):
    """从教材原文中提取六维信息清单（子标题、定义/公式线索、例题/注意、图表、课后习题、中英术语）。"""
    non_ws = len(re.sub(r'\s+', '', text))
    lines = text.split('\n')

    # 1. 层级子标题
    subheadings = []
    seen_sh = set()
    for ln in lines:
        s = ln.strip()
        if not s or s.startswith(('===', '|', '>', '```', '[插图', '[本页')):
            continue
        m_md = re.match(r'^(#{1,4})\s+(.+)$', s)
        m_num = re.match(r'^(\d+(?:\.\d+){1,3})\s+([^\d\s].{1,45})$', s)
        m_cn = re.match(r'^([一二三四五六七八九十]+、|（[一二三四五六七八九十]+）)\s*(.{2,40})$', s)
        title = ''
        if m_md:
            title = m_md.group(2).strip()
        elif m_num and not re.search(r'[。；]$', m_num.group(2)):
            title = f"{m_num.group(1)} {m_num.group(2).strip()}"
        elif m_cn and not re.search(r'[。；]$', m_cn.group(2)):
            title = f"{m_cn.group(1)}{m_cn.group(2).strip()}"
        if title and len(title) <= 60:
            k = title.lower()
            if k not in seen_sh:
                seen_sh.add(k)
                subheadings.append(title)

    # 2. 定义 / 定理 / 公式 / 算法 / 性质线索
    def_re = re.compile(r'(定义|定理|公理|引理|推论|性质|法则|定律|公式|算法|步骤|条件|原理|特征|特点|优点|缺点|对比|区别)')
    defs = []
    for ln in lines:
        s = ln.strip()
        if not s or s.startswith(('===', '#', '|', '[')):
            continue
        if def_re.search(s) and 8 <= len(s) <= 140:
            snip = s[:90] + ('…' if len(s) > 90 else '')
            if snip not in defs:
                defs.append(snip)

    # 3. 例题与易错/考法线索
    examples = []
    ex_labels = []
    ex_re = re.compile(r'(?:【\s*(例\s*\d*(?:[.-]\d+)*)\s*】|\b(例\s*\d+(?:[.-]\d+)*)|真题|\d{4}\s*(?:年)?统考|注意|易错|误区|提示)')
    for ln in lines:
        s = ln.strip()
        m = ex_re.search(s)
        if m and 4 <= len(s) <= 140:
            snip = s[:90] + ('…' if len(s) > 90 else '')
            if snip not in examples:
                examples.append(snip)
            lbl = (m.group(1) or m.group(2) or '').strip()
            if lbl:
                lbl_n = re.sub(r'\s+', '', lbl)
                if lbl_n not in ex_labels:
                    ex_labels.append(lbl_n)

    # 4. 表格、插图与编号图/表
    md_tables = len(re.findall(r'^\|[^\n]+\|\s*\n\|(?:\s*:?-+:?\s*\|)+', text, re.M))
    img_markers = re.findall(r'\[插图:\s*([^\]]+)\]', text)
    pdf_fig_pages = len(re.findall(r'^\[本页含图表线索：[^\]]+\]', text, re.M))
    fig_labels = []
    for m in re.finditer(r'(?<![A-Za-z0-9])([图表])\s*(\d+(?:[.-]\d+)*)(?=[^\d.\-]|$)', text):
        lbl = f"{m.group(1)}{m.group(2)}"
        if lbl not in fig_labels:
            fig_labels.append(lbl)

    # 5. 课后习题线索
    exer_lines = []
    in_exer = False
    exer_q_count = 0
    for ln in lines:
        s = ln.strip()
        if re.match(r'^(?:#{1,4}\s*)?(?:\d+(?:\.\d+)*\s*)?(?:本节习题|课后习题|思考与练习|练习题|习题|自测题)\b', s):
            in_exer = True
            exer_lines.append(s[:60])
            continue
        if in_exer and re.match(r'^(?:\d+[.．、]|\(\d+\)|（\d+）)\s*\S', s):
            exer_q_count += 1
        elif in_exer and re.match(r'^#{1,2}\s+\S', s):
            in_exer = False

    # 6. 核心术语（中英对照与大写缩写）
    terms = []
    seen_terms = set()
    for m in re.finditer(r'([\u4e00-\u9fff]{2,12})\s*[（(]([A-Za-z][A-Za-z0-9\-\s/]{1,24})[）)]', text):
        cn, en = m.group(1).strip(), re.sub(r'\s+', ' ', m.group(2).strip())
        key = en.lower()
        if key not in seen_terms and len(en) >= 2:
            seen_terms.add(key)
            terms.append((cn, en))
    abbr_cnt = Counter(m.group(0) for m in re.finditer(r'\b[A-Z][A-Z0-9]{1,8}\b', text))
    abbrs = [k for k, v in abbr_cnt.most_common(30) if v >= 1 and k not in {'HTML', 'PDF', 'TXT', 'DOCX', 'EPUB'}]

    return {
        'chars': len(text),
        'non_ws': non_ws,
        'suggest_kp': max(4, min(60, round(non_ws / 650))) if non_ws else 4,
        'suggest_q': max(4, min(80, round(non_ws / 550))) if non_ws else 4,
        'subheadings': subheadings,
        'defs': defs,
        'examples': examples,
        'ex_labels': ex_labels,
        'md_tables': md_tables,
        'img_markers': img_markers,
        'pdf_fig_pages': pdf_fig_pages,
        'fig_labels': fig_labels,
        'exer_lines': exer_lines,
        'exer_q_count': exer_q_count,
        'terms': terms,
        'abbrs': abbrs,
    }


def cmd_inventory(book, range_spec):
    a, b, text = range_text(book, range_spec)
    inv = extract_inventory_data(text)
    print(f"=== 原书内容清单（单元 {a}..{b} · 约 {inv['non_ws']} 非空白字） ===")
    print(f"建议体量参考：约 {inv['suggest_kp']}+ 张 ::kp、{inv['suggest_q']}+ 道题（不设上限，按独立概念与原书考点全覆盖为准）")

    print(f"\n1. 层级子标题 ({len(inv['subheadings'])})：")
    for h in inv['subheadings'][:40]:
        print(f"   - {h}")
    if len(inv['subheadings']) > 40:
        print(f"   … 共 {len(inv['subheadings'])} 条")

    print(f"\n2. 核心定义 / 定理 / 公式 / 对比线索 ({len(inv['defs'])})：")
    for d in inv['defs'][:25]:
        print(f"   - {d}")
    if len(inv['defs']) > 25:
        print(f"   … 共 {len(inv['defs'])} 条")

    print(f"\n3. 原书例题 / 易错 / 考点线索 ({len(inv['examples'])})：")
    for e in inv['examples'][:20]:
        print(f"   - {e}")

    print(f"\n4. 图表与插图统计：")
    print(f"   - Markdown 表格：{inv['md_tables']} 处 | [插图] 标记：{len(inv['img_markers'])} 处 | PDF 图表页线索：{inv['pdf_fig_pages']} 页")
    if inv['fig_labels']:
        print(f"   - 图表编号：{', '.join(inv['fig_labels'][:30])}")
    if inv['img_markers']:
        print(f"   - 插图清单：{', '.join(inv['img_markers'][:15])}")

    print(f"\n5. 课后习题线索：")
    if inv['exer_lines'] or inv['exer_q_count']:
        print(f"   - 题组标题：{', '.join(inv['exer_lines']) or '未命名'} | 识别题号约 {inv['exer_q_count']} 道")
    else:
        print("   - 未检测到显式「习题」小节标题（请对照原文核对末尾习题）")

    print(f"\n6. 核心术语 / 缩写：")
    if inv['terms']:
        print('   - 中英对照：' + '；'.join(f"{cn}({en})" for cn, en in inv['terms'][:20]))
    if inv['abbrs']:
        print('   - 英文缩写：' + ', '.join(inv['abbrs'][:20]))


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


def _img_dimensions(data, ext):
    """不依赖第三方库读取常见光栅图片的宽高（失败返回 0, 0）。"""
    try:
        if ext == '.png' and len(data) >= 24 and data[:8] == b'\x89PNG\r\n\x1a\n':
            w, h = struct.unpack('>II', data[16:24])
            return w, h
        if ext == '.gif' and len(data) >= 10 and data[:4] == b'GIF8':
            w, h = struct.unpack('<HH', data[6:10])
            return w, h
        if ext in ('.jpg', '.jpeg') and len(data) >= 4 and data[:2] == b'\xff\xd8':
            i = 2
            while i + 9 < len(data):
                if data[i] != 0xff:
                    i += 1
                    continue
                marker = data[i + 1]
                if marker in (0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf):
                    h, w = struct.unpack('>HH', data[i + 5:i + 9])
                    return w, h
                if marker == 0xd9 or marker == 0xda:
                    break
                if i + 3 < len(data):
                    seg_len = struct.unpack('>H', data[i + 2:i + 4])[0]
                    if seg_len < 2:
                        break
                    i += 2 + seg_len
                else:
                    break
    except Exception:
        pass
    return 0, 0


class _ImgCollector(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.imgs = []

    def handle_starttag(self, tag, attrs):
        if tag.lower() == 'img':
            amap = {k.lower(): (v or '') for k, v in attrs}
            src = amap.get('src', '').split('#', 1)[0].split('?', 1)[0]
            if src:
                self.imgs.append((urllib.parse.unquote(src), re.sub(r'\s+', ' ', amap.get('alt', '')).strip()))


def _save_extracted_img(out_dir, name, data, used_names):
    base, ext = os.path.splitext(re.sub(r'[^\w.\-]+', '_', name))
    ext = ext.lower() or '.jpg'
    if ext not in ('.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif'):
        return None
    cand = f'{base}{ext}'
    idx = 2
    while cand.lower() in used_names:
        cand = f'{base}_{idx}{ext}'
        idx += 1
    used_names.add(cand.lower())
    fp = os.path.join(out_dir, cand)
    with open(fp, 'wb') as fh:
        fh.write(data)
    w, h = _img_dimensions(data, ext)
    return cand, len(data), w, h


def _pdf_page_captions(txt):
    caps = []
    for ln in txt.split('\n'):
        s = ln.strip()
        m = re.match(r'^(?:图|Fig\.?)\s*\d+(?:[.-]\d+)*[^\n]{0,36}$', s, re.I)
        if m:
            caps.append(re.sub(r'\s+', ' ', s))
    return caps


def cmd_images(path, out_dir, range_spec):
    ext = os.path.splitext(path)[1].lower()
    os.makedirs(out_dir, exist_ok=True)
    used_names = set(f.lower() for f in os.listdir(out_dir))
    extracted = []
    clipped_note = ''

    if ext == '.epub':
        book = load_epub(path)
        units = book['units']
        a, b = parse_range(range_spec, len(units)) if range_spec else (1, len(units))
        with zipfile.ZipFile(path, 'r') as zf:
            names = set(zf.namelist())
            seen_zip = set()
            cov = book['meta'].get('cover_href')
            if cov and cov in names:
                seen_zip.add(cov)
                data = zf.read(cov)
                cov_ext = os.path.splitext(cov)[1].lower() or '.jpg'
                saved = _save_extracted_img(out_dir, 'cover' + cov_ext, data, used_names)
                if saved:
                    extracted.append(('cover', '封面', *saved))
            for u in units[a - 1:b]:
                if u['href'] not in names:
                    continue
                col = _ImgCollector()
                col.feed(zf.read(u['href']).decode('utf8', errors='replace'))
                udir = posixpath.dirname(u['href'])
                for src, alt in col.imgs:
                    zpath = posixpath.normpath(posixpath.join(udir, src)) if udir else src
                    zpath = zpath.lstrip('/')
                    if zpath in seen_zip or zpath not in names:
                        continue
                    seen_zip.add(zpath)
                    saved = _save_extracted_img(out_dir, posixpath.basename(zpath), zf.read(zpath), used_names)
                    if saved:
                        extracted.append((f"[{u['index']}] {u['title']}", alt, *saved))

    elif ext == '.docx':
        with zipfile.ZipFile(path, 'r') as zf:
            for name in sorted(zf.namelist()):
                if name.startswith('word/media/'):
                    saved = _save_extracted_img(out_dir, posixpath.basename(name), zf.read(name), used_names)
                    if saved:
                        extracted.append(('docx', '', *saved))

    elif ext == '.pdf':
        done = False
        try:
            import fitz  # type: ignore
            doc = fitz.open(path)
            if not range_spec and len(doc) > 20:
                clipped_note = f'提示：未指定 --range，已提取前 20 页（共 {len(doc)} 页），后续章节请用 `--range 21..{len(doc)}` 分批提取。'
            a, b = parse_range(range_spec, len(doc)) if range_spec else (1, min(len(doc), 20))
            seen_xref = set()
            for pno in range(a, b + 1):
                page = doc[pno - 1]
                caps = _pdf_page_captions(page.get_text('text'))
                for idx_im, info in enumerate(page.get_images(full=True), 1):
                    xref = info[0]
                    if xref in seen_xref:
                        continue
                    seen_xref.add(xref)
                    img = doc.extract_image(xref)
                    if not img or (img.get('width', 0) < 48 and img.get('height', 0) < 48):
                        continue
                    im_ext = '.' + (img.get('ext') or 'png').lower()
                    saved = _save_extracted_img(out_dir, f'p{pno}_fig{idx_im}{im_ext}', img['image'], used_names)
                    if saved:
                        cap = caps[idx_im - 1] if idx_im - 1 < len(caps) else ''
                        extracted.append((f'第 {pno} 页', cap, *saved))
            done = True
        except ImportError:
            pass
        if not done:
            try:
                from pypdf import PdfReader  # type: ignore
                reader = PdfReader(path)
                if not range_spec and len(reader.pages) > 20:
                    clipped_note = f'提示：未指定 --range，已提取前 20 页（共 {len(reader.pages)} 页），后续章节请用 `--range 21..{len(reader.pages)}` 分批提取。'
                a, b = parse_range(range_spec, len(reader.pages)) if range_spec else (1, min(len(reader.pages), 20))
                for pno in range(a, b + 1):
                    caps = _pdf_page_captions(reader.pages[pno - 1].extract_text() or '')
                    for idx_im, im in enumerate(getattr(reader.pages[pno - 1], 'images', []), 1):
                        saved = _save_extracted_img(out_dir, f'p{pno}_{im.name}', im.data, used_names)
                        if saved:
                            cap = caps[idx_im - 1] if idx_im - 1 < len(caps) else ''
                            extracted.append((f'第 {pno} 页', cap, *saved))
                done = True
            except ImportError:
                pass
        if not done:
            print('提示：提取 PDF 内嵌图片需要安装 pymupdf (fitz) 或 pypdf；可运行 `pip install pymupdf` 后重试。', file=sys.stderr)
            return
    else:
        print(f'暂不支持从 {ext} 提取内嵌图片（支持 .epub / .pdf / .docx）')
        return

    if not extracted:
        print('未提取到符合条件的图片')
        if clipped_note:
            print(clipped_note)
        return
    print(f'已提取 {len(extracted)} 张图片到 {out_dir}：')
    for src_loc, alt, fname, sz, w, h in extracted:
        dim = f'{w}×{h}' if w and h else '未知尺寸'
        kb = max(1, round(sz / 1024))
        alt_txt = alt or os.path.splitext(fname)[0]
        print(f'  - {fname} ({dim}, {kb} KB) [{src_loc}]  →  ![{alt_txt}](./{os.path.basename(out_dir.rstrip(os.sep))}/{fname})')
    if clipped_note:
        print(clipped_note)


def cmd_render_pages(path, out_dir, range_spec, dpi=180):
    if os.path.splitext(path)[1].lower() != '.pdf':
        print('render-pages 仅支持 PDF 文件', file=sys.stderr)
        sys.exit(2)
    os.makedirs(out_dir, exist_ok=True)
    rendered = []
    try:
        import fitz  # type: ignore
        doc = fitz.open(path)
        a, b = parse_range(range_spec or f'1..{min(len(doc), 5)}', len(doc))
        for pno in range(a, b + 1):
            pix = doc[pno - 1].get_pixmap(dpi=dpi)
            fp = os.path.join(out_dir, f'page_{pno:03d}.png')
            pix.save(fp)
            rendered.append(fp)
    except ImportError:
        pdftoppm = shutil.which('pdftoppm')
        if not pdftoppm:
            print('render-pages 需要安装 pymupdf (fitz) 或 poppler (pdftoppm)', file=sys.stderr)
            sys.exit(1)
        a, b = parse_range(range_spec or '1..5', 9999)
        prefix = os.path.join(out_dir, 'page')
        r = subprocess.run([pdftoppm, '-png', '-r', str(dpi), '-f', str(a), '-l', str(b), path, prefix], capture_output=True, text=True)
        if r.returncode != 0:
            print(r.stderr or 'pdftoppm 渲染失败', file=sys.stderr)
            sys.exit(1)
        rendered = sorted(os.path.join(out_dir, fn) for fn in os.listdir(out_dir) if fn.startswith('page') and fn.endswith('.png'))
    print(f'已渲染 {len(rendered)} 页到 {out_dir}：')
    for fp in rendered:
        print(f'  - {fp}')


def _parse_course_cards(course_path):
    """轻量解析 Renew 课程（.md / .txt）的 ::kp 与题目卡片、详细学习长度及 @kp 关联情况。"""
    with open(course_path, encoding='utf8') as fh:
        raw = fh.read().lstrip('\ufeff').replace('\r', '')
    lines = [ln.rstrip() for ln in raw.split('\n')]
    i = 0
    while i < len(lines) and (not lines[i].strip() or lines[i].startswith('#!')):
        i += 1
    if i < len(lines) and lines[i].strip() == '---':
        for j in range(i + 1, min(len(lines), i + 64)):
            if lines[j].strip() == '---':
                i = j + 1
                break

    cards = []
    cur = None
    in_pr = False
    section = 0
    with_practice = set()
    fence = False

    def close():
        nonlocal cur
        if not cur:
            return
        t = cur['t']
        body, second, expl, kp_refs = [], [], [], []
        mode, f = 'body', False
        for ln in cur['lines']:
            if ln.strip().startswith('```'):
                f = not f
            km = re.match(r'^@kp\s+(.+)$', ln, re.I) if (not f and t != 'kp') else None
            if km:
                for rx in re.split(r'[|｜]', km.group(1)):
                    rx = rx.strip()
                    if rx and rx not in kp_refs:
                        kp_refs.append(rx)
                continue
            if mode == 'expl':
                expl.append(ln); continue
            if not f and ln.startswith('??'):
                mode = 'expl'; expl.append(ln[2:].strip()); continue
            if t in ('qa', 'kp') and not f and ln.strip() == '---' and mode == 'body':
                mode = 'second'; continue
            if mode == 'second':
                second.append(ln); continue
            body.append(ln)
        cards.append({
            't': t, 'title': cur['title'], 'alias': cur['alias'], 'id': cur.get('id'), 'sec': section,
            'q': '\n'.join(body).strip(),
            'd': '\n'.join(second).strip() if t == 'kp' else '',
            'x': '\n'.join(expl).strip(),
            'pr': in_pr and t != 'kp',
            'kp_refs': kp_refs,
        })
        cur = None

    for ln in lines[i:]:
        if ln.strip().startswith('```'):
            fence = not fence
        if not fence and ln.startswith('#!'):
            continue
        if not fence and cur and re.match(r'^@(id|type|difficulty|minutes|objective|source|level|requires|related)(?:\s|$)', ln, re.I):
            if ln.lower().startswith('@id '):
                cur['id'] = ln[4:].strip()
            continue
        if not fence and re.match(r'^@kp(?:\s+|$)', ln, re.I) and cur and cur['t'] != 'kp':
            cur['lines'].append(ln); continue
        if not fence and ln.startswith('@practice'):
            close(); in_pr = True; with_practice.add(section); continue
        if not fence and (ln.startswith(('@section', '@chapter', '@course')) or re.match(r'^#{1,2}\s+\S', ln)):
            close(); in_pr = False; section += 1; continue
        if not fence and ln.startswith('@'):
            close(); continue
        if not fence and ln.startswith('::'):
            close()
            head = ln[2:].strip()
            t, _, title = head.partition(' ')
            if t == 'note':
                t = 'kp'
            alias = ''
            if t == 'kp':
                am = re.search(r'\s*\{#([a-zA-Z0-9_-]{1,64})\}\s*', title)
                if am:
                    alias = am.group(1)
                    title = (title[:am.start()] + ' ' + title[am.end():]).strip()
            title = title.replace('★', '').strip()
            cur = {'t': t, 'title': title, 'alias': alias, 'lines': []}
            continue
        if cur is not None:
            cur['lines'].append(ln)
    close()

    # 支持未合稿的小节片段。匹配顺序与 build_content.py 和应用一致，重名不猜测。
    kps = [c for c in cards if c['t'] == 'kp']
    by_id, by_alias, by_local, by_title = {}, {}, {}, {}

    def norm(name):
        return re.sub(r'\s+', ' ', name.strip()).lower()

    def add(index, key, idx):
        index[key] = idx if key not in index else None

    for idx, k in enumerate(kps):
        if k['id']:
            add(by_id, k['id'], idx)
        if k['title']:
            add(by_title, norm(k['title']), idx)
            add(by_local, (k['sec'], norm(k['title'])), idx)
        if k['alias']:
            add(by_alias, norm(k['alias']), idx)
    linked_counts = [0] * len(kps)
    last_kp_idx = -1
    q_linked = 0
    for c in cards:
        if c['t'] == 'kp':
            last_kp_idx += 1
            continue
        if c['sec'] not in with_practice:
            c['pr'] = True
        matched = set()
        for r in c['kp_refs']:
            title = norm(r)
            idx = by_id.get(r, by_alias.get(title, by_local.get((c['sec'], title), by_title.get(title))))
            if idx is not None:
                matched.add(idx)
        if not c['kp_refs'] and not c['pr'] and last_kp_idx >= 0 and kps[last_kp_idx]['sec'] == c['sec']:
            matched.add(last_kp_idx)
        if matched:
            q_linked += 1
            for idx in matched:
                linked_counts[idx] += 1
    return raw, kps, [c for c in cards if c['t'] != 'kp'], linked_counts, q_linked


def cmd_audit(book, course_path, range_spec, min_kp_chars=250):
    a, b, src_text = range_text(book, range_spec)
    inv = extract_inventory_data(src_text)
    course_raw, kps, qs, linked_counts, q_linked = _parse_course_cards(course_path)
    c_non_ws = len(re.sub(r'\s+', '', course_raw))
    ratio = (c_non_ws / inv['non_ws'] * 100) if inv['non_ws'] else 0
    d_lens = [len(re.sub(r'\s+', '', k['d'])) for k in kps]
    avg_d = round(sum(d_lens) / len(d_lens)) if d_lens else 0
    thin_kps = [(k['title'] or k['q'][:16], dl) for k, dl in zip(kps, d_lens) if dl < min_kp_chars]
    orphan_kps = [k['title'] or k['q'][:16] for k, cnt in zip(kps, linked_counts) if cnt == 0]

    course_low = course_raw.lower()
    course_compact = re.sub(r'\s+', '', course_low)

    miss_sub = [h for h in inv['subheadings'] if _clean_title(h).lower() not in course_low and len(_clean_title(h)) >= 3]
    miss_fig = [f for f in inv['fig_labels'] if f.lower() not in course_compact]
    miss_ex = [e for e in inv['ex_labels'] if e.lower() not in course_compact]
    miss_abbr = [ab for ab in inv['abbrs'] if ab not in course_raw]

    n_imgs = len(re.findall(r'!\[[^\]]*\]\([^)]+\)', course_raw))
    n_viz = len(re.findall(r'```(?:plot|graph|tree|cells|seq)\b', course_raw))
    n_tables = len(re.findall(r'^\|[^\n]+\|\s*\n\|(?:\s*:?-+:?\s*\|)+', course_raw, re.M))

    print(f"=== 教材 vs 课程覆盖率审计（教材单元 {a}..{b} vs {os.path.basename(course_path)}） ===")
    print(f"体量对比：原书 {inv['non_ws']} 字 → 课程 {c_non_ws} 字（体量比 {ratio:.0f}%）")
    print(f"卡片统计：::kp {len(kps)} 张（建议参考 {inv['suggest_kp']}+）· 详细学习均值 {avg_d} 字 · 题目 {len(qs)} 道（随堂 {sum(1 for q in qs if not q['pr'])} / 练习 {sum(1 for q in qs if q['pr'])}，建议参考 {inv['suggest_q']}+）")
    print(f"图表媒介：插图 {n_imgs} 张（原书插图线索 {len(inv['img_markers'])}）· 矢量作图 {n_viz} 张 · 表格 {n_tables} 张（原书表格 {inv['md_tables']}）")
    print(f"关联闭环：题目关联率 {q_linked}/{len(qs)} ({(q_linked / len(qs) * 100) if qs else 0:.0f}%) · 0 关联题的孤立知识点 {len(orphan_kps)} 个")

    if thin_kps:
        print(f"\n[偏薄预警] 详细学习少于 {min_kp_chars} 字或缺少详解 ({len(thin_kps)})：")
        for t, dl in thin_kps[:15]:
            print(f"  - {t}（{dl} 字）")
    if orphan_kps:
        print(f"\n[闭环缺失] 尚无任何 @kp / 随堂关联题目的知识点 ({len(orphan_kps)})：")
        for t in orphan_kps[:15]:
            print(f"  - {t}")
    if miss_sub:
        print(f"\n[疑似漏节] 原书子标题未在课程出现 ({len(miss_sub)}/{len(inv['subheadings'])})：")
        for h in miss_sub[:15]:
            print(f"  - {h}")
    if miss_abbr:
        print(f"\n[术语检查] 原书英文缩写未在课程出现 ({len(miss_abbr)}/{len(inv['abbrs'])})：{', '.join(miss_abbr[:20])}")
    if miss_fig:
        print(f"\n[图表检查] 原书图/表编号未在课程提及 ({len(miss_fig)}/{len(inv['fig_labels'])})：{', '.join(miss_fig[:20])}")
    if miss_ex:
        print(f"\n[例题检查] 原书例题标记未在课程提及 ({len(miss_ex)}/{len(inv['ex_labels'])})：{', '.join(miss_ex[:20])}")


def main():
    ap = argparse.ArgumentParser(description='提取电子书 / 教材目录、完整正文、六维清单、插图与课程覆盖率审计')
    sub = ap.add_subparsers(dest='cmd', required=True)

    p_toc = sub.add_parser('toc', help='查看目录结构与单元索引')
    p_toc.add_argument('file', help='教材/电子书路径')

    p_read = sub.add_parser('read', help='按范围读取原文（支持 --offset 分页无截断）')
    p_read.add_argument('file', help='教材/电子书路径')
    p_read.add_argument('--range', default='1..5', help='单元/页码范围，如 1..3 或 12..25')
    p_read.add_argument('--offset', type=int, default=0, help='字符起始偏移量（配合分批无截断读取）')
    p_read.add_argument('--max-chars', type=int, default=40000, help='单次最大输出字符数（默认 40000）')
    p_read.add_argument('--full', action='store_true', help='输出选定范围的全部字符，不做截断')
    p_read.add_argument('--out', default='', help='将完整原文写入指定文本文件')

    p_inv = sub.add_parser('inventory', help='提取教材六维信息清单（子标题/定义/例题/图表/习题/术语）')
    p_inv.add_argument('file', help='教材/电子书路径')
    p_inv.add_argument('--range', default='', help='可选单元/页码范围，如 1..5')

    p_s = sub.add_parser('search', help='在原文中检索关键词')
    p_s.add_argument('file', help='教材/电子书路径')
    p_s.add_argument('keyword', help='检索词')
    p_s.add_argument('--limit', type=int, default=20, help='最多返回条数')

    p_im = sub.add_parser('images', help='提取教材封面与章节插图')
    p_im.add_argument('file', help='教材/电子书路径')
    p_im.add_argument('--out', required=True, help='输出图片目录（如 ./assets）')
    p_im.add_argument('--range', default='', help='可选单元/页码范围，如 1..20')

    p_rp = sub.add_parser('render-pages', help='将 PDF 页面渲染为 PNG 图片（含矢量图/复杂表格）')
    p_rp.add_argument('file', help='PDF 路径')
    p_rp.add_argument('--out', required=True, help='输出目录')
    p_rp.add_argument('--range', default='1..5', help='页码范围，如 12..18')
    p_rp.add_argument('--dpi', type=int, default=180, help='渲染分辨率（默认 180）')

    p_au = sub.add_parser('audit', help='对照教材审查课程覆盖率、详细学习饱满度与 @kp 关联率')
    p_au.add_argument('book', help='教材/电子书路径')
    p_au.add_argument('course', help='生成的课程文件路径（.md 或 .txt）')
    p_au.add_argument('--range', default='', help='可选教材单元/页码范围（默认全书）')
    p_au.add_argument('--min-kp-chars', type=int, default=250, help='知识点详细学习预警阈值（默认 250 字）')

    args = ap.parse_args()
    if args.cmd == 'images':
        cmd_images(args.file, args.out, args.range)
        return
    if args.cmd == 'render-pages':
        cmd_render_pages(args.file, args.out, args.range, args.dpi)
        return
    book = load_book(args.file if args.cmd != 'audit' else args.book)
    if args.cmd == 'toc':
        cmd_toc(book)
    elif args.cmd == 'read':
        cmd_read(book, args.range, args.max_chars, args.offset, args.full, args.out or None)
    elif args.cmd == 'inventory':
        cmd_inventory(book, args.range)
    elif args.cmd == 'search':
        cmd_search(book, args.keyword, args.limit)
    elif args.cmd == 'audit':
        cmd_audit(book, args.course, args.range, args.min_kp_chars)


if __name__ == '__main__':
    main()
