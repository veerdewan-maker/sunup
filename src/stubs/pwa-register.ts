// Used by the Claude app build, which has no service worker.
export function registerSW(_o?: unknown) {
  return () => Promise.resolve();
}
