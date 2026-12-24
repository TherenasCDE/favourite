// Минимальное чтение ZIP (docx — это zip) на встроенном DecompressionStream.
export function openZip(buf) {
  const v = new DataView(buf), u8 = new Uint8Array(buf);
  let e = buf.byteLength - 22;
  const stop = Math.max(0, e - 65535);
  while (e >= stop && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < stop) throw new Error('Файл повреждён: это не архив docx');

  const files = new Map();
  let p = v.getUint32(e + 16, true);
  for (let n = v.getUint16(e + 10, true); n > 0; n--) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    const nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true);
    const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nl)).replace(/\\/g, '/');
    files.set(name, { method: v.getUint16(p + 10, true), size: v.getUint32(p + 20, true), at: v.getUint32(p + 42, true) });
    p += 46 + nl + xl + cl;
  }

  async function bytes(name) {
    const f = files.get(name);
    if (!f) return null;
    const s = f.at + 30 + v.getUint16(f.at + 26, true) + v.getUint16(f.at + 28, true);
    const raw = u8.subarray(s, s + f.size);
    if (f.method === 0) return raw;
    if (f.method !== 8) throw new Error('Неизвестное сжатие внутри файла');
    if (typeof DecompressionStream === 'undefined') throw new Error('Для файлов Word нужна iOS 16.4 или новее');
    const out = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(out).arrayBuffer());
  }

  async function xml(name) {
    const b = await bytes(name);
    if (!b) return null;
    const enc = b[0] === 0xff && b[1] === 0xfe ? 'utf-16le' : 'utf-8';
    const d = new DOMParser().parseFromString(new TextDecoder(enc).decode(b), 'application/xml');
    if (d.querySelector('parsererror')) throw new Error('Файл повреждён: не читается содержимое');
    return d;
  }

  return { has: n => files.has(n), bytes, xml };
}
