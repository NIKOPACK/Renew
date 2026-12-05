#!/usr/bin/env python3
"""把课程源文本（*.txt，课程 DSL）编译成 App 读取的 JSON，或校验 / 打包为 .renew.json 课程包。

用法：
  1) 构建 App 内置数据（npm run build 调用）：
     python3 scripts/build_content.py 输出目录 内容目录 [内容目录 ...]
  2) 校验课程源文本（支持单文件、多文件或目录）：
     python3 scripts/build_content.py --check [--strict] 路径 [路径 ...]
  3) 打包为可直接导入 App 的单一整课 .renew.json 课程包：
     python3 scripts/build_content.py --pack 输出.renew.json [--course id] 路径 [路径 ...]
  4) 将多文件分片合并为单一整课 .txt 源码文件（同时完成校验）：
     python3 scripts/build_content.py --merge 输出.txt [--course id] 路径 [路径 ...]
  5) 生成可直接托管在 GitHub 仓库的课程目录（catalog.json + 每门课一个 .renew.json）：
     python3 scripts/build_content.py --catalog 输出目录 [--title 仓库名称] 路径 [路径 ...]

DSL（完整说明见 docs/content-format.md）:
  @course ds | 数据结构 | #138a8a | 分类 | 简介
  @course ds                               （单独一行：在另一个文件里续写同一门课）
  @chapter ds1 | 第1章 绪论
  @section 1.1 数据结构的基本概念        （节 id 自动为 ds1s1、ds1s2…）
  ::kp 标题 ★★          知识点：先写「要点」，单独一行 --- 之后写「详解」
  ::choice / ::multi       选择题：选项行 "A. xxx"，答案行 "= B" / "= AC"
  ::tf                     判断题："= 对" / "= 错"
  ::qa                     问答：题目 --- 答案
  ::cloze                  填空：正文里用 {{答案}} 挖空
  ::think                  思考/计算题：">> 步骤"，"= 结论"
  ?? 之后的行都是详细解答
"""
import datetime
import glob
import json
import os
import re
import sys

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
SLIDER_RESERVED = {'x', 'e', 'pi', 'sin', 'cos', 'tan', 'exp', 'ln', 'log', 'log2', 'sqrt', 'abs', 'min', 'max', 'floor', 'ceil'}

def check_rich_text(text, loc, warnings):
    """检查代码块闭合、作图块基本语法、以及公式 $ / $$ 配对。"""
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
                            if m and m.group(1) in SLIDER_RESERVED:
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

def finish(card, ids, where, src_loc=None, warnings=None):
    t = card['t']; lines = card.pop('_lines')
    loc = src_loc or where
    body, opts, ans, expl, steps, second = [], [], None, [], [], []
    mode = 'body'; fence = False
    for ln in lines:
        if ln.strip().startswith('```'): fence = not fence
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
    out = {'id': None, 't': t}
    if card.get('title'): out['title'] = card['title']
    if card.get('imp'): out['imp'] = min(3, card['imp'])
    out['q'] = q
    if t == 'kp':
        if not q: raise ValueError(f'{loc}: 知识点缺要点 {card.get("title")}')
        d = '\n'.join(second).strip()
        if d: out['d'] = d
    elif t in ('choice', 'multi'):
        if len(opts) < 2 or not ans: raise ValueError(f'{loc}: 选择题缺选项或答案: {q[:30]}')
        idx = [ord(c) - 65 for c in ans.upper().replace(' ', '') if 'A' <= c <= 'F']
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
        if '{{' not in q or '}}' not in q: raise ValueError(f'{loc}: 填空缺 {{}}: {q[:30]}')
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
        check_rich_text(out.get('q', ''), loc, warnings)
        if 'd' in out: check_rich_text(out['d'], loc + '(详解)', warnings)
        if 'x' in out: check_rich_text(out['x'], loc + '(解答)', warnings)
        if isinstance(out.get('a'), str): check_rich_text(out['a'], loc + '(答案)', warnings)
        for idx_o, opt in enumerate(out.get('o') or []):
            check_rich_text(opt, f'{loc}(选项{chr(65 + idx_o)})', warnings)
    key = where + t + (card.get('title') or q.split('\n')[0])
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
        course = None; chapter = None; section = None; card = None; ids = None
        card_line = 0
        def close():
            nonlocal card
            if not card: return
            if section is None:
                msg = f'{path}:{card_line}: 卡片出现在 @section 之前'
                card = None
                if collect_errors: errors.append(msg); return
                raise ValueError(msg)
            try:
                it = finish(card, ids, section['id'], f'{path}:{card_line}', warnings if collect_errors else None)
                if section.get('practice') and it['t'] != 'kp': it['pr'] = 1
                section['items'].append(it)
            except ValueError as e:
                if collect_errors: errors.append(str(e))
                else: raise
            card = None
        with open(path, encoding='utf8') as fh:
            for lineno, raw in enumerate(fh, 1):
                ln = raw.rstrip('\n').rstrip()
                if ln.startswith('#!'): continue
                if ln.startswith('@course'):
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
                if ln.startswith('@practice'):
                    close()
                    if section is None:
                        msg = f'{path}:{lineno}: @practice 出现在 @section 之前'
                        if collect_errors: errors.append(msg); continue
                        raise ValueError(msg)
                    section['practice'] = True
                    continue
                if ln.startswith('@chapter'):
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
                if ln.startswith('@section'):
                    close()
                    if chapter is None:
                        msg = f'{path}:{lineno}: @section 出现在 @chapter 之前'
                        if collect_errors: errors.append(msg); continue
                        raise ValueError(msg)
                    section = {'id': f"{chapter['id']}s{len(chapter['sections']) + 1}", 'title': ln[8:].strip(), 'items': [], 'practice': False}
                    chapter['sections'].append(section)
                    continue
                if ln.startswith('::'):
                    close()
                    head = ln[2:].strip()
                    t, _, title = head.partition(' ')
                    if t == 'note': t = 'kp'
                    if t not in TYPES:
                        msg = f'{path}:{lineno}: 未知题型 {t}'
                        if collect_errors: errors.append(msg); continue
                        raise ValueError(msg)
                    imp = title.count('★'); title = title.replace('★', '').strip()
                    card = {'t': t, 'title': title, 'imp': imp, '_lines': []}
                    card_line = lineno
                    continue
                if card is not None:
                    card['_lines'].append(ln)
        close()
    for c in courses.values():
        finalize(c)
    return courses, errors, warnings

def finalize(c):
    for ch in c['chapters']:
        for sec in ch['sections']:
            if not sec.pop('practice', False):
                for it in sec['items']:
                    if it['t'] != 'kp': it['pr'] = 1
    return c

def expand_inputs(args):
    files = []
    for a in args:
        if os.path.isdir(a):
            files.extend(sorted(glob.glob(os.path.join(a, '*.txt'))))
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
    return {'secs': secs, 'kp': len(kps), 'q': len(qs), 'nod': nod, 'empty': empty, 'viz': viz}

def run_check(inputs, strict=False):
    files = expand_inputs(inputs)
    if not files:
        print('没有找到任何 .txt 课程文件', file=sys.stderr)
        return 1
    courses, errors, warnings = parse_files(files, collect_errors=True)
    if not courses and not errors:
        errors.append('未解析出任何 @course 课程')
    for c in courses.values():
        st = course_summary(c)
        print(f"{c['id']} ({c['title']}): {len(c['chapters'])} 章 {st['secs']} 节, 知识点 {st['kp']}（缺详解 {st['nod']}）, 题目 {st['q']}, 图示 {st['viz']}")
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

def run_pack(out_path, inputs, course_id=None):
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
    pack = {
        'format': 'renew-course',
        'v': 1,
        'exportedAt': datetime.datetime.now(datetime.timezone.utc).isoformat().replace('+00:00', 'Z'),
        'course': c,
    }
    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    with open(out_path, 'w', encoding='utf8') as fh:
        json.dump(pack, fh, ensure_ascii=False, separators=(',', ':'))
    st = course_summary(c)
    print(f"pack: {out_path} ({c['id']} · {c['title']}: {len(c['chapters'])} 章 {st['secs']} 节, 知识点 {st['kp']}（缺详解 {st['nod']}）, 题目 {st['q']}, 图示 {st['viz']})")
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
            lines = fh.read().replace('\r', '').split('\n')
        keep = []
        active = False
        for ln in lines:
            if ln.startswith('@course'):
                p = [x.strip() for x in ln[7:].split('|')]
                active = (p[0] == target_id)
                if active:
                    if not seen_header:
                        keep.append(ln)
                        seen_header = True
                continue
            if active:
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

def run_catalog(out_dir, inputs, title='温新课程库'):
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
    now = datetime.datetime.now(datetime.timezone.utc).isoformat().replace('+00:00', 'Z')
    entries = []
    for c in courses.values():
        fname = f"{c['id']}.renew.json"
        pack = {'format': 'renew-course', 'v': 1, 'exportedAt': now, 'course': c}
        with open(os.path.join(out_dir, fname), 'w', encoding='utf8') as fh:
            json.dump(pack, fh, ensure_ascii=False, separators=(',', ':'))
        st = course_summary(c)
        entries.append({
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
        })
    catalog = {'format': 'renew-catalog', 'v': 1, 'title': title, 'updatedAt': now, 'courses': entries}
    with open(os.path.join(out_dir, 'catalog.json'), 'w', encoding='utf8') as fh:
        json.dump(catalog, fh, ensure_ascii=False, indent=2)
    print(f"catalog: {out_dir}/catalog.json ({len(entries)} 门课程)")
    for e in entries:
        print(f"  - {e['file']} ({e['title']} · {e['chapters']} 章 {e['sections']} 节 · {e['items']} 张)")
    if warnings:
        print(f"提示：{len(warnings)} 条警告（运行 --check 查看详情）")
    return 0

if __name__ == '__main__':
    args = sys.argv[1:]
    if args and args[0] == '--check':
        strict = '--strict' in args[1:]
        inputs = [a for a in args[1:] if a != '--strict']
        sys.exit(run_check(inputs, strict=strict))
    if args and args[0] == '--catalog':
        if len(args) < 3:
            print('用法：python3 scripts/build_content.py --catalog 输出目录 [--title 仓库名称] 路径...', file=sys.stderr)
            sys.exit(2)
        out_dir = args[1]
        rest = args[2:]
        title = '温新课程库'
        if len(rest) >= 2 and rest[0] == '--title':
            title = rest[1]
            rest = rest[2:]
        sys.exit(run_catalog(out_dir, rest, title=title))
    if args and args[0] in ('--pack', '--merge'):
        mode = args[0]
        if len(args) < 3:
            print(f'用法：python3 scripts/build_content.py {mode} 输出路径 [--course id] 输入路径...', file=sys.stderr)
            sys.exit(2)
        out_path = args[1]
        rest = args[2:]
        cid = None
        if len(rest) >= 2 and rest[0] == '--course':
            cid = rest[1]
            rest = rest[2:]
        sys.exit(run_pack(out_path, rest, course_id=cid) if mode == '--pack' else run_merge(out_path, rest, course_id=cid))

    out = args[0] if len(args) > 0 else 'build/data'
    dirs = args[1:] or ['content']
    os.makedirs(out, exist_ok=True)
    for old in glob.glob(os.path.join(out, '*.json')):
        os.remove(old)
    files = expand_inputs(dirs)
    courses, _, _ = parse_files(files, collect_errors=False)
    index = []
    for c in courses.values():
        with open(os.path.join(out, c['id'] + '.json'), 'w', encoding='utf8') as fh:
            json.dump(c, fh, ensure_ascii=False, separators=(',', ':'))
        st = course_summary(c)
        index.append({'id': c['id'], 'title': c['title'], 'cat': c['cat'], 'color': c['color']})
        print(f"{c['id']}: {len(c['chapters'])} 章 {st['secs']} 节, 知识点 {st['kp']}（缺详解 {st['nod']}）, 题目 {st['q']}" + (f", 空节 {st['empty']}" if st['empty'] else ''))
    # 课程顺序 = 源文件中首次出现的顺序（文件名排序），可用文件名前缀数字控制
    with open(os.path.join(out, 'index.json'), 'w', encoding='utf8') as fh:
        json.dump({'version': 2, 'courses': index}, fh, ensure_ascii=False)
