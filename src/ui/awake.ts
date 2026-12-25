/**
 * Keep the screen on while something needs it. Browsers drop the lock whenever the
 * page is hidden, and some only grant it after a tap, so keep asking. A phone in low
 * power mode says no, and then just locks as usual.
 */
export function keepAwake(wanted: () => boolean): void {
  let lock: WakeLockSentinel | null = null;
  let asking = false;
  const check = async () => {
    if (asking) return;
    if (!wanted()) {
      const old = lock;
      lock = null;
      return void old?.release().catch(() => {});
    }
    if (document.visibilityState !== 'visible' || (lock && !lock.released)) return;
    asking = true;
    try {
      lock = (await navigator.wakeLock?.request('screen')) ?? null;
    } catch {
      /* not allowed right now */
    }
    asking = false;
  };
  document.addEventListener('visibilitychange', () => void check());
  document.addEventListener('pointerdown', () => void check());
  setInterval(() => void check(), 5000);
  void check();
}
