// Keeps the screen on while listening. Browsers drop the lock when the tab is
// hidden, so it is requested again when the page becomes visible.
// Returns a function that releases it.
export async function keepScreenOn(): Promise<() => Promise<void>> {
  if (!("wakeLock" in navigator)) return async () => {};

  let sentinel: WakeLockSentinel | null = null;
  const acquire = async () => {
    try {
      sentinel = await navigator.wakeLock.request("screen");
    } catch {
      // Refused (e.g. battery saver). Listening still works; the screen may sleep.
      sentinel = null;
    }
  };
  const onVisibility = () => {
    if (document.visibilityState === "visible") void acquire();
  };

  await acquire();
  document.addEventListener("visibilitychange", onVisibility);

  return async () => {
    document.removeEventListener("visibilitychange", onVisibility);
    await sentinel?.release();
    sentinel = null;
  };
}
