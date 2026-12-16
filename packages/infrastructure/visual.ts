import sharp from "sharp";
import { run } from "./process.ts";
import type { Output } from "../contracts/index.ts";
import path from "node:path";
import { rm } from "node:fs/promises";
// Evita que libvips mantenga archivos temporales abiertos en Windows.
sharp.cache(false);
export async function imageInfo(input: string) {
  const meta = await sharp(input)
    .metadata()
    .catch(() => null);
  if (!meta || !["jpeg", "png", "webp", "heif"].includes(meta.format))
    throw Error("Elegí una imagen PNG, JPG, WebP o AVIF.");
  if ((meta.pages ?? 1) > 1) throw Error("Seleccioná una imagen fija.");
  return meta.autoOrient;
}
export async function writeImage(
  input: string,
  temp: string,
  out: Output,
  signal: AbortSignal,
) {
  let pipeline = sharp(input).autoOrient();
  if (out.width || out.height)
    pipeline = pipeline.resize({
      width: out.width,
      height: out.height,
      fit: out.width && out.height ? "fill" : "inside",
    });
  const quality = out.compress ? 65 : 92;
  if (out.format === "jpg")
    pipeline = pipeline.flatten({ background: "#ffffff" }).jpeg({ quality });
  if (out.format === "png")
    pipeline = pipeline.png({ compressionLevel: out.compress ? 9 : 6 });
  if (out.format === "webp") pipeline = pipeline.webp({ quality });
  if (out.format === "avif")
    pipeline = pipeline.avif({ quality: out.compress ? 45 : 75 });
  signal.throwIfAborted();
  await pipeline.toFile(temp);
}
export async function timeline(
  input: string,
  dir: string,
  video: boolean,
  audio: boolean,
  duration: number,
  signal: AbortSignal,
) {
  const args = ["-v", "error", "-y", "-i", input];
  const make = async (name: string, filters: string[]) => {
    try {
      await run(
        "ffmpeg",
        [
          ...(duration > 180 && name === "strip.jpg"
            ? ["-skip_frame", "nokey"]
            : []),
          ...args,
          ...filters,
          "-frames:v",
          "1",
          path.join(dir, name),
        ],
        signal,
      );
      return true;
    } catch {
      signal.throwIfAborted();
      return false;
    }
  };
  const frames =
    video &&
    duration > 0 &&
    (await make("strip.jpg", [
      "-map",
      "0:V:0",
      "-vf",
      "fps=fps=" +
        12 / duration +
        ":round=up,scale=100:72:force_original_aspect_ratio=increase,crop=100:72,tile=12x1",
    ]));
  const wave =
    audio &&
    (await make("wave.png", [
      "-filter_complex",
      "[0:a:0]aformat=channel_layouts=mono,aresample=8000,showwavespic=s=1200x100:colors=0x547fff:scale=sqrt[out]",
      "-map",
      "[out]",
    ]));
  return { frames, wave };
}
export async function removePreview(dir: string) {
  for (const file of ["preview.mp4", "strip.jpg", "wave.png"])
    await rm(path.join(dir, file), { force: true }).catch(() => {});
}
