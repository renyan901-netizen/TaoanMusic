// Mobile stub: Electron WGSL neural-network worker is disabled on Capacitor mobile builds.
self.onmessage = (e: MessageEvent<{ id?: number }>) => {
  self.postMessage({ id: e.data?.id, error: 'WebGPU AI models unavailable on mobile' });
};
export {};
