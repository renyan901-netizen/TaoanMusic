import { md5Hex } from '../../core/crypto/wyCrypto';
export default function md5(input: string): string {
  return md5Hex(String(input ?? ''));
}
