import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { load } from './load.mjs';

const g = load(['116-zip.js'], {
  TextEncoder,
  TextDecoder,
  Blob,
  CompressionStream,
  DecompressionStream,
});

test('Zip.pack / Zip.unpack：支持 UTF-8 中文路径、STORE 与 DEFLATE 往返', async () => {
  const txt = '这是一段足够长的测试文本，用来触发 DEFLATE 压缩：' + '温新课程包 '.repeat(40);
  const bin = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4, 5]);
  const blob = await g.Zip.pack([
    { name: 'course.md', data: txt },
    { name: 'assets/中文图.png', data: bin, store: true },
  ]);
  const buf = await blob.arrayBuffer();
  assert.equal(g.Zip.isZip(buf), true);
  const files = await g.Zip.unpack(buf);
  assert.equal(files.size, 2);
  assert.equal(new TextDecoder().decode(files.get('course.md')), txt);
  assert.deepEqual([...files.get('assets/中文图.png')], [...bin]);
});

test('Zip：与 Python zipfile 双向互解并拦截危险路径与 __MACOSX', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'renew-zip-'));
  try {
    const pyZip = path.join(dir, 'from-py.zip');
    execFileSync('python3', ['-c', `
import zipfile, sys
with zipfile.ZipFile(sys.argv[1], 'w') as zf:
    zf.writestr('course.md', ('hello 温新 ' * 20).encode('utf8'), compress_type=zipfile.ZIP_DEFLATED)
    zf.writestr('__MACOSX/._course.md', b'junk')
    zf.writestr('assets/a.png', b'PNGDATA', compress_type=zipfile.ZIP_STORED)
`, pyZip]);
    const files = await g.Zip.unpack(fs.readFileSync(pyZip));
    assert.equal(files.has('__MACOSX/._course.md'), false);
    assert.equal(new TextDecoder().decode(files.get('course.md')), 'hello 温新 '.repeat(20));
    assert.deepEqual([...files.get('assets/a.png')], [...Buffer.from('PNGDATA')]);

    // JS 打包交由 Python zipfile 读取验证
    const jsBlob = await g.Zip.pack([
      { name: '目录/说明.md', data: '内容 '.repeat(40) },
      { name: 'assets/pic.jpg', data: new Uint8Array([255, 216, 255, 217]), store: true },
    ]);
    const jsZip = path.join(dir, 'from-js.zip');
    fs.writeFileSync(jsZip, Buffer.from(await jsBlob.arrayBuffer()));
    const pyOut = execFileSync('python3', ['-c', `
import zipfile, sys
with zipfile.ZipFile(sys.argv[1], 'r') as zf:
    assert zf.testzip() is None
    assert zf.read('目录/说明.md').decode('utf8') == '内容 ' * 40
    assert zf.read('assets/pic.jpg') == b'\\xff\\xd8\\xff\\xd9'
print('OK')
`, jsZip], { encoding: 'utf8' });
    assert.equal(pyOut.trim(), 'OK');

    // 路径穿越拦截
    const evilZip = path.join(dir, 'evil.zip');
    execFileSync('python3', ['-c', `
import zipfile, sys
with zipfile.ZipFile(sys.argv[1], 'w') as zf:
    zf.writestr('../evil.txt', b'bad')
`, evilZip]);
    await assert.rejects(() => g.Zip.unpack(fs.readFileSync(evilZip)), /不安全的路径/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
