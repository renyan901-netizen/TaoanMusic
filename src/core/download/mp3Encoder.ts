import { Mp3Encoder } from '@breezystack/lamejs';

const toInt16 = (sample: number): number => {
  const clipped = Math.max(-1, Math.min(1, sample));
  return clipped < 0 ? Math.round(clipped * 0x8000) : Math.round(clipped * 0x7fff);
};

const yieldToMainThread = (): Promise<void> =>
  new Promise((resolve) => globalThis.setTimeout(resolve, 0));

/**
 * Encodes a WebAudio AudioBuffer into a standard MPEG-1 Layer III (MP3) Blob.
 * Yields to the main thread every 64 frames so mobile WebView UI stays smooth.
 */
export const encodeAudioBufferToMp3 = async (
  audio: AudioBuffer,
  kbps = 192,
  onProgress?: (ratio: number) => void
): Promise<Blob> => {
  const channels = Math.min(audio.numberOfChannels, 2);
  if (channels < 1) throw new Error('音频解码未返回声道数据');

  const encoder = new Mp3Encoder(channels, audio.sampleRate, kbps);
  const left = audio.getChannelData(0);
  const right = channels === 2 ? audio.getChannelData(1) : left;
  const chunks: ArrayBuffer[] = [];

  const appendChunk = (chunk: Uint8Array): void => {
    if (chunk.length === 0) return;
    const copy = new Uint8Array(chunk.length);
    copy.set(chunk);
    chunks.push(copy.buffer);
  };

  const frameSize = 1152;
  const framesPerYield = 64;

  for (let offset = 0; offset < audio.length; offset += frameSize) {
    const end = Math.min(offset + frameSize, audio.length);
    const leftFrame = new Int16Array(end - offset);
    const rightFrame = channels === 2 ? new Int16Array(end - offset) : leftFrame;
    for (let index = offset; index < end; index += 1) {
      const frameIndex = index - offset;
      leftFrame[frameIndex] = toInt16(left[index] ?? 0);
      if (channels === 2) rightFrame[frameIndex] = toInt16(right[index] ?? 0);
    }
    const encoded = encoder.encodeBuffer(leftFrame, rightFrame);
    appendChunk(encoded);
    if (offset > 0 && offset % (frameSize * framesPerYield) === 0) {
      onProgress?.(Math.min(1, end / Math.max(1, audio.length)));
      await yieldToMainThread();
    }
  }

  appendChunk(encoder.flush());
  onProgress?.(1);
  return new Blob(chunks, { type: 'audio/mpeg' });
};
