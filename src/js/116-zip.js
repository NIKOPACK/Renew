/* ============ 零依赖 ZIP 打包与解包（STORE + DEFLATE，UTF-8 文件名） ============ */
const ZIP_MAX_FILES = 500;
const ZIP_MAX_FILE_BYTES = 20 * 1024 * 1024;
const ZIP_MAX_TOTAL_BYTES = 100 * 1024 * 1024;

const CRC32_TAB = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(u8) {
  let c = 0xffffffff;
  for (let i = 0; i < u8.length; i++) c = CRC32_TAB[(c ^ u8[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

async function runStreamCodec(stream, u8, maxOut = 0) {
  const writer = stream.writable.getWriter();
  const writeP = writer.write(u8).then(() => writer.close());
  const reader = stream.readable.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value && value.length) {
      total += value.length;
      if (maxOut && total > maxOut) throw new Error('压缩包内单个文件过大');
      chunks.push(value);
    }
  }
  await writeP;
  const out = new Uint8Array(total);
  let off = 0;
  for (const ch of chunks) { out.set(ch, off); off += ch.length; }
  return out;
}

async function deflateRaw(u8) {
  if (typeof CompressionStream !== 'function' || u8.length < 64) return { method: 0, data: u8 };
  try {
    const out = await runStreamCodec(new CompressionStream('deflate-raw'), u8);
    if (out.length < u8.length) return { method: 8, data: out };
  } catch {}
  return { method: 0, data: u8 };
}

async function inflateRaw(u8, maxOut = ZIP_MAX_FILE_BYTES) {
  if (typeof DecompressionStream !== 'function') throw new Error('当前运行环境不支持解压 DEFLATE 压缩包');
  return runStreamCodec(new DecompressionStream('deflate-raw'), u8, maxOut);
}

const zipToU8 = buf => buf instanceof Uint8Array ? buf : ArrayBuffer.isView(buf) ? new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength) : new Uint8Array(buf);

const Zip = {
  isZip(buf) {
    if (!buf) return false;
    const u8 = zipToU8(buf);
    return u8.length >= 4 && u8[0] === 0x50 && u8[1] === 0x4b && ((u8[2] === 3 && u8[3] === 4) || (u8[2] === 5 && u8[3] === 6));
  },

  /** @param {{ name: string, data: Uint8Array | string, store?: boolean }[]} entries @returns {Promise<Blob>} */
  async pack(entries) {
    const enc = new TextEncoder();
    const locals = [], cds = [];
    let offset = 0, cdSize = 0;
    for (const ent of entries) {
      const name = String(ent.name || '').replace(/\\/g, '/').replace(/^\/+/, '');
      if (!name) continue;
      const nameBytes = enc.encode(name);
      const raw = typeof ent.data === 'string' ? enc.encode(ent.data) : zipToU8(ent.data);
      const crc = crc32(raw);
      const { method, data } = ent.store ? { method: 0, data: raw } : await deflateRaw(raw);

      const lh = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(lh.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true); // UTF-8
      lv.setUint16(8, method, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, data.length, true);
      lv.setUint32(22, raw.length, true);
      lv.setUint16(26, nameBytes.length, true);
      lh.set(nameBytes, 30);
      locals.push(lh, data);

      const cd = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(cd.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, method, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, data.length, true);
      cv.setUint32(24, raw.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint32(42, offset, true);
      cd.set(nameBytes, 46);
      cds.push(cd);

      offset += lh.length + data.length;
      cdSize += cd.length;
    }

    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, cds.length, true);
    ev.setUint16(10, cds.length, true);
    ev.setUint32(12, cdSize, true);
    ev.setUint32(16, offset, true);

    return new Blob([...locals, ...cds, eocd], { type: 'application/zip' });
  },

  /** @param {ArrayBuffer | Uint8Array} buffer @returns {Promise<Map<string, Uint8Array>>} */
  async unpack(buffer) {
    const u8 = zipToU8(buffer);
    const len = u8.length;
    if (len < 22) throw new Error('压缩包文件不完整');
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let eocd = -1;
    const minPos = Math.max(0, len - 65557);
    for (let i = len - 22; i >= minPos; i--) {
      if (u8[i] === 0x50 && u8[i + 1] === 0x4b && u8[i + 2] === 0x05 && u8[i + 3] === 0x06) {
        const cLen = dv.getUint16(i + 20, true);
        if (i + 22 + cLen === len) { eocd = i; break; }
      }
    }
    if (eocd < 0) throw new Error('无效的 ZIP 压缩包（找不到目录尾）');
    const totalEntries = dv.getUint16(eocd + 10, true);
    const cdSize = dv.getUint32(eocd + 12, true);
    const cdOffset = dv.getUint32(eocd + 16, true);
    if (totalEntries > ZIP_MAX_FILES) throw new Error(`压缩包内文件过多（最多 ${ZIP_MAX_FILES} 个）`);
    if (cdOffset + cdSize > eocd) throw new Error('压缩包目录区损坏');

    const dec = new TextDecoder('utf-8');
    /** @type {Map<string, Uint8Array>} */
    const out = new Map();
    let ptr = cdOffset, totalBytes = 0;

    for (let idx = 0; idx < totalEntries; idx++) {
      if (ptr + 46 > cdOffset + cdSize || dv.getUint32(ptr, true) !== 0x02014b50) {
        throw new Error('压缩包目录项损坏');
      }
      const method = dv.getUint16(ptr + 10, true);
      const expectedCrc = dv.getUint32(ptr + 16, true);
      const compSize = dv.getUint32(ptr + 20, true);
      const uncompSize = dv.getUint32(ptr + 24, true);
      const nameLen = dv.getUint16(ptr + 28, true);
      const extraLen = dv.getUint16(ptr + 30, true);
      const commentLen = dv.getUint16(ptr + 32, true);
      const localOff = dv.getUint32(ptr + 42, true);
      const rawName = dec.decode(u8.subarray(ptr + 46, ptr + 46 + nameLen));
      ptr += 46 + nameLen + extraLen + commentLen;

      const name = rawName.replace(/\\/g, '/').replace(/^(?:\.\/)+/, '');
      const base = name.split('/').pop() || '';
      if (!name || name.endsWith('/') || name.startsWith('__MACOSX/') || base === '.DS_Store' || base.startsWith('._')) continue;
      if (name.startsWith('/') || /(?:^|\/)\.\.(?:\/|$)/.test(name)) throw new Error('压缩包包含不安全的路径');
      if (uncompSize > ZIP_MAX_FILE_BYTES) throw new Error(`文件「${name}」超过 20 MB 上限`);
      if (localOff + 30 > cdOffset || dv.getUint32(localOff, true) !== 0x04034b50) throw new Error('压缩包文件头损坏');

      const lNameLen = dv.getUint16(localOff + 26, true);
      const lExtraLen = dv.getUint16(localOff + 28, true);
      const dataStart = localOff + 30 + lNameLen + lExtraLen;
      if (dataStart + compSize > cdOffset) throw new Error(`文件「${name}」数据区越界`);

      const compData = u8.subarray(dataStart, dataStart + compSize);
      let fileBytes;
      if (method === 0) fileBytes = compData.slice();
      else if (method === 8) fileBytes = await inflateRaw(compData, ZIP_MAX_FILE_BYTES);
      else throw new Error(`不支持的压缩方式 (${method})：${name}`);

      totalBytes += fileBytes.length;
      if (totalBytes > ZIP_MAX_TOTAL_BYTES) throw new Error('压缩包解压后总大小超过 100 MB 上限');
      if (crc32(fileBytes) !== expectedCrc) throw new Error(`文件「${name}」CRC 校验失败，压缩包可能已损坏`);

      out.set(name, fileBytes);
    }
    return out;
  }
};
