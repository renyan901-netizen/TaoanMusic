// Minimal browser shim for @folia/folium-source-kit
export const PERSONAL_FM_MODE_INFO: any[] = [];
export function isLoginRequestTimeout(_err: unknown): boolean {
  return false;
}
export function krcDecrypt(bytes: Uint8Array): Uint8Array {
  return bytes;
}
export function codeText(code: unknown): string {
  return String(code ?? '');
}
export function errorFields(err: unknown): Record<string, unknown> {
  return err && typeof err === 'object' ? (err as Record<string, unknown>) : {};
}
export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err ?? '');
}
export function getErrorMessage(err: unknown): string {
  return errorMessage(err);
}
export function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === 'AbortError';
}
export default {};
