import { useSourceStore } from '../store/useSourceStore';
import type { LxSourceScript } from '../types/source';

export interface ExtractedJsEntry {
  fileName: string;
  code: string;
}

export interface BatchSourceImportResult {
  totalJs: number;
  imported: number;
  updated: number;
  failed: number;
  firstActivatedName?: string;
}

export interface BatchImportProgress {
  stage: 'reading' | 'extracting' | 'importing';
  done: number;
  total: number;
  label?: string;
}

async function inflateDeflateRaw(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('当前系统内核不支持 ZIP 解压流，请直接选择 .js 文件导入');
  }
  // IMPORTANT: Pipe via Blob -> stream -> DecompressionStream -> Response.arrayBuffer()
  // so readable & writable pump CONCURRENTLY (avoids TransformStream backpressure deadlock on >64KB files!).
  const copy = new Uint8Array(compressed.byteLength);
  copy.set(compressed);
  const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const ab = await new Response(stream).arrayBuffer();
  return new Uint8Array(ab);
}

function isZipMagic(bytes: Uint8Array): boolean {
  return (
    bytes.byteLength >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07) &&
    (bytes[3] === 0x04 || bytes[3] === 0x06 || bytes[3] === 0x08)
  );
}

function parseLxHeaderMeta(code: string, fallbackName: string) {
  const header = code.slice(0, 2000);
  const pick = (tag: string) => {
    const m = header.match(new RegExp(`@${tag}\\s+([^\\r\\n*]+)`, 'i'));
    return m ? m[1].trim() : '';
  };
  const name = pick('name') || fallbackName || '自定义音源';
  const version = pick('version') || 'v1.0.0';
  const author = pick('author') || 'Community';
  const description = pick('description') || '自定义导入 LX 音源脚本';
  return { name, version, author, description };
}

/**
 * Zero-dependency ZIP Central Directory extractor for `.js` LX custom source scripts.
 * Supports Store (method 0) and Deflate (method 8), nested folders, and skips macOS junk files.
 */
export async function extractJsFilesFromZip(
  buffer: ArrayBuffer,
  onProgress?: (p: BatchImportProgress) => void
): Promise<ExtractedJsEntry[]> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);

  if (bytes.byteLength < 22) {
    throw new Error('压缩包文件无效或已损坏');
  }

  // Locate End of Central Directory (EOCD) signature: 0x06054b50
  const minPos = Math.max(0, bytes.byteLength - 65557);
  let eocdOffset = -1;
  for (let i = bytes.byteLength - 22; i >= minPos; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('未识别到标准 ZIP 压缩包格式');
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const centralDirOffset = view.getUint32(eocdOffset + 16, true);
  const decoder = new TextDecoder('utf-8', { fatal: false });
  const results: ExtractedJsEntry[] = [];

  let cursor = centralDirOffset;
  for (let i = 0; i < totalEntries; i += 1) {
    if (cursor + 46 > bytes.byteLength || view.getUint32(cursor, true) !== 0x02014b50) {
      break;
    }
    const compressionMethod = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const localHeaderOffset = view.getUint32(cursor + 42, true);

    const rawName = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLen));
    cursor += 46 + nameLen + extraLen + commentLen;

    const normalized = rawName.replace(/\\/g, '/');
    const baseName = normalized.split('/').pop() || '';
    if (
      normalized.endsWith('/') ||
      normalized.includes('__MACOSX/') ||
      baseName.startsWith('.') ||
      !/\.js$/i.test(baseName)
    ) {
      continue;
    }

    onProgress?.({
      stage: 'extracting',
      done: i + 1,
      total: totalEntries,
      label: baseName,
    });

    if (localHeaderOffset + 30 > bytes.byteLength || view.getUint32(localHeaderOffset, true) !== 0x04034b50) {
      continue;
    }
    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > bytes.byteLength) continue;

    const slice = bytes.subarray(dataStart, dataEnd);
    let plainBytes: Uint8Array;
    if (compressionMethod === 0) {
      plainBytes = slice;
    } else if (compressionMethod === 8) {
      plainBytes = await inflateDeflateRaw(slice);
    } else {
      continue;
    }

    const code = decoder.decode(plainBytes).trim();
    if (code.length >= 20) {
      results.push({
        fileName: baseName.replace(/\.js$/i, ''),
        code,
      });
    }
  }

  return results;
}

/**
 * Batch-imports one or more `.zip` archives and/or `.js` source files into `useSourceStore`.
 * Detects ZIP both by extension and PK magic bytes (works with Android content:// pickers).
 * Parses metadata instantly without blocking on 27 sequential network sandboxes!
 */
export async function importLxSourcesFromFiles(
  files: FileList | File[],
  onProgress?: (p: BatchImportProgress) => void
): Promise<BatchSourceImportResult> {
  const entries: ExtractedJsEntry[] = [];
  const fileArr = Array.from(files);

  onProgress?.({ stage: 'reading', done: 0, total: fileArr.length, label: '正在读取文件...' });

  for (let fi = 0; fi < fileArr.length; fi += 1) {
    const file = fileArr[fi];
    const buf = await file.arrayBuffer();
    const head = new Uint8Array(buf, 0, Math.min(8, buf.byteLength));
    const lower = (file.name || '').toLowerCase();

    if (lower.endsWith('.zip') || isZipMagic(head)) {
      const extracted = await extractJsFilesFromZip(buf, onProgress);
      entries.push(...extracted);
    } else {
      const text = new TextDecoder('utf-8', { fatal: false }).decode(buf).trim();
      if (text.length >= 20) {
        entries.push({
          fileName: (file.name || `source_${fi + 1}`).replace(/\.js$/i, ''),
          code: text,
        });
      }
    }
  }

  let imported = 0;
  let updated = 0;
  let failed = 0;
  let firstActivatedName: string | undefined;

  const total = entries.length;
  const now = Date.now();
  for (let i = 0; i < total; i += 1) {
    const item = entries[i];
    try {
      const meta = parseLxHeaderMeta(item.code, item.fileName);
      const script: LxSourceScript = {
        id: `lx_zip_${now}_${i}_${Math.random().toString(36).slice(2, 6)}`,
        name: meta.name,
        shortName: meta.name.slice(0, 6),
        version: meta.version,
        author: meta.author,
        description: meta.description,
        code: item.code,
        platforms: ['WY', 'TX', 'KG', 'KW', 'MG'],
        maxQuality: 'Hi-Res',
        ping: 45,
        active: false,
        inited: true,
        importedAt: now - i,
      };

      const store = useSourceStore.getState();
      const existing = store.lxSources.find(
        (s) => s.name.trim().toLowerCase() === script.name.trim().toLowerCase()
      );
      if (existing) {
        store.updateLxSource(existing.id, {
          version: script.version,
          author: script.author,
          description: script.description,
          code: script.code,
          platforms: script.platforms,
          maxQuality: script.maxQuality,
          inited: true,
          error: undefined,
        });
        updated += 1;
      } else {
        const hadAnyActive = store.lxSources.some((s) => s.active);
        store.addLxSource({
          ...script,
          active: !hadAnyActive && imported === 0,
        });
        if (!hadAnyActive && !firstActivatedName) {
          firstActivatedName = script.name;
        }
        imported += 1;
      }

      onProgress?.({
        stage: 'importing',
        done: i + 1,
        total,
        label: script.name,
      });
    } catch {
      failed += 1;
    }

    // Yield every 4 items so the UI progress bar paints smoothly
    if ((i + 1) % 4 === 0) {
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  return {
    totalJs: total,
    imported,
    updated,
    failed,
    firstActivatedName,
  };
}
