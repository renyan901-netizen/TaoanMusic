declare module '@folia-runtime/i18n/config' {}

declare module '@folia-runtime/components/visualizer/VisualizerRenderer' {
  import type React from 'react';
  const VisualizerRenderer: React.ComponentType<any>;
  export default VisualizerRenderer;
}

declare module '@folia-runtime/stores/motionSignals' {
  import type { MotionValue } from 'framer-motion';
  export const currentTime: MotionValue<number>;
  export const lyricCurrentTime: MotionValue<number>;
  export const audioPower: MotionValue<number>;
  export const audioBands: {
    bass: MotionValue<number>;
    lowMid: MotionValue<number>;
    mid: MotionValue<number>;
    vocal: MotionValue<number>;
    treble: MotionValue<number>;
    spectrum: MotionValue<Uint8Array<ArrayBuffer>>;
  };
}
