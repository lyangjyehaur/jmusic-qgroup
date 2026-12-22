import { brotliDecompressSync, inflateSync } from 'node:zlib';

export function livePacket(operation: number, body: string, version = 1) {
  const bytes = Buffer.from(body), header = Buffer.alloc(16);
  header.writeUInt32BE(16 + bytes.length); header.writeUInt16BE(16, 4); header.writeUInt16BE(version, 6);
  header.writeUInt32BE(operation, 8); header.writeUInt32BE(1, 12);
  return Buffer.concat([header, bytes]);
}
export type LiveMessage = { operation: number; body: unknown };
/** Limits apply across the entire compressed envelope, including nested packets. */
export function liveMessages(input: Uint8Array): LiveMessage[] {
  const out: LiveMessage[] = []; let expanded = 0, packets = 0;
  function read(bytes: Buffer, depth: number) {
    expanded += bytes.length;
    if (depth > 3 || expanded > 4 * 1024 * 1024) throw Error('Live packet capacity exceeded');
    for (let offset = 0; offset < bytes.length;) {
      if (++packets > 512 || bytes.length - offset < 16) throw Error('Invalid live packet');
      const size = bytes.readUInt32BE(offset), header = bytes.readUInt16BE(offset + 4), version = bytes.readUInt16BE(offset + 6), operation = bytes.readUInt32BE(offset + 8);
      if (header !== 16 || size < header || size > bytes.length - offset) throw Error('Invalid live packet length');
      const body = bytes.subarray(offset + header, offset + size); offset += size;
      if (version === 2 || version === 3) {
        if (operation !== 5) throw Error('Invalid compressed operation');
        read((version === 2 ? inflateSync : brotliDecompressSync)(body, { maxOutputLength: 4 * 1024 * 1024 - expanded }), depth + 1);
      } else if (version === 0 || version === 1) {
        if (operation === 5 || operation === 8) out.push({ operation, body: JSON.parse(body.toString('utf8')) });
        else if (operation === 3) out.push({ operation, body: null });
      } else throw Error('Unsupported live protocol');
    }
  }
  read(Buffer.from(input), 0); return out;
}
