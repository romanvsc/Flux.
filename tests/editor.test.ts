import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, stat } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import sharp from "sharp";
import { run } from "../packages/infrastructure/process.ts";
import { inspect, convert, preview } from "../packages/infrastructure/media.ts";
import { validate } from "../packages/domain/media.ts";
import type { Output } from "../packages/contracts/index.ts";

test("Cortes, fotogramas, GIF, imágenes, audio, FPS y dimensiones", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "flux-edit-"));
  const signal = AbortSignal.timeout(60000);
  try {
    const input = path.join(dir, "clip.mp4");
    await run("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=s=640x360:r=24",
      "-f",
      "lavfi",
      "-i",
      "sine",
      "-t",
      "3",
      "-c:v",
      "libx264",
      "-c:a",
      "aac",
      input,
    ]);
    const media = await inspect("id", input, "clip.mp4");
    const source = { dir, media, input };
    const p = await preview(source, signal);
    assert.ok(p.frames && p.wave);
    const info = async (file: string) =>
      JSON.parse(
        await run("ffprobe", [
          "-v",
          "error",
          "-show_streams",
          "-show_format",
          "-of",
          "json",
          file,
        ]),
      );
    async function put(out: Output, src = source) {
      validate(src.media, out);
      const target = path.join(dir, Math.random() + "." + out.format);
      await convert(src, out, target, signal, () => {});
      return target;
    }
    const clip = { start: 1, end: 2, quality: 0 };
    assert.throws(() => validate(media, { ...clip, start: 2, format: "mp4" }));
    const result = await put({
      ...clip,
      format: "mp4",
      width: 320,
      fps: 12,
      mute: true,
      compress: true,
    });
    const data = await info(result);
    assert.equal(data.streams.length, 1);
    assert.equal(data.streams[0].width, 320);
    assert.equal(data.streams[0].height, 180);
    assert.equal(data.streams[0].r_frame_rate, "12/1");
    assert.ok(Math.abs(+data.format.duration - 1) < 0.08);
    const normal = await put({
      ...clip,
      format: "mp4",
      width: 320,
      fps: 12,
      mute: true,
    });
    assert.ok((await stat(normal)).size > (await stat(result)).size);
    const wav = await put({ ...clip, format: "wav" });
    assert.ok(Math.abs(+(await info(wav)).format.duration - 1) < 0.01);
    const a = await preview(
      { dir, input: wav, media: await inspect("audio", wav, "audio.wav") },
      signal,
    );
    assert.ok(a.wave && !a.frames);
    const gif = await info(
      await put({ ...clip, format: "gif", fps: 10, width: 240 }),
    );
    assert.equal(gif.streams[0].nb_frames, "10");
    assert.equal(gif.streams[0].width, 240);
    const frame = await put({ start: 1, quality: 0, format: "png" });
    assert.equal((await sharp(frame).metadata()).width, 640);
    const pic = path.join(dir, "input");
    await sharp({
      create: {
        width: 160,
        height: 90,
        channels: 4,
        background: { r: 255, g: 10, b: 20, alpha: 0.5 },
      },
    })
      .png()
      .toFile(pic + ".png");
    const img = {
      dir,
      input: pic + ".png",
      media: await inspect("img", pic + ".png", "img.png"),
    };
    for (const format of ["jpg", "png", "webp", "avif"] as const) {
      const dest = await put(
        { format, quality: 0, width: 80, compress: true },
        img,
      );
      const meta = await sharp(dest).metadata();
      assert.equal(meta.height, 45);
      assert.equal(meta.hasAlpha, format !== "jpg");
      assert.ok((await inspect("x", dest, "image." + format)).image);
    }
  } finally {
    await rm(dir, {
      force: true,
      recursive: true,
      maxRetries: 4,
      retryDelay: 250,
    });
  }
});
