import { vi } from 'vitest';

// Stubs URL.createObjectURL to record every Blob handed to it and read the most
// recent one as text into `payload`. Also silences anchor clicks, which jsdom
// would otherwise treat as navigation. Call restore() in afterEach/finally.
export function captureDownloads() {
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;
  const capture = { blobs: [], payload: null, clickSpy: null };

  URL.createObjectURL = (blob) => {
    const readIndex = capture.blobs.push(blob);
    const reader = new FileReader();
    reader.onload = () => {
      if (readIndex === capture.blobs.length) capture.payload = reader.result;
    };
    reader.readAsText(blob);
    return `blob:mock-${capture.blobs.length}`;
  };
  URL.revokeObjectURL = () => {};
  capture.clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

  capture.restore = () => {
    capture.clickSpy.mockRestore();
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  };
  return capture;
}
