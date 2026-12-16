import { mkdtemp, rm, stat, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { run } from "../packages/infrastructure/process.ts";
import { inspect, preview, convert } from "../packages/infrastructure/media.ts";
const dir = await mkdtemp(path.join(tmpdir(), "flux-stress-"));
try {
  const base = path.join(dir, "seed.mp4"),
    input = path.join(dir, "large.mp4");
  await run("ffmpeg", [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "testsrc2=s=1920x1080:r=24",
    "-f",
    "lavfi",
    "-i",
    "sine",
    "-t",
    "4",
    "-c:v",
    "libx264",
    "-preset",
    "ultrafast",
    "-b:v",
    "6M",
    "-g",
    "48",
    "-c:a",
    "aac",
    base,
  ]);
  await run("ffmpeg", [
    "-v",
    "error",
    "-stream_loop",
    "449",
    "-i",
    base,
    "-t",
    "1800",
    "-c",
    "copy",
    input,
  ]);
  const media = await inspect("stress", input, "large.mp4");
  assert(media.duration > 1799 && media.size > 1000000000);
  console.log("input", media.size, media.duration);
  const source = { dir, input, media },
    signal = AbortSignal.timeout(240000);
  console.time("preview");
  const data = await preview(source, signal);
  assert(data.frames && data.wave);
  console.timeEnd("preview");
  const cancelled = new AbortController();
  const stop = path.join(dir, "cancelled.mp4");
  const timer = setTimeout(() => cancelled.abort(), 800);
  try {
    await assert.rejects(
      convert(
        source,
        { format: "mp4", quality: 720 },
        stop,
        cancelled.signal,
        () => {},
      ),
      { name: "AbortError" },
    );
  } finally {
    clearTimeout(timer);
  }
  assert(
    !(await readdir(dir)).some(
      (name) => name.startsWith(".flux-") || name === "cancelled.mp4",
    ),
  );
  const dest = path.join(dir, "cut.mp4");
  await convert(
    source,
    { format: "mp4", quality: 720, start: 1700, end: 1703 },
    dest,
    signal,
    () => {},
  );
  const clip = await inspect("clip", dest, "clip.mp4");
  assert(clip.height === 720 && Math.abs(clip.duration - 3) < 0.1);
  console.log("cancel, cleanup, cut OK", clip.duration);
} finally {
  await rm(dir, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 300,
  });
}
