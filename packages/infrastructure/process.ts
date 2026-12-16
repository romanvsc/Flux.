import { spawn } from "node:child_process";
import { downloader } from "./downloader.ts";
import { createInterface } from "node:readline";
export function run(
  cmd: string,
  args: string[],
  signal?: AbortSignal,
  onLine?: (line: string) => void,
) {
  return new Promise<string>((resolve, reject) => {
    signal?.throwIfAborted();
    const tool =
      cmd === "yt-dlp" ? downloader() : { cmd, args: [], env: process.env };
    const child = spawn(tool.cmd, [...tool.args, ...args], {
      env: tool.env,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "",
      errors = "";
    const abort = () => {
      if (child.pid && process.platform === "win32")
        spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
          windowsHide: true,
          stdio: "ignore",
        }).on("error", () => child.kill());
      else child.kill();
    };
    signal?.addEventListener("abort", abort, { once: true });
    child.on("error", () =>
      reject(Error("No se pudo iniciar " + cmd + ". Revisá la instalación.")),
    );
    if (onLine) createInterface({ input: child.stdout }).on("line", onLine);
    else child.stdout.setEncoding("utf8").on("data", (d) => (output += d));
    child.stderr
      .setEncoding("utf8")
      .on("data", (d) => (errors = (errors + d).slice(-4000)));
    child.on("close", (code) => {
      signal?.removeEventListener("abort", abort);
      if (signal?.aborted) return reject(signal.reason);
      if (code === 0) return resolve(output.trim());
      let message =
        "No se pudo procesar el archivo. Revisá el formato y el espacio disponible.";
      if (cmd === "yt-dlp")
        message = /login|sign in|private|cookies/i.test(errors)
          ? "La plataforma exige iniciar sesión. Probá con un video público."
          : "No se pudo acceder al video. Revisá el enlace, la conexión y la versión de yt-dlp.";
      if (cmd === "powershell.exe")
        message = "Windows no pudo abrir Guardar como.";
      if (/no space left/i.test(errors)) message = "No hay espacio suficiente.";
      if (cmd === "ffmpeg" && /permission denied/i.test(errors))
        message = "No se puede escribir en esa carpeta.";
      reject(Error(message));
    });
  });
}
