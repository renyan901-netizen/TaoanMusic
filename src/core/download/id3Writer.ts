/**
 * Minimal, zero-dependency ID3v2.3 writer for MP3 files.
 * Embeds UTF-16LE (with BOM) TIT2 (Title), TPE1 (Artist), TALB (Album),
 * and APIC (Front Cover artwork) so Android/iOS system players & car stereos display full metadata.
 */

function encodeUtf16LeWithBom(str: string): Uint8Array {
  const out = new Uint8Array(2 + str.length * 2);
  out[0] = 0xff;
  out[1] = 0xfe;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    out[2 + i * 2] = code & 0xff;
    out[2 + i * 2 + 1] = (code >> 8) & 0xff;
  }
  return out;
}

function encodeAscii(str: string): Uint8Array {
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) {
    out[i] = str.charCodeAt(i) & 0x7f;
  }
  return out;
}

function writeUint32BE(buf: Uint8Array, offset: number, val: number) {
  buf[offset] = (val >>> 24) & 0xff;
  buf[offset + 1] = (val >>> 16) & 0xff;
  buf[offset + 2] = (val >>> 8) & 0xff;
  buf[offset + 3] = val & 0xff;
}

function writeSyncSafe32(buf: Uint8Array, offset: number, val: number) {
  buf[offset] = (val >>> 21) & 0x7f;
  buf[offset + 1] = (val >>> 14) & 0x7f;
  buf[offset + 2] = (val >>> 7) & 0x7f;
  buf[offset + 3] = val & 0x7f;
}

function buildFrame(frameId: string, body: Uint8Array): Uint8Array {
  const frame = new Uint8Array(10 + body.length);
  frame.set(encodeAscii(frameId.slice(0, 4)), 0);
  writeUint32BE(frame, 4, body.length);
  // flags = 0x0000
  frame.set(body, 10);
  return frame;
}

function buildTextFrame(frameId: string, text: string): Uint8Array {
  const encoded = encodeUtf16LeWithBom(text);
  const body = new Uint8Array(1 + encoded.length);
  body[0] = 0x01; // UTF-16 with BOM
  body.set(encoded, 1);
  return buildFrame(frameId, body);
}

function buildApicFrame(imageBytes: Uint8Array, mime = 'image/jpeg'): Uint8Array {
  const mimeBytes = encodeAscii(mime);
  // [encoding: 0x00 Latin-1] [mime] [0x00] [picType: 0x03 Front Cover] [desc: 0x00] [imageData]
  const body = new Uint8Array(1 + mimeBytes.length + 1 + 1 + 1 + imageBytes.length);
  let pos = 0;
  body[pos++] = 0x00;
  body.set(mimeBytes, pos);
  pos += mimeBytes.length;
  body[pos++] = 0x00;
  body[pos++] = 0x03; // Cover (front)
  body[pos++] = 0x00; // Empty description
  body.set(imageBytes, pos);
  return buildFrame('APIC', body);
}

function detectExistingId3v2Size(bytes: Uint8Array): number {
  if (bytes.length < 10) return 0;
  if (bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) return 0; // "ID3"
  const size =
    ((bytes[6] & 0x7f) << 21) |
    ((bytes[7] & 0x7f) << 14) |
    ((bytes[8] & 0x7f) << 7) |
    (bytes[9] & 0x7f);
  const hasFooter = (bytes[5] & 0x10) !== 0;
  const total = 10 + size + (hasFooter ? 10 : 0);
  return total < bytes.length ? total : 0;
}

function existingTagHasApic(bytes: Uint8Array, tagEnd: number): boolean {
  if (tagEnd < 20) return false;
  // Quick scan inside existing ID3 header for ASCII "APIC"
  const limit = Math.min(tagEnd - 4, 8192);
  for (let i = 10; i < limit; i++) {
    if (
      bytes[i] === 0x41 && // A
      bytes[i + 1] === 0x50 && // P
      bytes[i + 2] === 0x49 && // I
      bytes[i + 3] === 0x43 // C
    ) {
      return true;
    }
  }
  return false;
}

export function embedId3v2Tags(
  mp3Buffer: ArrayBuffer,
  meta: {
    title: string;
    artist: string;
    album?: string;
    coverBytes?: Uint8Array;
    coverMime?: string;
  }
): ArrayBuffer {
  const src = new Uint8Array(mp3Buffer);
  const existingSize = detectExistingId3v2Size(src);

  // If the MP3 already has an embedded APIC cover and we didn't re-encode, keep it intact
  if (existingSize > 0 && existingTagHasApic(src, existingSize)) {
    return mp3Buffer;
  }

  const frames: Uint8Array[] = [];
  if (meta.title) frames.push(buildTextFrame('TIT2', meta.title));
  if (meta.artist) frames.push(buildTextFrame('TPE1', meta.artist));
  if (meta.album) frames.push(buildTextFrame('TALB', meta.album));
  if (meta.coverBytes && meta.coverBytes.length > 100) {
    frames.push(buildApicFrame(meta.coverBytes, meta.coverMime || 'image/jpeg'));
  }
  if (!frames.length) return mp3Buffer;

  const framesLen = frames.reduce((sum, f) => sum + f.length, 0);
  const audioPayload = existingSize > 0 ? src.subarray(existingSize) : src;
  const out = new Uint8Array(10 + framesLen + audioPayload.length);

  // ID3v2.3 Header
  out[0] = 0x49; // 'I'
  out[1] = 0x44; // 'D'
  out[2] = 0x33; // '3'
  out[3] = 0x03; // version 2.3
  out[4] = 0x00; // revision 0
  out[5] = 0x00; // flags
  writeSyncSafe32(out, 6, framesLen);

  let offset = 10;
  for (const f of frames) {
    out.set(f, offset);
    offset += f.length;
  }
  out.set(audioPayload, offset);
  return out.buffer;
}
