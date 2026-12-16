import type { Media, Output, Format } from "../contracts/index.ts";
export const images: Format[] = ["jpg", "png", "webp", "avif"];
export const video: Format[] = ["mp4", "mov", "webm"];
export const audio: Format[] = ["mp3", "wav"];
export function qualities(m: Media, f: Format) {
  if (f === "mp3") return [320, 192, 128];
  if (images.includes(f) || f === "wav") return [0];
  return [
    0,
    ...[2160, 1440, 1080, 720, 480, 360].filter(
      (q) => q < Math.min(m.width, m.height),
    ),
  ];
}
export function validate(m: Media, o: Output) {
  if (
    !(
      ((m.image || m.video) && images.includes(o.format)) ||
      (m.video && (video.includes(o.format) || o.format === "gif")) ||
      (m.audio && audio.includes(o.format))
    ) ||
    !qualities(m, o.format).includes(o.quality)
  )
    throw Error("Esa salida no es compatible con el archivo.");
  const start = o.start ?? 0,
    end = o.end ?? m.duration;
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 0 ||
    (m.image && (start || o.end != null)) ||
    ((o.end != null || start > 0) &&
      (!(end > start) || (m.duration && end > m.duration + 0.01)))
  )
    throw Error("Revisá los tiempos de inicio y fin.");
  if (
    o.fps !== undefined &&
    (!Number.isInteger(o.fps) || o.fps < 1 || o.fps > 120)
  )
    throw Error("Usá entre 1 y 120 FPS.");
  for (const n of [o.width, o.height])
    if (
      n !== undefined &&
      (!Number.isInteger(n) ||
        n < 2 ||
        n > 8192 ||
        (video.includes(o.format) && n % 2))
    )
      throw Error("Usá dimensiones de 2 a 8192 px y números pares para video.");
  if (o.width && o.height && o.width * o.height > 36000000)
    throw Error("Reducí las dimensiones de salida.");
  if (
    (o.mute !== undefined && typeof o.mute !== "boolean") ||
    (o.compress !== undefined && typeof o.compress !== "boolean")
  )
    throw Error("Opciones inválidas.");
}
export function platform(link: string) {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    throw Error("Pegá un enlace completo, incluido https://.");
  }
  const h = url.hostname,
    path = url.pathname;
  if (
    url.protocol === "https:" &&
    !url.username &&
    !url.password &&
    !url.port
  ) {
    if (
      (h === "youtu.be" && /^\/[\w-]+\/?$/.test(path)) ||
      (/^(www\.|m\.|music\.)?youtube\.com$/.test(h) &&
        ((path === "/watch" && url.searchParams.get("v")) ||
          /^\/(shorts|embed|live)\/[\w-]+/.test(path)))
    )
      return "YouTube";
    if (
      /^(www\.)?instagram\.com$/.test(h) &&
      /^\/(?:[\w.]+\/)?(p|reels?|tv|share)\//.test(path)
    )
      return "Instagram";
    if (/^(www\.|m\.|vm\.|vt\.)?tiktok\.com$/.test(h) && path.length > 1)
      return "TikTok";
  }
  throw Error(
    "Usá el enlace HTTPS de un video público de YouTube, Instagram o TikTok.",
  );
}
