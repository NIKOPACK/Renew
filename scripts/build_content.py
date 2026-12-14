#!/usr/bin/env python3
"""把课程源文本（*.md / *.txt，课程 DSL）编译成 App 读取的 JSON，或校验 / 打包为 .renew.json 课程包。

用法：
  1) 构建 App 内置数据（npm run build 调用）：
     python3 scripts/build_content.py 输出目录 内容目录 [内容目录 ...]
  2) 校验课程源文本（支持单文件、多文件或目录）：
     python3 scripts/build_content.py --check [--strict] 路径 [路径 ...]
  3) 打包为可直接导入 App 的单一整课课程包：
     - 图文推荐：python3 scripts/build_content.py --pack 输出.renew.zip [--course id] [--max-width 1400] [--quality 84] [--no-optimize] 路径 [路径 ...]
     - 纯 JSON： python3 scripts/build_content.py --pack 输出.renew.json [--course id] [--external-assets 资源目录] 路径 [路径 ...]
  4) 解包 .renew.zip / .renew.json 为可编辑的 Markdown 目录（course.md + assets/）：
     python3 scripts/build_content.py --unpack 输出目录 课程包路径
  5) 将多文件分片合并为单一整课源码文件（同时完成校验）：
     python3 scripts/build_content.py --merge 输出.md [--course id] 路径 [路径 ...]
  6) 生成可直接托管在 GitHub 仓库或静态站点的课程目录（catalog.json + 每门课一个 .renew.zip / .renew.json）：
     python3 scripts/build_content.py --catalog 输出目录 [--format zip|json] [--title 仓库名称] [--external-assets] 路径 [路径 ...]

DSL v3（完整说明见 docs/content-format.md）:
  支持 YAML Frontmatter（id/title/color/cat/desc/cover/icon/author/source）+ Markdown 标题（# 章 {#id} / ## 节），
  以及经典 @course / @cover / @icon / @meta / @chapter / @section / @practice 指令，完全向下兼容。
"""
import base64
import copy
import datetime
import glob
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import urllib.parse
import zipfile

def h36(s):
    h = 5381
    for ch in s.encode('utf8'):
        h = ((h * 33) ^ ch) & 0xffffffff
    n, out = h, ''
    chars = '0123456789abcdefghijklmnopqrstuvwxyz'
    while n:
        n, r = divmod(n, 36); out = chars[r] + out
    return out or '0'

OPT = re.compile(r'^([A-F])[.．、]\s*(.*)$')
HEX_COLOR = re.compile(r'^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$')
SAFE_ID = re.compile(r'^[a-zA-Z0-9_-]{1,64}$')
TYPES = ('kp', 'choice', 'multi', 'tf', 'qa', 'cloze', 'think')
VIZ_LANGS = {'plot', 'graph', 'tree', 'cells', 'seq'}
# 与 src/js/032-viz.js 中的 RESERVED 保持一致。
SLIDER_RESERVED = set('x n t e pi sin cos tan asin acos atan exp ln log lg log2 log10 sqrt abs floor ceil round min max pow sign sinh cosh tanh'.split())
IMG_EXT_MIME = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.avif': 'image/avif',
}
SKIP_MD_NAMES = {'readme.md', 'license.md', 'contributing.md', 'changelog.md', 'code_of_conduct.md', 'security.md'}
MD_IMG_RE = re.compile(r'!\[([^\]\n]*)\]\(([^)\n]+?)([ \t]+"[^"\n]*")?[ \t]*\)')


def is_course_source_text(text):
    if re.search(r'^@course\b|^@chapter\b|^::\s*(?:kp|note|choice|multi|tf|qa|cloze|think)\b', text, re.M):
        return True
    if re.match(r'^\s*(?:\ufeff)?---[\s\S]{1,1200}\n---', text) and re.search(r'^#{1,2}\s+\S', text, re.M):
        return True
    return False


def parse_frontmatter(lines):
    i = 0
    while i < len(lines) and (not lines[i].strip() or lines[i].startswith('#!')):
        i += 1
    if i >= len(lines) or lines[i].strip() != '---':
        return None, 0
    end = -1
    for j in range(i + 1, min(len(lines), i + 64)):
        if lines[j].strip() == '---':
            end = j
            break
    if end < 0:
        return None, 0
    meta = {}
    for j in range(i + 1, end):
        ln = lines[j].strip()
        if not ln or ln.startswith('#'):
            continue
        m = re.match(r'^([a-zA-Z_][a-zA-Z0-9_-]*)\s*:\s*(.*)$', ln)
        if not m:
            continue
        k = m.group(1).lower()
        v = m.group(2).strip()
        if v.startswith('"') and v.endswith('"'):
            try:
                v = json.loads(v)
            except json.JSONDecodeError:
                v = v[1:-1]
        elif v.startswith("'") and v.endswith("'"):
            v = v[1:-1]
        if k == 'category':
            k = 'cat'
        elif k == 'description':
            k = 'desc'
        meta[k] = v
    return meta, end + 1


def iter_md_images(text):
    """遍历 Markdown 正文里的图片引用（跳过代码块与行内代码），返回 (alt, raw_src)。"""
    if not text:
        return
    fence = False
    for ln in text.split('\n'):
        if ln.strip().startswith('```'):
            fence = not fence
            continue
        if fence:
            continue
        no_code = re.sub(r'`[^`\n]+`', '', ln)
        for m in MD_IMG_RE.finditer(no_code):
            yield m.group(1), m.group(2).strip().strip('<>')


def map_md_images(text, fn):
    """替换 Markdown 正文里的图片路径（跳过代码块与行内代码）。"""
    if not text:
        return text
    out_lines = []
    fence = False
    for ln in text.split('\n'):
        if ln.strip().startswith('```'):
            fence = not fence
            out_lines.append(ln)
            continue
        if fence:
            out_lines.append(ln)
            continue
        slots = []
        def _save_code(m):
            slots.append(m.group(0))
            return f'\x00{len(slots) - 1}\x00'
        s = re.sub(r'`[^`\n]+`', _save_code, ln)
        def _rep(m):
            alt = m.group(1)
            raw_src = m.group(2).strip().strip('<>')
            title_part = m.group(3) or ''
            nxt = fn(raw_src, alt)
            if nxt and nxt != raw_src:
                return f'![{alt}]({nxt}{title_part})'
            return m.group(0)
        s = MD_IMG_RE.sub(_rep, s)
        s = re.sub(r'\x00(\d+)\x00', lambda m: slots[int(m.group(1))], s)
        out_lines.append(s)
    return '\n'.join(out_lines)


def check_rich_text(text, loc, warnings, src_dir=None, errors=None):
    """检查代码块闭合、作图块基本语法、公式 $ / $$ 配对，以及本地插图路径是否存在。"""
    if not text:
        return
    fence = False
    fence_lang = ''
    fence_lines = []
    plain_lines = []
    for ln in text.split('\n'):
        st = ln.strip()
        if st.startswith('```'):
            if not fence:
                fence = True
                fence_lang = st[3:].strip().lower()
                fence_lines = []
            else:
                if fence_lang in VIZ_LANGS:
                    body = [x.strip() for x in fence_lines if x.strip() and not x.strip().startswith('#') and not x.strip().startswith('===')]
                    if not body:
                        warnings.append(f'{loc}: 空的 {fence_lang} 作图代码块')
                    elif fence_lang == 'plot':
                        for fl in body:
                            m = re.match(r'^slider\s+([a-zA-Z_]\w*)\b', fl)
                            if m and (m.group(1) in SLIDER_RESERVED or re.fullmatch(r'[fI]\d+', m.group(1))):
                                warnings.append(f'{loc}: plot slider 变量名「{m.group(1)}」是保留字')
                fence = False
                fence_lang = ''
                fence_lines = []
            continue
        if fence:
            fence_lines.append(ln)
        else:
            plain_lines.append(ln)
    if fence:
        warnings.append(f'{loc}: 代码块 ``` 未闭合')
    non_code = '\n'.join(plain_lines)
    # 去掉行内代码与转义 \$ 后检查公式定界符
    cleaned = re.sub(r'`[^`\n]+`', '', non_code).replace(r'\$', '')
    if len(re.findall(r'\$\$', cleaned)) % 2 != 0:
        warnings.append(f'{loc}: 独立公式 $$ 未成对闭合')
    no_disp = re.sub(r'\$\$[\s\S]*?\$\$', '', cleaned)
    for i, ln in enumerate(no_disp.split('\n'), 1):
        if ln.count('$') % 2 != 0:
            warnings.append(f'{loc}: 第 {i} 行存在未闭合的行内公式 $')
            break
    if src_dir and errors is not None:
        for _, raw_src in iter_md_images(non_code):
            validate_media_ref(raw_src, src_dir, loc, errors, warnings)


def validate_media_ref(raw_src, src_dir, loc, errors, warnings=None):
    s = str(raw_src or '').strip()
    if not s:
        return
    if s.startswith(('http://', 'https://', 'asset:', 'img:', 'data:')):
        if s.startswith('data:') and not re.match(r'^data:image/(?:png|jpe?g|webp|gif|avif);base64,', s, re.I):
            errors.append(f'{loc}: 不支持的 data URI 图片格式（仅支持 png/jpg/webp/gif/avif）')
        return
    if re.match(r'^[a-zA-Z][a-zA-Z0-9+.-]*:', s):
        errors.append(f'{loc}: 不安全的图片链接协议: {s}')
        return
    rel = urllib.parse.unquote(s.split('#', 1)[0].split('?', 1)[0])
    ext = os.path.splitext(rel)[1].lower()
    if ext not in IMG_EXT_MIME:
        errors.append(f'{loc}: 不支持的本地图片格式 {ext or "(无扩展名)"}（支持 png/jpg/webp/gif/avif）: {s}')
        return
    full = os.path.normpath(os.path.join(src_dir, rel))
    if not os.path.isfile(full):
        errors.append(f'{loc}: 找不到图片文件 {s}（查找路径: {full}）')


def norm_kp_ref(s):
    return re.sub(r'\s+', ' ', str(s or '').strip()).lower()


CARD_ATTR = re.compile(r'^@(id|type|difficulty|minutes|objective|source|level|requires|related)(?:\s+(.*))?$', re.I)
CARD_ID = re.compile(r'^[a-zA-Z0-9_-]{1,128}$')
RESERVED_IDS = set('__proto__ constructor hasOwnProperty isPrototypeOf propertyIsEnumerable toLocaleString toString valueOf __defineGetter__ __defineSetter__ __lookupGetter__ __lookupSetter__'.split())
KP_KINDS = {'concept', 'formula', 'algorithm', 'mechanism', 'contrast', 'theorem', 'structure'}


def card_attributes(t, attrs, loc):
    out, meta = {}, {}
    for attr in attrs:
        key, val = attr.group(1).lower(), (attr.group(2) or '').strip()
        if key == 'id' and CARD_ID.fullmatch(val) and val not in RESERVED_IDS and 'id' not in out:
            out['id'] = val
        elif key == 'type' and t == 'kp' and val in KP_KINDS:
            meta['type'] = val
        elif key == 'difficulty' and re.fullmatch('[1-5]', val):
            meta['difficulty'] = int(val)
        elif key == 'minutes' and re.fullmatch('[1-9][0-9]{0,3}', val) and int(val) <= 1440:
            meta['estimatedMinutes'] = int(val)
        elif key == 'level' and t != 'kp' and re.fullmatch('L[1-5]', val):
            meta['level'] = val
        elif key == 'source' and val:
            meta['source'] = val
        elif key == 'objective' and t == 'kp' and val:
            meta.setdefault('objectives', []).append(val)
        elif key in ('requires', 'related') and t == 'kp' and val.strip('|｜ '):
            out.setdefault(key, []).extend(x.strip() for x in re.split('[|｜]', val) if x.strip())
        else:
            raise ValueError(f'{loc}: @{key} 无效或不适用于此卡片：{val}')
    if meta:
        out['meta'] = meta
    return out


def course_version(c, fallback):
    return 3 if any(it.get('meta') or it.get('requires') or it.get('related') or it.get('unresolved')
                    for ch in c['chapters'] for s in ch['sections'] for it in s['items']) else fallback


def build_kp_lookup(kps):
    by_id, by_alias, by_title = {}, {}, {}
    for k in kps:
        kid = k['id']
        by_id[kid] = kid
        for idx, field in [(by_alias, '_kp_alias'), (by_title, 'title')]:
            key = norm_kp_ref(k.get(field))
            if key:
                idx[key] = kid if idx.get(key, kid) == kid else None

    def lookup(ref, local=None):
        r = str(ref or '').strip()
        n = norm_kp_ref(r)
        if r in by_id:
            return by_id[r]
        if n in by_alias:
            return by_alias[n]
        if local is not None and n in local:
            return local[n]
        return by_title.get(n)
    return lookup, by_title


def resolve_course_kps(c, warnings=None):
    all_kps = [it for ch in c['chapters'] for sec in ch['sections'] for it in sec['items'] if it['t'] == 'kp']
    course_lookup, _ = build_kp_lookup(all_kps)
    for ch in c['chapters']:
        for sec in ch['sections']:
            _, local = build_kp_lookup([it for it in sec['items'] if it['t'] == 'kp'])
            last_kp = None
            for it in sec['items']:
                kp = it['t'] == 'kp'
                if kp:
                    last_kp = it
                elif not it.get('pr') and last_kp and not it.get('_kp_refs'):
                    it['kps'] = [last_kp['id']]
                for field in (['requires', 'related'] if kp else ['kps']):
                    refs = it.pop('_kp_refs' if field == 'kps' else field, [])
                    for ref in dict.fromkeys(refs):
                        kid = course_lookup(ref, local)
                        if kid:
                            if kid not in it.setdefault(field, []):
                                it[field].append(kid)
                        else:
                            it.setdefault('unresolved', {}).setdefault(field, []).append(ref)
                            if warnings is not None:
                                loc = it.get('_src_loc') or f"{c['id']}/{sec['id']}"
                                warnings.append(f"{loc}: 找不到唯一的关联知识点「{ref}」({field})")
    for k in all_kps:
        k.pop('_kp_alias', None)


def audit_course(c, errors, warnings):
    from graphlib import CycleError, TopologicalSorter
    items = [it for ch in c['chapters'] for sec in ch['sections'] for it in sec['items']]
    kps = {it['id']: it for it in items if it['t'] == 'kp'}
    covered = set()
    for it in items:
        loc = it.get('_src_loc', it['id'])
        if it['t'] == 'kp':
            if it['id'] in it.get('related', []):
                errors.append(f"{loc}: 相关知识不能指向自己")
            if it.get('unresolved'):
                errors.append(f"{loc}: 前置或相关知识引用无效")
        elif it.get('kps'):
            covered.update(it['kps'])
        else:
            warnings.append(f"{loc}: 练习未关联知识点")
    for kid, kp in kps.items():
        if kid not in covered:
            warnings.append(f"{kp.get('_src_loc', kid)}: 知识点「{kp.get('title', kid)}」没有关联练习")
    try:
        TopologicalSorter({kid: kp.get('requires', []) for kid, kp in kps.items()}).prepare()
    except CycleError as exc:
        errors.append(f"{c['id']}: 前置知识循环 " + ' → '.join(reversed(exc.args[1])))


def finish(card, ids, where, src_loc=None, warnings=None, errors=None):
    t = card['t']; lines = card.pop('_lines')
    src_dir = card.get('_src_dir')
    loc = src_loc or where
    body, opts, ans, expl, steps, second, kp_refs = [], [], None, [], [], [], []
    attrs = []
    mode = 'body'; fence = False
    for ln in lines:
        if ln.strip().startswith('```'): fence = not fence
        attr = CARD_ATTR.match(ln) if not fence else None
        if attr:
            attrs.append(attr)
            continue
        km = re.match(r'^@kp\s+(.+)$', ln, re.I) if (not fence and t != 'kp') else None
        if km:
            for r in re.split(r'[|｜]', km.group(1)):
                rx = r.strip()
                if rx and rx not in kp_refs:
                    kp_refs.append(rx)
            continue
        if mode == 'expl':
            expl.append(ln); continue
        if not fence and ln.startswith('??'):
            mode = 'expl'; rest = ln[2:].strip()
            if rest: expl.append(rest)
            continue
        if t in ('qa', 'kp') and not fence and ln.strip() == '---' and mode == 'body':
            mode = 'second'; continue
        if mode == 'second':
            second.append(ln); continue
        m = OPT.match(ln) if not fence else None
        if t in ('choice', 'multi') and m:
            opts.append(m.group(2)); continue
        if not fence and (ln.startswith('= ') or ln == '='):
            ans = ln[1:].strip(); continue
        if t == 'think' and not fence and ln.startswith('>>'):
            steps.append(ln[2:].strip()); continue
        if ans is not None and t == 'think':
            ans += '\n' + ln; continue
        body.append(ln)
    q = '\n'.join(body).strip()
    out = {'t': t, **card_attributes(t, attrs, loc)}
    if card.get('title'): out['title'] = card['title']
    if card.get('imp'): out['imp'] = min(3, card['imp'])
    if card.get('_kp_alias'): out['_kp_alias'] = card['_kp_alias']
    if kp_refs: out['_kp_refs'] = kp_refs
    if src_dir: out['_src_dir'] = src_dir
    if src_loc: out['_src_loc'] = src_loc
    out['q'] = q
    if t == 'kp':
        if not q: raise ValueError(f'{loc}: 知识点缺要点 {card.get("title")}')
        d = '\n'.join(second).strip()
        if d: out['d'] = d
    elif t in ('choice', 'multi'):
        if len(opts) < 2 or not ans: raise ValueError(f'{loc}: 选择题缺选项或答案: {q[:30]}')
        am = re.match(r'^\s*([A-F](?:[\s,，、+/]*[A-F])*)(?=$|[\s(（:：。;；])', ans.upper())
        idx = list(dict.fromkeys(ord(c) - 65 for c in (am.group(1) if am else '') if 'A' <= c <= 'F'))
        if not idx: raise ValueError(f'{loc}: 选择题答案无效 ({ans}): {q[:30]}')
        out['o'] = opts
        if t == 'multi' or len(idx) > 1:
            out['t'] = 'multi'; out['a'] = idx
        else:
            out['a'] = idx[0]
        if any(i >= len(opts) for i in idx): raise ValueError(f'{loc}: 答案越界 ({ans}, 共 {len(opts)} 项): {q[:30]}')
    elif t == 'tf':
        ans_l = (ans or '').lower()
        if ans_l not in ('对', '错', '正确', '错误', 'true', 'false'):
            raise ValueError(f'{loc}: 判断题答案应为 对/错: {q[:30]}')
        out['a'] = ans_l in ('对', '正确', 'true')
    elif t == 'qa':
        out['a'] = '\n'.join(second).strip()
        if not out['a']: raise ValueError(f'{loc}: 问答缺答案: {q[:30]}')
    elif t == 'cloze':
        if not re.search(r'\{\{.+?\}\}', q, re.S): raise ValueError(f'{loc}: 填空缺 {{}}: {q[:30]}')
    elif t == 'think':
        out['st'] = steps
        if ans: out['a'] = ans.strip()
        if warnings is not None and not steps:
            warnings.append(f'{loc}: 思考题「{card.get("title") or q[:20]}」没有 >> 提示步骤')
    if not q:
        raise ValueError(f'{loc}: 卡片缺少正文')
    if t != 'kp' and not expl:
        raise ValueError(f'{loc}: 题目缺少解答 (??): {q[:30]}')
    if expl: out['x'] = '\n'.join(expl).strip()
    if warnings is not None:
        check_rich_text(out.get('q', ''), loc, warnings, src_dir, errors)
        if 'd' in out: check_rich_text(out['d'], loc + '(详解)', warnings, src_dir, errors)
        if 'x' in out: check_rich_text(out['x'], loc + '(解答)', warnings, src_dir, errors)
        if isinstance(out.get('a'), str): check_rich_text(out['a'], loc + '(答案)', warnings, src_dir, errors)
        for idx_o, opt in enumerate(out.get('o') or []):
            check_rich_text(opt, f'{loc}(选项{chr(65 + idx_o)})', warnings, src_dir, errors)
    key = where + t + (card.get('title') or q.split('\n')[0])
    if 'id' in out:
        if out['id'] in ids:
            raise ValueError(f"{loc}: 卡片 ID 重复：{out['id']}")
        ids.add(out['id'])
        return out
    cid = where + '-' + h36(key)
    n = 2
    while cid in ids:
        cid = where + '-' + h36(key) + str(n); n += 1
    ids.add(cid); out['id'] = cid
    return out


def parse_files(paths, collect_errors=False):
    courses, ids_map = {}, {}
    errors, warnings = [], []
    for path in paths:
        src_dir = os.path.dirname(os.path.abspath(path))
        course = None; chapter = None; section = None; card = None; ids = None
        card_line = 0
        def close():
            nonlocal card
            if not card: return
            if section is None:
                msg = f'{path}:{card_line}: 卡片出现在 @section / ## 之前'
                card = None
                if collect_errors: errors.append(msg); return
                raise ValueError(msg)
            try:
                it = finish(card, ids, section['id'], f'{path}:{card_line}', warnings if collect_errors else None, errors if collect_errors else None)
                if section.get('practice') and it['t'] != 'kp': it['pr'] = 1
                section['items'].append(it)
            except ValueError as e:
                if collect_errors: errors.append(str(e))
                else: raise
            card = None

        with open(path, encoding='utf8') as fh:
            raw_text = fh.read().lstrip('\ufeff').replace('\r', '')
        lines = [ln.rstrip() for ln in raw_text.split('\n')]
        meta, start_idx = parse_frontmatter(lines)

        if meta:
            cid = meta.get('id', '')
            if not cid or not SAFE_ID.match(cid):
                msg = f'{path}:1: Frontmatter 的 id 不合法（应仅含字母、数字、下划线或短横线）: {cid!r}'
                if collect_errors: errors.append(msg)
                else: raise ValueError(msg)
            if cid and SAFE_ID.match(cid):
                if cid in courses:
                    course = courses[cid]
                else:
                    if not meta.get('title'):
                        msg = f'{path}:1: Frontmatter 缺少 title'
                        if collect_errors: errors.append(msg)
                        else: raise ValueError(msg)
                    color = meta.get('color') or '#2f5bea'
                    if collect_errors and not HEX_COLOR.match(color):
                        warnings.append(f'{path}:1: Frontmatter 颜色「{color}」不是有效十六进制色值')
                    course = {
                        'id': cid,
                        'title': meta.get('title') or cid,
                        'color': color,
                        'cat': meta.get('cat') or '我的课程',
                        'desc': meta.get('desc') or '',
                        'chapters': [],
                    }
                    courses[cid] = course
                for mk in ('cover', 'icon', 'author', 'source'):
                    if meta.get(mk):
                        course[mk] = meta[mk]
                        if mk == 'cover':
                            course['_cover_dir'] = src_dir
                            course['_cover_loc'] = f'{path}:1'
                ids = ids_map.setdefault(cid, set())

        has_at_struct = False
        has_md_struct = False
        probe_fence = False
        for ln in lines[start_idx:]:
            if ln.strip().startswith('```'):
                probe_fence = not probe_fence
                continue
            if probe_fence:
                continue
            if ln.startswith(('@chapter', '@section')):
                has_at_struct = True
                break
            if re.match(r'^#{1,2}\s+\S', ln):
                has_md_struct = True
        md_mode = (not has_at_struct) and (bool(meta) or has_md_struct)

        fence = False
        for lineno, ln in enumerate(lines[start_idx:], start_idx + 1):
            if ln.strip().startswith('```'):
                fence = not fence
            if not fence and ln.startswith('#!'):
                continue
            if not fence and ln.startswith('@course'):
                close()
                p = [x.strip() for x in ln[7:].split('|')]
                cid = p[0]
                if not cid or not SAFE_ID.match(cid):
                    msg = f'{path}:{lineno}: @course id 不合法（应仅含字母、数字、下划线或短横线）: {cid!r}'
                    if collect_errors: errors.append(msg); continue
                    raise ValueError(msg)
                if cid in courses:
                    course = courses[cid]
                else:
                    if len(p) < 4:
                        msg = f'{path}:{lineno}: 首次声明 @course 需提供 id | 标题 | 颜色 | 分类 [| 简介]'
                        if collect_errors: errors.append(msg); continue
                        raise ValueError(msg)
                    if collect_errors and not HEX_COLOR.match(p[2]):
                        warnings.append(f'{path}:{lineno}: @course 颜色「{p[2]}」不是有效十六进制色值')
                    course = {'id': cid, 'title': p[1], 'color': p[2], 'cat': p[3], 'desc': p[4] if len(p) > 4 else '', 'chapters': []}
                    courses[cid] = course
                ids = ids_map.setdefault(cid, set())
                chapter = None; section = None
                continue
            if not fence and ln.startswith('@cover'):
                close()
                if course is not None:
                    v = ln[6:].strip()
                    if v:
                        course['cover'] = v
                        course['_cover_dir'] = src_dir
                        course['_cover_loc'] = f'{path}:{lineno}'
                continue
            if not fence and ln.startswith('@icon'):
                close()
                if course is not None:
                    v = ln[5:].strip()
                    if v: course['icon'] = v
                continue
            if not fence and ln.startswith('@meta'):
                close()
                if course is not None:
                    m = re.match(r'^@meta\s+([a-zA-Z0-9_-]+)\s*[:=]\s*(.+)$', ln)
                    if m:
                        mk = m.group(1).lower(); mv = m.group(2).strip()
                        if mk in ('author', 'source', 'cover', 'icon'):
                            course[mk] = mv
                            if mk == 'cover':
                                course['_cover_dir'] = src_dir
                                course['_cover_loc'] = f'{path}:{lineno}'
                continue
            if not fence and re.match(r'^@kp(?:\s+|$)', ln, re.I) and card is not None and card['t'] != 'kp':
                card['_lines'].append(ln)
                continue
            if not fence and ln.startswith('@practice'):
                close()
                if section is None:
                    msg = f'{path}:{lineno}: @practice 出现在 @section / ## 之前'
                    if collect_errors: errors.append(msg); continue
                    raise ValueError(msg)
                section['practice'] = True
                continue
            if not fence and ln.startswith('@chapter'):
                close()
                if course is None:
                    msg = f'{path}:{lineno}: @chapter 出现在 @course 之前'
                    if collect_errors: errors.append(msg); continue
                    raise ValueError(msg)
                p = [x.strip() for x in ln[8:].split('|')]
                ch_id = p[0]
                ch_title = p[1] if len(p) > 1 else p[0]
                existing = next((c for c in course['chapters'] if c['id'] == ch_id), None)
                if existing:
                    chapter = existing
                else:
                    chapter = {'id': ch_id, 'title': ch_title, 'sections': []}
                    course['chapters'].append(chapter)
                section = None
                continue
            if not fence and ln.startswith('@section'):
                close()
                if chapter is None:
                    msg = f'{path}:{lineno}: @section 出现在 @chapter 之前'
                    if collect_errors: errors.append(msg); continue
                    raise ValueError(msg)
                section = {'id': f"{chapter['id']}s{len(chapter['sections']) + 1}", 'title': ln[8:].strip(), 'items': [], 'practice': False}
                chapter['sections'].append(section)
                continue
            if md_mode and not fence:
                hm1 = re.match(r'^#\s+(.+)$', ln)
                if hm1:
                    close()
                    if course is None:
                        msg = f'{path}:{lineno}: 一级标题（# 章）出现在课程元数据之前'
                        if collect_errors: errors.append(msg); continue
                        raise ValueError(msg)
                    raw_t = hm1.group(1).strip()
                    idm = re.search(r'\s+\{#([a-zA-Z0-9_-]{1,64})\}\s*$', raw_t)
                    ch_id = ''
                    if idm:
                        ch_id = idm.group(1)
                        raw_t = raw_t[:idm.start()].strip()
                    else:
                        ch_id = f"{course['id']}c{len(course['chapters']) + 1}"
                    existing = next((c for c in course['chapters'] if c['id'] == ch_id), None)
                    if existing:
                        chapter = existing
                    else:
                        chapter = {'id': ch_id, 'title': raw_t, 'sections': []}
                        course['chapters'].append(chapter)
                    section = None
                    continue
                hm2 = re.match(r'^##\s+(.+)$', ln)
                if hm2:
                    close()
                    if chapter is None:
                        if course is None:
                            msg = f'{path}:{lineno}: 二级标题（## 节）出现在课程元数据之前'
                            if collect_errors: errors.append(msg); continue
                            raise ValueError(msg)
                        chapter = {'id': f"{course['id']}c{len(course['chapters']) + 1}", 'title': '第1章', 'sections': []}
                        course['chapters'].append(chapter)
                    section = {'id': f"{chapter['id']}s{len(chapter['sections']) + 1}", 'title': hm2.group(1).strip(), 'items': [], 'practice': False}
                    chapter['sections'].append(section)
                    continue
            if not fence and ln.startswith('::'):
                close()
                head = ln[2:].strip()
                t, _, title = head.partition(' ')
                if t == 'note': t = 'kp'
                if t not in TYPES:
                    msg = f'{path}:{lineno}: 未知题型 {t}'
                    if collect_errors: errors.append(msg); continue
                    raise ValueError(msg)
                kp_alias = ''
                if t == 'kp':
                    am = re.search(r'\s*\{#([a-zA-Z0-9_-]{1,64})\}\s*', title)
                    if am:
                        kp_alias = am.group(1)
                        title = (title[:am.start()] + ' ' + title[am.end():]).strip()
                imp = title.count('★'); title = title.replace('★', '').strip()
                card = {'t': t, 'title': title, 'imp': imp, '_lines': [], '_src_dir': src_dir}
                if kp_alias:
                    card['_kp_alias'] = kp_alias
                card_line = lineno
                continue
            if card is not None:
                card['_lines'].append(ln)
        close()

    for c in courses.values():
        if c.get('cover') and c.get('_cover_dir'):
            validate_media_ref(c['cover'], c['_cover_dir'], c.get('_cover_loc', c['id']), errors, warnings if collect_errors else None)
        finalize(c, warnings if collect_errors else None)
        audit_course(c, errors, warnings)
    return courses, errors, warnings


def finalize(c, warnings=None):
    for ch in c['chapters']:
        for sec in ch['sections']:
            if not sec.pop('practice', False):
                for it in sec['items']:
                    if it['t'] != 'kp': it['pr'] = 1
    resolve_course_kps(c, warnings)
    return c


def strip_internal_fields(c):
    c.pop('_cover_dir', None)
    c.pop('_cover_loc', None)
    for ch in c['chapters']:
        for sec in ch['sections']:
            for it in sec['items']:
                it.pop('_src_dir', None)
                it.pop('_src_loc', None)
                it.pop('_kp_alias', None)
                it.pop('_kp_refs', None)
    return c


def optimize_image(file_path, max_width=1400, quality=84, optimize=True):
    """读取并可选缩放压缩本地图片，返回 (bytes, mime, ext)。"""
    ext = os.path.splitext(file_path)[1].lower()
    mime = IMG_EXT_MIME.get(ext, 'image/jpeg')
    with open(file_path, 'rb') as fh:
        orig_bytes = fh.read()
    if not optimize or ext == '.gif':
        return orig_bytes, mime, ext
    # 1) 优先用 Pillow
    try:
        from PIL import Image, ImageOps  # type: ignore
        import io
        with Image.open(io.BytesIO(orig_bytes)) as im:
            im = ImageOps.exif_transpose(im)
            w, h = im.size
            resized = False
            if w > max_width:
                nh = max(1, round(h * max_width / w))
                im = im.resize((max_width, nh), Image.Resampling.LANCZOS)
                resized = True
            if resized or len(orig_bytes) > 450 * 1024:
                buf = io.BytesIO()
                has_alpha = im.mode in ('RGBA', 'LA') or (im.mode == 'P' and 'transparency' in im.info)
                if has_alpha:
                    im.save(buf, format='PNG', optimize=True)
                    out_b, out_mime, out_ext = buf.getvalue(), 'image/png', '.png'
                else:
                    if im.mode != 'RGB':
                        im = im.convert('RGB')
                    im.save(buf, format='JPEG', quality=quality, optimize=True)
                    out_b, out_mime, out_ext = buf.getvalue(), 'image/jpeg', '.jpg'
                if len(out_b) < len(orig_bytes):
                    return out_b, out_mime, out_ext
        return orig_bytes, mime, ext
    except Exception:
        pass
    # 2) macOS 上大文件可尝试自带 sips 缩小尺寸
    if sys.platform == 'darwin' and len(orig_bytes) > 450 * 1024 and shutil.which('sips'):
        try:
            with tempfile.TemporaryDirectory() as td:
                dst = os.path.join(td, 'out' + ext)
                shutil.copy2(file_path, dst)
                subprocess.run(['sips', '-Z', str(max_width), dst], check=True, capture_output=True)
                with open(dst, 'rb') as fh:
                    new_b = fh.read()
                if len(new_b) < len(orig_bytes):
                    return new_b, mime, ext
        except Exception:
            pass
    return orig_bytes, mime, ext


def resolve_course_assets(c, max_width=1400, quality=84, optimize=True):
    """解析封面与卡片里的本地图片路径，去重并改写为 asset:<key>，返回 (assets_dict, errors)。"""
    resolved = {}  # key -> {bytes, mime, ext, name}
    path_to_key = {}
    errors = []

    def add_local(raw_src, base_dir, loc, preferred_key=None, mw=max_width):
        rel = urllib.parse.unquote(str(raw_src).split('#', 1)[0].split('?', 1)[0])
        full = os.path.normpath(os.path.join(base_dir, rel))
        if not os.path.isfile(full):
            errors.append(f'{loc}: 找不到图片文件 {raw_src}')
            return None
        if preferred_key is None and full in path_to_key:
            return path_to_key[full]
        data, mime, ext = optimize_image(full, max_width=mw, quality=quality, optimize=optimize)
        if preferred_key:
            key = preferred_key
        else:
            digest = hashlib.sha256(data).hexdigest()[:10]
            key = f'a{digest}'
            path_to_key[full] = key
        if key not in resolved:
            resolved[key] = {'bytes': data, 'mime': mime, 'ext': ext, 'name': os.path.basename(full)}
        return key

    cov = c.get('cover')
    cov_dir = c.get('_cover_dir')
    if cov and cov_dir and not cov.startswith(('http://', 'https://', 'asset:', 'img:', 'data:')):
        k = add_local(cov, cov_dir, c.get('_cover_loc', c['id']), preferred_key='cover', mw=min(max_width, 960))
        if k:
            c['cover'] = f'asset:{k}'

    def rewrite_field(text, src_dir, loc):
        if not text:
            return text
        def _rep(raw_src, alt):
            if raw_src.startswith(('http://', 'https://', 'asset:', 'img:', 'data:')):
                return raw_src
            k = add_local(raw_src, src_dir, loc)
            return f'asset:{k}' if k else raw_src
        return map_md_images(text, _rep)

    for ch in c['chapters']:
        for sec in ch['sections']:
            for it in sec['items']:
                sdir = it.get('_src_dir')
                if not sdir:
                    continue
                sloc = it.get('_src_loc', sec['id'])
                if it.get('q'): it['q'] = rewrite_field(it['q'], sdir, sloc)
                if it.get('d'): it['d'] = rewrite_field(it['d'], sdir, sloc)
                if it.get('x'): it['x'] = rewrite_field(it['x'], sdir, sloc)
                if isinstance(it.get('a'), str): it['a'] = rewrite_field(it['a'], sdir, sloc)
                if isinstance(it.get('o'), list): it['o'] = [rewrite_field(o, sdir, sloc) for o in it['o']]
                if isinstance(it.get('st'), list): it['st'] = [rewrite_field(st, sdir, sloc) for st in it['st']]

    strip_internal_fields(c)
    return resolved, errors


def expand_inputs(args):
    files = []
    for a in args:
        if os.path.isdir(a):
            cands = sorted(glob.glob(os.path.join(a, '*.txt')) + glob.glob(os.path.join(a, '*.md')))
            for p in cands:
                if p.endswith('.md'):
                    if os.path.basename(p).lower() in SKIP_MD_NAMES:
                        continue
                    try:
                        with open(p, encoding='utf8') as fh:
                            if not is_course_source_text(fh.read(8192)):
                                continue
                    except OSError:
                        continue
                files.append(p)
        elif os.path.isfile(a):
            files.append(a)
        else:
            matches = sorted(glob.glob(a))
            if not matches:
                raise FileNotFoundError(f'找不到文件或目录: {a}')
            files.extend(matches)
    return files


def course_summary(c):
    secs = sum(len(ch['sections']) for ch in c['chapters'])
    kps = [i for ch in c['chapters'] for s in ch['sections'] for i in s['items'] if i['t'] == 'kp']
    qs = [i for ch in c['chapters'] for s in ch['sections'] for i in s['items'] if i['t'] != 'kp']
    nod = sum(1 for i in kps if 'd' not in i)
    empty = [s['id'] for ch in c['chapters'] for s in ch['sections'] if not s['items']]
    viz = sum(len(re.findall(r'```(?:plot|graph|tree|cells|seq)\b', (i.get('q', '') + '\n' + i.get('d', '') + '\n' + i.get('x', '')))) for ch in c['chapters'] for s in ch['sections'] for i in s['items'])
    imgs = 0
    for ch in c['chapters']:
        for s in ch['sections']:
            for i in s['items']:
                for txt in (i.get('q', ''), i.get('d', ''), i.get('x', ''), i.get('a') if isinstance(i.get('a'), str) else ''):
                    imgs += sum(1 for _ in iter_md_images(txt))
    return {'secs': secs, 'kp': len(kps), 'q': len(qs), 'nod': nod, 'empty': empty, 'viz': viz, 'imgs': imgs}


def run_check(inputs, strict=False):
    files = expand_inputs(inputs)
    if not files:
        print('没有找到任何 .md / .txt 课程文件', file=sys.stderr)
        return 1
    courses, errors, warnings = parse_files(files, collect_errors=True)
    if not courses and not errors:
        errors.append('未解析出任何 @course 或 Frontmatter 课程')
    for c in courses.values():
        st = course_summary(c)
        cov_info = f"封面: {c['cover']}" if c.get('cover') else '封面: 默认'
        print(f"{c['id']} ({c['title']}): {len(c['chapters'])} 章 {st['secs']} 节, 知识点 {st['kp']}（缺详解 {st['nod']}）, 题目 {st['q']}, 图示 {st['viz']}, 插图 {st['imgs']}, {cov_info}")
        for ch in c['chapters']:
            for s in ch['sections']:
                skp = sum(1 for i in s['items'] if i['t'] == 'kp')
                sin = sum(1 for i in s['items'] if i['t'] != 'kp' and not i.get('pr'))
                spr = sum(1 for i in s['items'] if i['t'] != 'kp' and i.get('pr'))
                if not s['items']:
                    warnings.append(f"{c['id']}/{s['id']} ({s['title']}): 空小节（没有任何卡片）")
                elif skp == 0:
                    warnings.append(f"{c['id']}/{s['id']} ({s['title']}): 缺少 ::kp 知识点卡")
                if skp and any(i['t'] == 'kp' and 'd' not in i for i in s['items']):
                    n_nd = sum(1 for i in s['items'] if i['t'] == 'kp' and 'd' not in i)
                    warnings.append(f"{c['id']}/{s['id']} ({s['title']}): 有 {n_nd} 张知识点卡缺少详解 (---)")
                print(f"  - {s['id']} {s['title']}: kp={skp}, 随堂={sin}, 练习={spr}")
    if warnings:
        print(f"\n警告 ({len(warnings)}):")
        for w in warnings:
            print(f"  [WARN] {w}")
    if errors:
        print(f"\n错误 ({len(errors)}):", file=sys.stderr)
        for e in errors:
            print(f"  [ERR]  {e}", file=sys.stderr)
        return 1
    if strict and warnings:
        return 1
    print('\n校验通过')
    return 0


def item_to_dsl(it, kp_titles=None):
    t = it['t']
    title = f" {it['title']}" if it.get('title') else ''
    stars = f" {'★' * min(3, int(it['imp']))}" if it.get('imp') else ''
    lines = [f"::{t}{title}{stars}"]
    if it.get('q'):
        lines.append(it['q'])
    if t == 'kp' and it.get('d'):
        lines.extend(['---', it['d']])
    elif t in ('choice', 'multi'):
        for i, o in enumerate(it.get('o') or []):
            lines.append(f"{chr(65 + i)}. {o}")
        ans = it.get('a')
        idxs = ans if isinstance(ans, list) else [ans]
        lines.append('= ' + ''.join(chr(65 + int(i)) for i in idxs))
    elif t == 'tf':
        lines.append('= ' + ('对' if it.get('a') else '错'))
    elif t == 'qa':
        lines.extend(['---', it.get('a', '')])
    elif t == 'think':
        for st in it.get('st') or []:
            lines.append('>> ' + st)
        if it.get('a'):
            lines.append('= ' + it['a'])
    for field in ('requires', 'related'):
        refs = it.get(field, []) + it.get('unresolved', {}).get(field, [])
        if refs:
            lines.append('@' + field + ' ' + ' | '.join(refs))
    if t != 'kp' and (it.get('kps') or it.get('unresolved', {}).get('kps')):
        names = []
        for kid in it.get('kps', []) + it.get('unresolved', {}).get('kps', []):
            nm = (kp_titles or {}).get(kid) or kid
            if nm and nm not in names:
                names.append(nm)
        if names:
            lines.append('@kp ' + ' | '.join(names))
    if it.get('x'):
        lines.append('?? ' + it['x'])
    if CARD_ID.fullmatch(it.get('id', '')) and it['id'] not in RESERVED_IDS:
        lines.append('@id ' + it['id'])
    meta = it.get('meta', {})
    for key in ['type', 'difficulty', 'estimatedMinutes', 'level', 'source']:
        if meta.get(key):
            lines.append('@' + ('minutes' if key == 'estimatedMinutes' else key) + ' ' + str(meta[key]))
    for goal in meta.get('objectives', []):
        lines.append('@objective ' + goal)
    return '\n'.join(lines)


def section_dsl(sec, kp_titles=None):
    items = sec.get('items') or []
    learn = [it for it in items if it.get('t') == 'kp' or not it.get('pr')]
    prac = [it for it in items if it.get('t') != 'kp' and it.get('pr')]
    parts = [item_to_dsl(it, kp_titles) for it in learn]
    if prac or any(it.get('t') != 'kp' for it in learn):
        parts.append('@practice')
        parts.extend(item_to_dsl(it, kp_titles) for it in prac)
    return '\n\n'.join(parts)


def course_source_md(c, asset_paths=None):
    c_md = copy.deepcopy(c)
    kp_titles = {
        it['id']: it['id'] if CARD_ID.fullmatch(it['id']) else it['title']
        for ch in c_md.get('chapters') or []
        for s in ch.get('sections') or []
        for it in s.get('items') or []
        if it.get('t') == 'kp' and it.get('id') and it.get('title')
    }
    if asset_paths:
        def _rep(raw_src, alt):
            if raw_src.startswith('asset:') and raw_src[6:] in asset_paths:
                return asset_paths[raw_src[6:]]
            return raw_src
        cov = c_md.get('cover')
        if cov and cov.startswith('asset:') and cov[6:] in asset_paths:
            c_md['cover'] = asset_paths[cov[6:]]
        for ch in c_md.get('chapters') or []:
            for s in ch.get('sections') or []:
                for it in s.get('items') or []:
                    for fk in ('q', 'd', 'x'):
                        if it.get(fk):
                            it[fk] = map_md_images(it[fk], _rep)
                    if isinstance(it.get('a'), str):
                        it['a'] = map_md_images(it['a'], _rep)
                    if isinstance(it.get('o'), list):
                        it['o'] = [map_md_images(o, _rep) for o in it['o']]
                    if isinstance(it.get('st'), list):
                        it['st'] = [map_md_images(st, _rep) for st in it['st']]

    fm = ['---', f"id: {c_md['id']}", f"title: {json.dumps(c_md['title'], ensure_ascii=False)}"]
    if c_md.get('color'): fm.append(f"color: {json.dumps(c_md['color'], ensure_ascii=False)}")
    if c_md.get('cat'): fm.append(f"cat: {json.dumps(c_md['cat'], ensure_ascii=False)}")
    if c_md.get('desc'): fm.append(f"desc: {json.dumps(c_md['desc'], ensure_ascii=False)}")
    for mk in ('cover', 'icon', 'author', 'source'):
        if c_md.get(mk):
            fm.append(f"{mk}: {json.dumps(c_md[mk], ensure_ascii=False)}")
    fm.append('---')
    chunks = ['\n'.join(fm)]
    for ch in c_md.get('chapters') or []:
        ch_lines = [f"\n# {ch['title']} {{#{ch['id']}}}"]
        for s in ch.get('sections') or []:
            body = section_dsl(s, kp_titles)
            ch_lines.append(f"\n## {s['title']}\n\n{body}" if body else f"\n## {s['title']}")
        chunks.append('\n'.join(ch_lines))
    return '\n'.join(chunks) + '\n'


def write_zip_pack(out_path, c, resolved_assets):
    now = datetime.datetime.now(datetime.timezone.utc).isoformat().replace('+00:00', 'Z')
    asset_paths = {}
    assets_meta = {}
    used_paths = set()
    for k, a in resolved_assets.items():
        base = 'cover' if c.get('cover') == f'asset:{k}' else k
        rel = f"assets/{base}{a['ext']}"
        n = 2
        while rel in used_paths:
            rel = f"assets/{base}-{n}{a['ext']}"
            n += 1
        used_paths.add(rel)
        asset_paths[k] = rel
        assets_meta[k] = {'type': a['mime'], 'path': rel, 'name': a['name']}

    course_md = course_source_md(c, asset_paths)
    pack = {
        'format': 'renew-course',
        'v': course_version(c, 2),
        'exportedAt': now,
        'mdSig': h36(course_md),
        'course': c,
    }
    if assets_meta:
        pack['assets'] = assets_meta

    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    with zipfile.ZipFile(out_path, 'w') as zf:
        zf.writestr('course.md', course_md.encode('utf8'), compress_type=zipfile.ZIP_DEFLATED)
        zf.writestr('course.json', json.dumps(pack, ensure_ascii=False, separators=(',', ':')).encode('utf8'), compress_type=zipfile.ZIP_DEFLATED)
        for k, a in resolved_assets.items():
            zf.writestr(asset_paths[k], a['bytes'], compress_type=zipfile.ZIP_STORED)
    return pack, asset_paths


def build_pack_dict(c, resolved_assets, out_json_path, ext_assets_dir=None):
    now = datetime.datetime.now(datetime.timezone.utc).isoformat().replace('+00:00', 'Z')
    assets_out = {}
    cover_rel = None
    if resolved_assets:
        if ext_assets_dir:
            course_asset_dir = os.path.join(ext_assets_dir, c['id'])
            os.makedirs(course_asset_dir, exist_ok=True)
            json_dir = os.path.dirname(os.path.abspath(out_json_path))
            for k, a in resolved_assets.items():
                fp = os.path.join(course_asset_dir, f"{k}{a['ext']}")
                with open(fp, 'wb') as fh:
                    fh.write(a['bytes'])
                rel_u = os.path.relpath(fp, json_dir).replace(os.sep, '/')
                assets_out[k] = {'type': a['mime'], 'url': rel_u, 'name': a['name']}
                if c.get('cover') == f'asset:{k}':
                    cover_rel = rel_u
        else:
            for k, a in resolved_assets.items():
                assets_out[k] = {
                    'type': a['mime'],
                    'data': base64.b64encode(a['bytes']).decode('ascii'),
                    'name': a['name'],
                }
    has_v2 = bool(c.get('cover') or c.get('icon') or c.get('author') or c.get('source') or assets_out)
    pack = {
        'format': 'renew-course',
        'v': course_version(c, 2 if has_v2 else 1),
        'exportedAt': now,
        'course': c,
    }
    if assets_out:
        pack['assets'] = assets_out
    return pack, cover_rel


def run_pack(out_path, inputs, course_id=None, ext_assets_dir=None, max_width=1400, quality=84, optimize=True):
    files = expand_inputs(inputs)
    courses, errors, warnings = parse_files(files, collect_errors=True)
    if errors:
        for e in errors:
            print(f'[ERR] {e}', file=sys.stderr)
        return 1
    if not courses:
        print('未解析出任何课程', file=sys.stderr)
        return 1
    if course_id:
        if course_id not in courses:
            print(f'找不到课程 id={course_id}，可选: {", ".join(courses)}', file=sys.stderr)
            return 1
        c = courses[course_id]
    elif len(courses) == 1:
        c = next(iter(courses.values()))
    else:
        print(f'输入包含多门课程 ({", ".join(courses)})，请用 --course <id> 指定要打包的课程', file=sys.stderr)
        return 1

    resolved, a_errs = resolve_course_assets(c, max_width=max_width, quality=quality, optimize=optimize)
    if a_errs:
        for e in a_errs:
            print(f'[ERR] {e}', file=sys.stderr)
        return 1

    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    if out_path.lower().endswith(('.zip', '.renew')):
        pack, _ = write_zip_pack(out_path, c, resolved)
    else:
        pack, _ = build_pack_dict(c, resolved, out_path, ext_assets_dir=ext_assets_dir)
        with open(out_path, 'w', encoding='utf8') as fh:
            json.dump(pack, fh, ensure_ascii=False, separators=(',', ':'))
    st = course_summary(c)
    sz = os.path.getsize(out_path)
    sz_str = f'{sz / 1048576:.1f} MB' if sz >= 1048576 else f'{max(1, round(sz / 1024))} KB'
    print(f"pack: {out_path} ({sz_str} · v{pack['v']} · {c['id']} · {c['title']}: {len(c['chapters'])} 章 {st['secs']} 节, 知识点 {st['kp']}（缺详解 {st['nod']}）, 题目 {st['q']}, 图示 {st['viz']}, 资源 {len(resolved)} 张)")
    if warnings:
        print(f"提示：{len(warnings)} 条警告（运行 --check 查看详情）")
    return 0


def run_merge(out_path, inputs, course_id=None):
    files = expand_inputs(inputs)
    courses, errors, warnings = parse_files(files, collect_errors=True)
    if errors:
        for e in errors:
            print(f'[ERR] {e}', file=sys.stderr)
        return 1
    if not courses:
        print('未解析出任何课程', file=sys.stderr)
        return 1
    if course_id:
        if course_id not in courses:
            print(f'找不到课程 id={course_id}，可选: {", ".join(courses)}', file=sys.stderr)
            return 1
        target_id = course_id
    elif len(courses) == 1:
        target_id = next(iter(courses))
    else:
        print(f'输入包含多门课程 ({", ".join(courses)})，请用 --course <id> 指定要合并的课程', file=sys.stderr)
        return 1

    chunks = []
    seen_header = False
    for path in files:
        with open(path, encoding='utf8') as fh:
            lines = fh.read().lstrip('\ufeff').replace('\r', '').split('\n')
        meta, start_idx = parse_frontmatter(lines)
        keep = []
        active = False
        if meta:
            active = (meta.get('id') == target_id)
            if active and not seen_header:
                keep.extend(lines[:start_idx])
                seen_header = True
        for ln in lines[start_idx:]:
            if ln.startswith('@course'):
                p = [x.strip() for x in ln[7:].split('|')]
                active = (p[0] == target_id)
                if active:
                    if not seen_header:
                        keep.append(ln)
                        seen_header = True
                continue
            if active:
                if seen_header and ln.startswith(('@cover', '@icon', '@meta')) and len(chunks) > 0:
                    continue
                keep.append(ln)
        text = '\n'.join(keep).strip()
        if text:
            chunks.append(text)
    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    with open(out_path, 'w', encoding='utf8') as fh:
        fh.write('\n\n'.join(chunks) + '\n')
    c = courses[target_id]
    st = course_summary(c)
    print(f"merge: {out_path} ({c['id']} · {c['title']}: {len(c['chapters'])} 章 {st['secs']} 节, 知识点 {st['kp']}, 题目 {st['q']})")
    if warnings:
        print(f"提示：{len(warnings)} 条警告（运行 --check 查看详情）")
    return 0


def run_unpack(out_dir, pack_path):
    if not os.path.isfile(pack_path):
        print(f'找不到课程包: {pack_path}', file=sys.stderr)
        return 1
    os.makedirs(out_dir, exist_ok=True)
    img_count = 0
    if pack_path.lower().endswith(('.zip', '.renew')) or zipfile.is_zipfile(pack_path):
        with zipfile.ZipFile(pack_path, 'r') as zf:
            names = [n for n in zf.namelist() if not n.endswith('/') and not n.startswith('__MACOSX/')]
            if 'course.md' in names:
                for n in names:
                    if n == 'course.json' or '..' in n.split('/') or n.startswith('/'):
                        continue
                    dst = os.path.join(out_dir, n)
                    os.makedirs(os.path.dirname(dst), exist_ok=True)
                    with open(dst, 'wb') as fh:
                        fh.write(zf.read(n))
                    if os.path.splitext(n)[1].lower() in IMG_EXT_MIME:
                        img_count += 1
                print(f'unpack: {out_dir} (已解包 course.md 与 {img_count} 张图片)')
                return 0
            json_name = 'course.json' if 'course.json' in names else next((n for n in names if n.endswith('.json')), '')
            if not json_name:
                print('压缩包内既无 course.md 也无 course.json', file=sys.stderr)
                return 1
            pack = json.loads(zf.read(json_name).decode('utf8'))
            c = pack.get('course') or pack
            asset_paths = {}
            for k, ent in (pack.get('assets') or {}).items():
                p = ent.get('path') if isinstance(ent, dict) else None
                if p and p in names:
                    dst = os.path.join(out_dir, p)
                    os.makedirs(os.path.dirname(dst), exist_ok=True)
                    with open(dst, 'wb') as fh:
                        fh.write(zf.read(p))
                    asset_paths[k] = p
                    img_count += 1
            md_txt = course_source_md(c, asset_paths)
            with open(os.path.join(out_dir, 'course.md'), 'w', encoding='utf8') as fh:
                fh.write(md_txt)
            print(f'unpack: {out_dir} (已生成 course.md 并提取 {img_count} 张图片)')
            return 0

    with open(pack_path, encoding='utf8') as fh:
        pack = json.load(fh)
    c = pack.get('course') or pack
    mime_ext = {'image/png': '.png', 'image/jpeg': '.jpg', 'image/jpg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif', 'image/avif': '.avif'}
    asset_paths = {}
    for k, ent in (pack.get('assets') or {}).items():
        if not isinstance(ent, dict):
            continue
        if ent.get('data'):
            ext = mime_ext.get((ent.get('type') or '').lower(), '.jpg')
            base = 'cover' if c.get('cover') == f'asset:{k}' else k
            rel = f'assets/{base}{ext}'
            dst = os.path.join(out_dir, rel)
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            with open(dst, 'wb') as fh:
                fh.write(base64.b64decode(ent['data']))
            asset_paths[k] = rel
            img_count += 1
        elif ent.get('url'):
            asset_paths[k] = ent['url']
    md_txt = course_source_md(c, asset_paths)
    with open(os.path.join(out_dir, 'course.md'), 'w', encoding='utf8') as fh:
        fh.write(md_txt)
    print(f'unpack: {out_dir} (已生成 course.md 与 {img_count} 张图片)')
    return 0


def run_catalog(out_dir, inputs, title='温新课程库', external_assets=False, fmt='json', max_width=1400, quality=84, optimize=True):
    files = expand_inputs(inputs)
    courses, errors, warnings = parse_files(files, collect_errors=True)
    if errors:
        for e in errors:
            print(f'[ERR] {e}', file=sys.stderr)
        return 1
    if not courses:
        print('未解析出任何课程', file=sys.stderr)
        return 1
    os.makedirs(out_dir, exist_ok=True)
    ext_dir = os.path.join(out_dir, 'assets') if external_assets else None
    now = datetime.datetime.now(datetime.timezone.utc).isoformat().replace('+00:00', 'Z')
    entries = []
    for c in courses.values():
        resolved, a_errs = resolve_course_assets(c, max_width=max_width, quality=quality, optimize=optimize)
        if a_errs:
            for e in a_errs:
                print(f'[ERR] {e}', file=sys.stderr)
            return 1
        if fmt == 'zip':
            fname = f"{c['id']}.renew.zip"
            out_fp = os.path.join(out_dir, fname)
            write_zip_pack(out_fp, c, resolved)
            cover_rel = None
            cov_key = c['cover'][6:] if str(c.get('cover', '')).startswith('asset:') else ''
            if cov_key and cov_key in resolved:
                cov_a = resolved[cov_key]
                cov_dir = os.path.join(out_dir, 'assets', c['id'])
                os.makedirs(cov_dir, exist_ok=True)
                cov_fp = os.path.join(cov_dir, f"cover{cov_a['ext']}")
                with open(cov_fp, 'wb') as fh:
                    fh.write(cov_a['bytes'])
                cover_rel = os.path.relpath(cov_fp, out_dir).replace(os.sep, '/')
        else:
            fname = f"{c['id']}.renew.json"
            out_fp = os.path.join(out_dir, fname)
            pack, cover_rel = build_pack_dict(c, resolved, out_fp, ext_assets_dir=ext_dir)
            with open(out_fp, 'w', encoding='utf8') as fh:
                json.dump(pack, fh, ensure_ascii=False, separators=(',', ':'))
        st = course_summary(c)
        entry = {
            'id': c['id'],
            'title': c['title'],
            'cat': c['cat'],
            'color': c['color'],
            'desc': c.get('desc', ''),
            'chapters': len(c['chapters']),
            'sections': st['secs'],
            'items': st['kp'] + st['q'],
            'updatedAt': now,
            'file': fname,
        }
        if resolved:
            entry['images'] = len(resolved)
        if cover_rel:
            entry['cover'] = cover_rel
        elif c.get('cover') and str(c['cover']).startswith(('http://', 'https://')):
            entry['cover'] = c['cover']
        entries.append(entry)
    catalog = {'format': 'renew-catalog', 'v': 1, 'title': title, 'updatedAt': now, 'courses': entries}
    with open(os.path.join(out_dir, 'catalog.json'), 'w', encoding='utf8') as fh:
        json.dump(catalog, fh, ensure_ascii=False, indent=2)
    print(f"catalog: {out_dir}/catalog.json ({len(entries)} 门课程)")
    for e in entries:
        print(f"  - {e['file']} ({e['title']} · {e['chapters']} 章 {e['sections']} 节 · {e['items']} 张)")
    if warnings:
        print(f"提示：{len(warnings)} 条警告（运行 --check 查看详情）")
    return 0


def parse_img_opts(args, allow_ext_dir=False):
    max_width = 1400
    quality = 84
    optimize = True
    ext_assets = None
    rest = []
    i = 0
    while i < len(args):
        a = args[i]
        if a == '--no-optimize':
            optimize = False
            i += 1
        elif a == '--max-width' and i + 1 < len(args):
            max_width = max(320, int(args[i + 1]))
            i += 2
        elif a == '--quality' and i + 1 < len(args):
            quality = max(40, min(98, int(args[i + 1])))
            i += 2
        elif a == '--external-assets':
            if allow_ext_dir and i + 1 < len(args) and not args[i + 1].startswith('-'):
                ext_assets = args[i + 1]
                i += 2
            else:
                ext_assets = True
                i += 1
        else:
            rest.append(a)
            i += 1
    return rest, max_width, quality, optimize, ext_assets


if __name__ == '__main__':
    args = sys.argv[1:]
    if '--help' in args or '-h' in args:
        print(__doc__)
        sys.exit(0)
    if args and args[0] == '--check':
        strict = '--strict' in args[1:]
        inputs = [a for a in args[1:] if a != '--strict']
        sys.exit(run_check(inputs or ['content'], strict=strict))
    if args and args[0] == '--unpack':
        if len(args) < 3:
            print('用法：python3 scripts/build_content.py --unpack 输出目录 课程包路径', file=sys.stderr)
            sys.exit(2)
        sys.exit(run_unpack(args[1], args[2]))
    if args and args[0] == '--catalog':
        if len(args) < 3:
            print('用法：python3 scripts/build_content.py --catalog 输出目录 [--format zip|json] [--title 仓库名称] [--external-assets] 路径...', file=sys.stderr)
            sys.exit(2)
        out_dir = args[1]
        rest, mw, q, opt, ext_a = parse_img_opts(args[2:])
        title = '温新课程库'
        fmt = 'json'
        clean_rest = []
        i = 0
        while i < len(rest):
            if rest[i] == '--title' and i + 1 < len(rest):
                title = rest[i + 1]; i += 2
            elif rest[i] == '--format' and i + 1 < len(rest):
                fmt = rest[i + 1].lower(); i += 2
            else:
                clean_rest.append(rest[i]); i += 1
        sys.exit(run_catalog(out_dir, clean_rest, title=title, external_assets=bool(ext_a), fmt=fmt, max_width=mw, quality=q, optimize=opt))
    if args and args[0] in ('--pack', '--merge'):
        mode = args[0]
        if len(args) < 3:
            print(f'用法：python3 scripts/build_content.py {mode} 输出路径 [--course id] 输入路径...', file=sys.stderr)
            sys.exit(2)
        out_path = args[1]
        rest, mw, q, opt, ext_a = parse_img_opts(args[2:], allow_ext_dir=(mode == '--pack'))
        cid = None
        if len(rest) >= 2 and rest[0] == '--course':
            cid = rest[1]
            rest = rest[2:]
        ext_dir = ext_a if isinstance(ext_a, str) else (os.path.join(os.path.dirname(os.path.abspath(out_path)), 'assets') if ext_a else None)
        sys.exit(run_pack(out_path, rest, course_id=cid, ext_assets_dir=ext_dir, max_width=mw, quality=q, optimize=opt) if mode == '--pack' else run_merge(out_path, rest, course_id=cid))

    if args and args[0].startswith('-'):
        print(f'未知参数 {args[0]}，运行 --help 查看用法', file=sys.stderr)
        sys.exit(2)
    out = args[0] if len(args) > 0 else 'build/data'
    dirs = args[1:] or ['content']
    os.makedirs(out, exist_ok=True)
    files = expand_inputs(dirs)
    courses, errors, _ = parse_files(files, collect_errors=False)
    # 编译进同一 App 的内置卡片共用 ITEMS 索引。独立课程包在导入时另行消歧。
    owners = {}
    for cid, course in courses.items():
        for ch in course['chapters']:
            for sec in ch['sections']:
                for it in sec['items']:
                    prev = owners.setdefault(it['id'], cid)
                    if prev != cid:
                        errors.append(f"内置课程 {prev} 和 {cid} 的卡片 ID 重复：{it['id']}")
    if errors:
        raise ValueError('\n'.join(errors))
    for old in glob.glob(os.path.join(out, '*.json')):
        os.remove(old)
    shutil.rmtree(os.path.join(out, 'assets'), ignore_errors=True)
    index = []
    for c in courses.values():
        resolved, a_errs = resolve_course_assets(c)
        if a_errs:
            raise ValueError('\n'.join(a_errs))
        if resolved:
            asset_dir = os.path.join(out, 'assets', c['id'])
            os.makedirs(asset_dir, exist_ok=True)
            c['assets'] = {}
            for k, a in resolved.items():
                fn = f"{k}{a['ext']}"
                with open(os.path.join(asset_dir, fn), 'wb') as fh:
                    fh.write(a['bytes'])
                c['assets'][k] = {'u': f"data/assets/{c['id']}/{fn}"}
        with open(os.path.join(out, c['id'] + '.json'), 'w', encoding='utf8') as fh:
            json.dump(c, fh, ensure_ascii=False, separators=(',', ':'))
        st = course_summary(c)
        index.append({'id': c['id'], 'title': c['title'], 'cat': c['cat'], 'color': c['color']})
        print(f"{c['id']}: {len(c['chapters'])} 章 {st['secs']} 节, 知识点 {st['kp']}（缺详解 {st['nod']}）, 题目 {st['q']}" + (f", 资源 {len(resolved)} 张" if resolved else '') + (f", 空节 {st['empty']}" if st['empty'] else ''))
    # 课程顺序 = 源文件中首次出现的顺序（文件名排序），可用文件名前缀数字控制
    with open(os.path.join(out, 'index.json'), 'w', encoding='utf8') as fh:
        json.dump({'version': 2, 'courses': index}, fh, ensure_ascii=False)
