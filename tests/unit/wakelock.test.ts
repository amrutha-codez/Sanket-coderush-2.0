import { afterEach, describe, expect, it, vi } from "vitest";
import { keepScreenOn } from "@/lib/alert/wakelock";

function stubBrowser(withWakeLock: boolean) {
  const release = vi.fn(async () => {});
  const request = vi.fn(async () => ({ release }));
  const listeners = new Map<string, () => void>();
  const doc = {
    visibilityState: "visible",
    addEventListener: vi.fn((type: string, fn: () => void) => listeners.set(type, fn)),
    removeEventListener: vi.fn((type: string) => listeners.delete(type)),
  };
  vi.stubGlobal("navigator", withWakeLock ? { wakeLock: { request } } : {});
  vi.stubGlobal("document", doc);
  return { request, release, listeners };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("keepScreenOn", () => {
  it("T4.3 acquires the wake lock on start and releases it on stop", async () => {
    const { request, release, listeners } = stubBrowser(true);
    const stop = await keepScreenOn();
    expect(request).toHaveBeenCalledWith("screen");

    listeners.get("visibilitychange")?.();
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(2));

    await stop();
    expect(release).toHaveBeenCalledOnce();
    expect(listeners.has("visibilitychange")).toBe(false);
  });

  it("does nothing where the Wake Lock API is missing", async () => {
    stubBrowser(false);
    const stop = await keepScreenOn();
    await expect(stop()).resolves.toBeUndefined();
  });

  it("keeps going if the lock is refused", async () => {
    const { request } = stubBrowser(true);
    request.mockRejectedValueOnce(new DOMException("refused", "NotAllowedError"));
    const stop = await keepScreenOn();
    await expect(stop()).resolves.toBeUndefined();
  });
});
