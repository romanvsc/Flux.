import type { Job } from "../contracts/index.ts";
import { randomUUID } from "node:crypto";
export type Report = (
  state: "processing" | "downloading",
  progress: number | null,
) => void;
export type Task = (signal: AbortSignal, report: Report) => Promise<void>;
export class Queue {
  jobs: Job[] = [];
  active?: { id: string; controller: AbortController };
  tasks = new Map<string, Task>();
  notify: () => void;
  constructor(notify: () => void) {
    this.notify = notify;
  }
  add(name: string, task: Task) {
    const job: Job = {
      name,
      state: "waiting",
      progress: null,
      id: randomUUID(),
    };
    this.tasks.set(job.id, task);
    this.jobs.push(job);
    this.notify();
    void this.run();
    return job.id;
  }
  cancel(id: string) {
    if (this.active?.id === id) this.active.controller.abort();
    else {
      const job = this.jobs.find((j) => j.id === id && j.state === "waiting");
      if (job) {
        job.state = "cancelled";
        this.notify();
      }
    }
  }
  retry(id: string) {
    const i = this.jobs.findIndex(
      (j) => j.id === id && ["error", "cancelled"].includes(j.state),
    );
    if (i < 0) return;
    const [job] = this.jobs.splice(i, 1);
    job.state = "waiting";
    job.error = undefined;
    job.progress = null;
    this.jobs.push(job);
    this.notify();
    void this.run();
  }
  async run() {
    if (this.active) return;
    const job = this.jobs.find((j) => j.state === "waiting");
    if (!job) return;
    const controller = new AbortController();
    this.active = { id: job.id, controller };
    try {
      await this.tasks.get(job.id)!(controller.signal, (state, progress) => {
        job.state = state;
        job.progress = progress;
        this.notify();
      });
      job.state = "done";
      job.progress = 100;
      this.tasks.delete(job.id);
    } catch (e) {
      job.state = controller.signal.aborted ? "cancelled" : "error";
      job.error = controller.signal.aborted ? undefined : (e as Error).message;
    } finally {
      this.active = undefined;
      this.notify();
      void this.run();
    }
  }
}
