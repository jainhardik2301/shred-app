const DEFAULT_DELAY = 10000;

// Each hook owns a manager. Never share pending work between hook instances.
export class AIRefreshManager {
  constructor() {
    this.timer = null;
    this.pending = null;
    this.isRefreshing = false;
  }

  schedule(callback, delay = DEFAULT_DELAY) {
    return this.enqueue(callback, Math.max(0, delay));
  }

  run(callback) {
    return this.enqueue(callback, 0);
  }

  enqueue(callback, delay) {
    this.cancel();
    return new Promise((resolve) => {
      this.pending = { callback, dueAt: Date.now() + delay, resolve };
      this.drain();
    });
  }

  drain() {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.isRefreshing || !this.pending) return;

    const remaining = this.pending.dueAt - Date.now();
    if (remaining > 0) {
      this.timer = setTimeout(() => {
        this.timer = null;
        this.drain();
      }, remaining);
      return;
    }

    const job = this.pending;
    this.pending = null;
    this.isRefreshing = true;
    void this.execute(job);
  }

  async execute(job) {
    try {
      const result = await job.callback();
      job.resolve(result);
    } catch (error) {
      console.error("AI refresh error:", error);
      job.resolve(undefined);
    } finally {
      this.isRefreshing = false;
      this.drain();
    }
  }

  // Cancel pending work, not an HTTP request already sent to the backend.
  cancel() {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.pending) {
      this.pending.resolve(undefined);
      this.pending = null;
    }
  }

  getStatus() {
    return {
      timerActive: this.timer !== null,
      isRefreshing: this.isRefreshing,
      refreshPending: this.pending !== null,
    };
  }
}

// Retained for compatibility with any existing imports elsewhere in SHRED.
export default new AIRefreshManager();
