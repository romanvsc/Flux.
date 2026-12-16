import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
const exec = promisify(execFile);
const tools = path.resolve(import.meta.dirname, "../../.tools");
const pointer = path.join(tools, "active");
function active() {
  const key = existsSync(pointer)
    ? readFileSync(pointer, "utf8").trim()
    : "media";
  return path.join(tools, /^media-[a-zA-Z0-9]+$/.test(key) ? key : "media");
}
export function downloader(folder = active()) {
  const local = existsSync(path.join(folder, "yt_dlp", "__main__.py"));
  return local
    ? {
        cmd: "python",
        args: ["-P", "-m", "yt_dlp"],
        env: { ...process.env, PYTHONPATH: folder },
      }
    : { cmd: "yt-dlp", args: [], env: process.env };
}
export async function version(folder?: string) {
  const { cmd, args, env } = downloader(folder);
  const result = await exec(cmd, [...args, "--ignore-config", "--version"], {
    windowsHide: true,
    env,
    timeout: 15000,
  });
  return result.stdout.trim();
}
export async function update() {
  await mkdir(tools, { recursive: true });
  const old = active();
  const dir = await mkdtemp(path.join(tools, "media-"));
  let installed = false;
  try {
    await exec(
      "python",
      [
        "-I",
        "-m",
        "pip",
        "--isolated",
        "--disable-pip-version-check",
        "install",
        "--only-binary=:all:",
        "--index-url",
        "https://pypi.org/simple",
        "--target",
        dir,
        "yt-dlp[default]",
      ],
      { windowsHide: true, timeout: 180000 },
    );
    if (downloader(dir).cmd !== "python") throw Error();
    const next = await version(dir);
    if (!/^\d{4}\.\d+\.\d+/.test(next)) throw Error();
    if ((await version(old).catch(() => "")) === next) return next;
    await writeFile(pointer + ".tmp", path.basename(dir));
    await rename(pointer + ".tmp", pointer);
    installed = true;
    if (old !== path.join(tools, "media"))
      await rm(old, { recursive: true, force: true, maxRetries: 3 }).catch(
        () => {},
      );
    return next;
  } catch {
    throw Error(
      "No se pudo actualizar yt-dlp. Revisá Python, pip y la conexión. Se conservó la versión anterior.",
    );
  } finally {
    if (!installed)
      await rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(
        () => {},
      );
  }
}
