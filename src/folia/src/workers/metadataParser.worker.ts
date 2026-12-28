self.onmessage = (e: MessageEvent<{ id?: number }>) => {
  self.postMessage({ id: e.data?.id, error: 'disabled on mobile' });
};
export {};
