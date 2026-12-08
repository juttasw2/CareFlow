/**
 * Monitor simulator (A1 Table 3). Plays the bedside monitors: every 5 seconds each monitor
 * sends its five vital signs with its own API key through the same HTTP endpoint a real monitor
 * would use (design decision "Simulator through the real API").
 */
export interface SimulatedMonitor {
  apiKey: string;
  readings: { parameter: string; value: number; measuredAt: string }[];
}

export class MonitorSimulator {
  private timer: NodeJS.Timeout | undefined;
  private busy = false;
  sent = 0;
  failed = 0;

  constructor(
    private readonly baseUrl: string,
    private readonly monitors: () => SimulatedMonitor[],
    private readonly intervalMs = 5000,
  ) {}

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => void this.sendAll(), this.intervalMs);
    this.timer.unref();
    void this.sendAll();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  async sendAll(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const batch = this.monitors();
      await Promise.all(batch.map(async (m) => {
        try {
          const res = await fetch(`${this.baseUrl}/api/monitor/readings`, {
            method: "POST",
            headers: { "content-type": "application/json", "x-api-key": m.apiKey },
            body: JSON.stringify({ readings: m.readings }),
          });
          if (res.ok) this.sent++;
          else this.failed++;
        } catch {
          this.failed++; // server restarting or scenario loading; the next round retries
        }
      }));
    } finally {
      this.busy = false;
    }
  }
}
