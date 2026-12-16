import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { run } from "../packages/infrastructure/process.ts";
import { inspect, convert } from "../packages/infrastructure/media.ts";
import { platform, validate } from "../packages/domain/media.ts";
import { Queue } from "../packages/application/queue.ts";
test("Enlaces individuales", () => {
  for (const s of [
    "https://youtu.be/abc",
    "https://www.youtube.com/shorts/abc",
    "https://www.instagram.com/reel/test/",
    "https://vm.tiktok.com/test",
  ])
    assert.ok(platform(s));
  for (const s of [
    "file:///etc",
    "https://youtube.com.example.org/watch?v=x",
    "https://youtube.com/playlist?list=x",
    "https://example.com",
  ])
    assert.throws(() => platform(s));
});
test("Cola, cancelación y reintento", async () => {
  const q = new Queue(() => {});
  const id = q.add(
    "uno",
    (signal) =>
      new Promise((_, reject) =>
        signal.addEventListener("abort", () => reject(Error())),
      ),
  );
  let n = 0;
  const second = q.add("dos", async () => {
    if (!n++) throw Error("prueba");
  });
  assert.equal(n, 0);
  q.cancel(id);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(
    q.jobs.map((j) => j.state),
    ["cancelled", "error"],
  );
  q.retry(second);
  await new Promise((r) => setImmediate(r));
  assert.equal(q.jobs[1].state, "done");
});
test("Conversión real, dimensiones, códecs y protección del destino", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "flux-test-"));
  try {
    const input = path.join(dir, "á & test.mp4");
    await run("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=s=480x854:r=12",
      "-f",
      "lavfi",
      "-i",
      "sine",
      "-t",
      "1",
      "-c:v",
      "libx264",
      "-c:a",
      "aac",
      input,
    ]);
    const media = await inspect("1", input, "test.mp4");
    assert.equal(media.height, 854);
    const silent = path.join(dir, "silent.mp4");
    await run("ffmpeg", [
      "-v",
      "error",
      "-i",
      input,
      "-an",
      "-c:v",
      "copy",
      silent,
    ]);
    const picture = await inspect("3", silent, "silent.mp4");
    assert.equal(picture.audio, false);
    assert.throws(() => validate(picture, { format: "wav", quality: 0 }));
    const cancelled = new AbortController();
    cancelled.abort();
    await assert.rejects(
      convert(
        { media, dir, input },
        { format: "webm", quality: 0 },
        path.join(dir, "stop.webm"),
        cancelled.signal,
        () => {},
      ),
      { name: "AbortError" },
    );
    const codecs = {
      mp4: ["h264", "aac"],
      mov: ["h264", "aac"],
      webm: ["vp9", "opus"],
      wav: ["pcm_s16le"],
      mp3: ["mp3"],
    };
    for (const format of Object.keys(codecs) as (keyof typeof codecs)[]) {
      const out = {
        format,
        quality: format === "mp3" ? 320 : format === "mov" ? 360 : 0,
      };
      validate(media, out);
      const dest = path.join(dir, "resultado." + format);
      const start = () =>
        convert(
          { media, dir, input },
          out,
          dest,
          new AbortController().signal,
          () => {},
        );
      await start();
      const info = JSON.parse(
        await run("ffprobe", [
          "-v",
          "error",
          "-of",
          "json",
          "-show_streams",
          dest,
        ]),
      );
      assert.deepEqual(
        info.streams.map((s: any) => s.codec_name),
        codecs[format],
      );
      if (format === "mov") assert.equal(info.streams[0].width, 360);
      if (format === "mp3") {
        const audio = await inspect("2", dest, "test.mp3");
        assert.throws(() => validate(audio, { format: "mp4", quality: 0 }));
        const bytes = await readFile(dest);
        await assert.rejects(start(), /Ya existe/);
        assert.deepEqual(bytes, await readFile(dest));
      }
    }
  } finally {
    await rm(dir, { force: true, recursive: true });
  }
});
