// Minimal browser shim for @applemusic-like-lyrics/ttml & @xmldom/xmldom
export class TTMLParser {
  parse(_raw: string) {
    return { lyricLines: [] as any[], metadata: [] as any[] };
  }
}
export function parseTTML(_raw: string) {
  return { lyricLines: [] as any[], metadata: [] as any[] };
}
export function exportTTMLText(_data: unknown) {
  return '';
}
export const DOMParser =
  typeof globalThis !== 'undefined' && typeof globalThis.DOMParser !== 'undefined'
    ? globalThis.DOMParser
    : class FallbackDOMParser {
        parseFromString(_str: string) {
          return null;
        }
      };
export default { TTMLParser, parseTTML, exportTTMLText, DOMParser };
