// Debounce edits, serialize writes, and always follow a running sync with
// the newest saved plan. Failures never mark a plan as synchronized.
export function createGoogleAutoSync({
  sync,
  connected,
  onChange,
  delay = 800,
}) {
  let latest,
    saved,
    timer,
    running = false,
    enabled = false,
    disposed = false;
  const emit = (value) => {
    if (!disposed) onChange(value);
  };
  const schedule = (ms = delay) => {
    clearTimeout(timer);
    if (enabled && !disposed && latest && !running) timer = setTimeout(run, ms);
  };
  async function run() {
    if (!enabled || disposed || running || !latest) return;
    if (!connected()) {
      emit({ status: "reconnect" });
      return;
    }
    const plan = latest;
    running = true;
    emit({ status: "syncing" });
    try {
      await sync(plan.value);
      if (disposed) return;
      saved = plan.signature;
      emit({
        status: enabled ? "synced" : "paused",
        last: new Date().toISOString(),
      });
    } catch (error) {
      if (disposed) return;
      emit({
        status: connected() ? "error" : "reconnect",
        error: error.message || "Google sync failed. Try again.",
      });
      if (enabled && connected()) timer = setTimeout(run, 30000);
    } finally {
      running = false;
      if (!disposed && enabled && latest.signature !== plan.signature)
        schedule();
    }
  }
  return {
    update(value) {
      latest = { value, signature: JSON.stringify(value) };
      if (latest.signature !== saved) schedule();
    },
    start() {
      if (enabled) return;
      enabled = true;
      schedule(0);
    },
    retry() {
      saved = undefined;
      schedule(0);
    },
    pause() {
      enabled = false;
      clearTimeout(timer);
      emit({ status: "paused" });
    },
    dispose() {
      disposed = true;
      enabled = false;
      clearTimeout(timer);
    },
  };
}
