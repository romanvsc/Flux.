import { run } from "./process.ts";
import { imageInfo, writeImage, timeline, removePreview } from "./visual.ts";
import { platform, video, images } from "../domain/media.ts";
import type { Media, Output } from "../contracts/index.ts";
import type { Report } from "../application/queue.ts";
import { link, copyFile, rm, stat } from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

// El temporal vive junto al destino. Un enlace evita copiar videos grandes por segunda vez.
async function publish(temp: string, dest: string) {
  try {
    await link(temp, dest);
  } catch (e) {
    if (
      !["ENOTSUP", "ENOSYS", "EPERM", "EINVAL", "EXDEV", "UNKNOWN"].includes(
        (e as NodeJS.ErrnoException).code ?? "",
      )
    )
      throw e;
    await copyFile(temp, dest, constants.COPYFILE_EXCL);
  }
}
export type Source = { media: Media; dir: string; input: string };
const yt = [
  "--ignore-config",
  "--no-playlist",
  "--js-runtimes",
  "node",
  "--socket-timeout",
  "20",
  "--retries",
  "2",
  "--no-warnings",
  "--encoding",
  "utf-8",
];
const safeInput = [
  "-protocol_whitelist",
  "file,pipe",
  "-format_whitelist",
  "mov,matroska,webm,mp3,wav,flac,ogg,aac,avi,mpeg,mpegts,asf,flv,aiff,ac3,opus,m4v,h264,hevc",
];
type Stream = {
  codec_type: string;
  codec_name: string;
  width: number;
  height: number;
  pix_fmt: string;
  attachment?: boolean;
  disposition?: { attached_pic: number };
  side_data_list?: { rotation?: number }[];
};
async function probe(input: string, signal?: AbortSignal) {
  const data = JSON.parse(
    await run(
      "ffprobe",
      [
        "-v",
        "error",
        ...safeInput,
        "-show_streams",
        "-show_format",
        "-of",
        "json",
        input,
      ],
      signal,
    ),
  );
  const streams: Stream[] = data.streams;
  const v = streams.find(
    (s) => s.codec_type === "video" && !s.disposition?.attached_pic,
  );
  const a = streams.find((s) => s.codec_type === "audio");
  if (!v && !a) throw Error("No se encontró audio ni video.");
  const rotated =
    Math.abs(v?.side_data_list?.find((s) => s.rotation)?.rotation ?? 0) %
      180 ===
    90;
  return {
    v,
    a,
    width: (rotated ? v?.height : v?.width) || 0,
    height: (rotated ? v?.width : v?.height) || 0,
    duration: Number(data.format.duration) || 0,
  };
}
export async function inspect(
  id: string,
  input: string,
  filename?: string,
  signal?: AbortSignal,
): Promise<Media> {
  if (filename) {
    if (/\.(png|jpe?g|webp|avif)$/i.test(filename)) {
      const { width, height } = await imageInfo(input);
      return {
        id,
        title: path.parse(filename).name,
        video: false,
        audio: false,
        image: true,
        width,
        height,
        duration: 0,
        size: (await stat(input)).size,
      };
    }
    const { v, a, width, height, duration } = await probe(input, signal);
    return {
      id,
      title: path.parse(filename).name,
      video: !!v,
      audio: !!a,
      width,
      height,
      duration,
      size: (await stat(input)).size,
    };
  }
  const site = platform(input);
  const d = JSON.parse(
    await run(
      "yt-dlp",
      [...yt, "--dump-single-json", "--skip-download", "--", input],
      signal,
    ),
  );
  if (d.entries || d.is_live || d.live_status === "is_upcoming")
    throw Error("Elegí un video individual que ya haya terminado.");
  const formats = d.formats ?? [d];
  const video = formats.some(
    (f: any) => f.vcodec !== "none" && f.ext !== "mhtml",
  );
  const audio = formats.some(
    (f: any) => f.acodec !== "none" && f.ext !== "mhtml",
  );
  if (!video && !audio)
    throw Error("El enlace no contiene un video disponible.");
  return {
    id,
    title: d.title || site,
    platform: site,
    video,
    audio,
    width: d.width || 0,
    height: d.height || 0,
    duration: d.duration || 0,
    size: d.filesize || d.filesize_approx || 0,
    thumbnail: d.thumbnail?.startsWith("https://") ? d.thumbnail : undefined,
  };
}
export async function convert(
  source: Source,
  out: Output,
  dest: string,
  signal: AbortSignal,
  report: Report,
) {
  const { dir, media } = source;
  let input = source.input;
  const still = images.includes(out.format),
    gif = out.format === "gif";
  const wantsVideo = video.includes(out.format) || still || gif;
  const start = out.start ?? 0;
  const clipped = start > 0 || out.end != null;
  let seek = start;
  const length = out.end != null ? out.end - start : undefined;
  const temp = path.join(
    path.dirname(dest),
    ".flux-" + randomUUID() + "." + out.format,
  );
  try {
    if (media.image) {
      report("processing", null);
      await writeImage(input, temp, out, signal);
      signal.throwIfAborted();
      await publish(temp, dest);
      return;
    }
    if (media.platform) {
      report("downloading", null);
      const dimension = media.width < media.height ? "width" : "height";
      const cap = out.quality ? "[" + dimension + "<=" + out.quality + "]" : "";
      const selector = wantsVideo
        ? (cap ? "bv*" + cap + "+ba/b" + cap + "/" : "") + "bv*+ba/b/bv"
        : "ba/b";
      const partial = clipped && !!out.end && !still;
      const args = [
        ...yt,
        ...(partial
          ? [
              "--download-sections",
              "*" + start + "-" + out.end,
              "--force-keyframes-at-cuts",
            ]
          : []),
        "--newline",
        "--progress",
        "--progress-template",
        "download:flux:%(progress._percent_str)s",
        "--print",
        "after_move:filepath",
        "--no-simulate",
        "-f",
        selector,
        "-o",
        path.join(dir, "source.%(ext)s"),
        "--",
        input,
      ];
      let downloaded = "";
      await run("yt-dlp", args, signal, (line) => {
        if (line.startsWith("flux:"))
          report("downloading", parseFloat(line.slice(5)) || null);
        else if (path.dirname(line) === dir) downloaded = line;
      });
      if (!downloaded) throw Error("No se encontró el archivo descargado.");
      input = downloaded;
      if (partial) seek = 0;
    }
    report("processing", null);
    const { v, a, duration, width, height } = await probe(input, signal);
    if ((wantsVideo && !v) || (!wantsVideo && !a))
      throw Error("Falta la pista solicitada.");
    const args = [
      "-hide_banner",
      "-loglevel",
      "error",
      "-nostdin",
      "-n",
      ...safeInput,
      ...(seek > 0 ? ["-ss", String(seek)] : []),
      "-i",
      input,
      "-progress",
      "pipe:1",
      "-nostats",
      "-sn",
      "-dn",
    ];
    if (length && !still) args.push("-t", String(length));
    const resize =
      out.width || out.height
        ? "scale=" + (out.width ?? -2) + ":" + (out.height ?? -2)
        : "";
    if (still) {
      const frame = path.join(dir, "frame.png");
      await run(
        "ffmpeg",
        [
          ...args.filter((x) => x !== "-n"),
          "-map",
          "0:V:0",
          "-frames:v",
          "1",
          "-y",
          frame,
        ],
        signal,
      );
      await writeImage(frame, temp, out, signal);
    } else if (gif) {
      const scale = resize || "scale='min(640,iw)':-2";
      args.push(
        "-an",
        "-filter_complex",
        "[0:V:0]" +
          (length ? "trim=duration=" + length + "," : "") +
          "fps=" +
          (out.fps ?? 12) +
          "," +
          scale +
          ":flags=lanczos,split[a][b];[a]palettegen=max_colors=" +
          (out.compress ? 96 : 256) +
          "[p];[b][p]paletteuse=dither=bayer",
        "-loop",
        "0",
      );
    } else if (wantsVideo) {
      const web = out.format === "webm";
      args.push("-map", "0:V:0");
      if (out.mute) args.push("-an");
      else args.push("-map", "0:a:0?");
      const q =
        out.quality && out.quality < Math.min(width, height) ? out.quality : 0;
      if (
        !clipped &&
        !out.fps &&
        !resize &&
        !out.compress &&
        !q &&
        v?.codec_name === (web ? "vp9" : "h264") &&
        v.pix_fmt === "yuv420p"
      )
        args.push("-c:v", "copy");
      else {
        const filter = q
          ? width >= height
            ? "scale=-2:" + q
            : "scale=" + q + ":-2"
          : "pad=ceil(iw/2)*2:ceil(ih/2)*2";
        args.push(
          "-vf",
          [resize || filter, out.fps ? "fps=" + out.fps : ""]
            .filter(Boolean)
            .join(","),
          "-pix_fmt",
          "yuv420p",
          ...(web
            ? [
                "-c:v",
                "libvpx-vp9",
                "-b:v",
                "0",
                "-crf",
                out.compress ? "39" : "30",
                "-cpu-used",
                "4",
                "-row-mt",
                "1",
              ]
            : [
                "-c:v",
                "libx264",
                "-preset",
                "fast",
                "-crf",
                out.compress ? "28" : "18",
              ]),
        );
      }
      if (!clipped && !out.compress && a?.codec_name === (web ? "opus" : "aac"))
        args.push("-c:a", "copy");
      else
        args.push(
          "-c:a",
          web ? "libopus" : "aac",
          "-b:a",
          out.compress ? "128k" : "192k",
        );
      if (!web) args.push("-movflags", "+faststart");
    } else
      args.push(
        "-vn",
        "-map",
        "0:a:0",
        ...(out.format === "mp3"
          ? ["-c:a", "libmp3lame", "-b:a", out.quality + "k"]
          : ["-c:a", "pcm_s16le"]),
      );
    if (!still)
      await run("ffmpeg", [...args, temp], signal, (line) => {
        if (line.startsWith("out_time_us=") && duration) {
          const n = Number(line.slice(12));
          if (Number.isFinite(n))
            report(
              "processing",
              Math.max(
                0,
                Math.min(99, Math.round(n / 10000 / (length || duration))),
              ),
            );
        }
      });
    signal.throwIfAborted();
    await publish(temp, dest);
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === "EEXIST")
      throw Error("Ya existe un archivo con ese nombre. Elegí otro destino.");
    if (code === "ENOSPC")
      throw Error("No hay espacio suficiente en el destino.");
    throw e;
  } finally {
    await rm(temp, { force: true, maxRetries: 4 }).catch(() => {});
  }
}
export async function preview(source: Source, signal: AbortSignal) {
  const { media, dir } = source;
  let input = source.input;
  const target = path.join(dir, "preview.mp4");
  await removePreview(dir);
  if (media.image) {
    await writeImage(
      input,
      path.join(dir, "photo.webp"),
      { format: "webp", quality: 0, width: Math.min(media.width, 1200) },
      signal,
    );
    return { file: "photo.webp", duration: 0, frames: false, wave: false };
  }
  if (media.platform) {
    const lines = await run(
      "yt-dlp",
      [
        ...yt,
        "--no-simulate",
        "--print",
        "after_move:filepath",
        "-f",
        "bv*[height<=480]+ba/b[height<=480]/worstvideo+ba/b",
        "-o",
        path.join(dir, "proxy.%(ext)s"),
        "--",
        input,
      ],
      signal,
    );
    input = lines.split(/\r?\n/).at(-1)!;
    if (path.dirname(input) !== dir) throw Error("Vista previa no disponible.");
  }
  const { v, a, duration, width, height } = await probe(input, signal);
  const args = ["-v", "error", "-y", ...safeInput, "-i", input];
  if (v) {
    args.push("-map", "0:V:0");
    if (
      v.codec_name === "h264" &&
      v.pix_fmt === "yuv420p" &&
      Math.max(width, height) <= 1920
    )
      args.push("-c:v", "copy");
    else
      args.push(
        "-vf",
        "scale='min(800,iw)':-2:force_original_aspect_ratio=decrease:force_divisible_by=2",
        "-c:v",
        "libx264",
        "-preset",
        "ultrafast",
        "-crf",
        "26",
        "-pix_fmt",
        "yuv420p",
      );
  }
  if (a)
    args.push("-map", "0:a:0", "-c:a", a.codec_name === "aac" ? "copy" : "aac");
  await run("ffmpeg", [...args, "-movflags", "+faststart", target], signal);
  const tracks = await timeline(target, dir, !!v, !!a, duration, signal);
  return { file: "preview.mp4", duration, ...tracks };
}
