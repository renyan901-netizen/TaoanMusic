export async function parseBlob(_blob: Blob) {
  return { common: {}, format: {} };
}
export async function parseBuffer(_buf: Uint8Array) {
  return { common: {}, format: {} };
}
export default { parseBlob, parseBuffer };
