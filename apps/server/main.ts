import express from "express";
import type { Response, ErrorRequestHandler } from "express";
import { createWriteStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { pipeline } from "node:stream/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { Queue } from "../../packages/application/queue.ts";
import { validate } from "../../packages/domain/media.ts";
import {
  convert,
  preview,
  inspect,
  type Source,
} from "../../packages/infrastructure/media.ts";
import { version, update } from "../../packages/infrastructure/downloader.ts";
import {
  reveal,
  saveAs,
  folder,
  chooseFolder,
} from "../../packages/infrastructure/windows.ts";

const app = express(),
  host = "127.0.0.1",
  port = Number(process.env.FLUX_PORT || 48371);
const origin = "http://" + host + ":" + port;
const root = await mkdtemp(path.join(tmpdir(), "Flux-"));
const clients = new Set<Response>(),
  sources = new Map<string, Source>(),
  destinations = new Map<string, string>();
const snapshot = () => "data: " + JSON.stringify(queue.jobs) + "\n\n";
const queue: Queue = new Queue(() => {
  for (const res of clients) res.write(snapshot());
});
const clean = (dir: string) =>
  rm(dir, {
    recursive: true,
    force: true,
    maxRetries: 4,
    retryDelay: 300,
  }).catch(() => {});
const folders = new Map<string, string>();
let dialog = false,
  analyzing = 0;
app.use((req, res, next) => {
  res.set(
    "Content-Security-Policy",
    "default-src 'self'; font-src 'self' data:; style-src 'self' 'unsafe-inline'; img-src 'self' blob: https:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
  );
  if (
    req.headers.host !== host + ":" + port ||
    (req.headers.origin && req.headers.origin !== origin) ||
    (req.method !== "GET" && req.get("X-Flux") !== "1")
  )
    return res.sendStatus(403);
  next();
});
app.use(express.json({ limit: "16kb" }));
app.use(express.static(path.resolve(import.meta.dirname, "../../dist")));
app.get("/api/health", (_, res) => res.send("Flux"));
app.get("/api/events", (req, res) => {
  res.set({ "Content-Type": "text/event-stream", "Cache-Control": "no-store" });
  res.write(snapshot());
  clients.add(res);
  const timer = setInterval(() => res.write(": ping\n\n"), 15000);
  res.on("close", () => {
    clients.delete(res);
    clearInterval(timer);
  });
});
let updating = false;
app.post("/api/settings", async (req, res) => {
  const op = req.body?.op;
  if (op === "folder" || op === "reset") {
    if (dialog) throw Error("Ya hay una ventana de Windows abierta.");
    dialog = true;
    try {
      res.json({ folder: await chooseFolder(op === "reset") });
    } finally {
      dialog = false;
    }
  } else if (op === "update") {
    if (updating || dialog || queue.active || preparing.size || analyzing)
      throw Error("Esperá a que finalicen las tareas antes de actualizar.");
    updating = true;
    try {
      res.json({ version: await update() });
    } finally {
      updating = false;
    }
  } else
    res.json({
      folder: await folder(),
      version: await version().catch(() => "Sin instalar"),
    });
});
app.use("/api", (req, res, next) => {
  if (updating && req.method === "POST")
    return res
      .status(409)
      .json({ error: "Esperá a que termine la actualización." });
  next();
});
app.post("/api/analyze", async (req, res) => {
  const id = randomUUID(),
    dir = await mkdtemp(path.join(root, "source-"));
  const controller = new AbortController();
  res.on("close", () => {
    if (!res.writableEnded) controller.abort();
  });
  analyzing++;
  try {
    const local = req.is("application/octet-stream");
    const filename = local
      ? decodeURIComponent(req.get("X-Name") || "archivo")
      : undefined;
    controller.signal.throwIfAborted();
    const input = local ? path.join(dir, "input") : String(req.body?.url ?? "");
    if (local)
      await pipeline(req, createWriteStream(input), {
        signal: controller.signal,
      });
    const media = await inspect(id, input, filename, controller.signal);
    controller.signal.throwIfAborted();
    sources.set(id, { media, dir, input });
    setTimeout(() => {
      if (sources.delete(id)) {
        preparing.get(id)?.abort();
        void clean(dir);
      }
    }, 3600000).unref();
    res.json(media);
  } catch (e) {
    await clean(dir);
    throw e;
  } finally {
    analyzing--;
  }
});
const preparing = new Map<string, AbortController>();
app.get("/api/preview/:id/:file", (req, res) => {
  const source = sources.get(req.params.id);
  const file = req.params.file;
  if (
    !source ||
    !["preview.mp4", "photo.webp", "strip.jpg", "wave.png"].includes(file)
  )
    return res.sendStatus(404);
  res.set("Cache-Control", "private, no-store");
  res.sendFile(path.join(source.dir, file));
});
app.post("/api/preview", async (req, res) => {
  const id = req.body.id,
    source = sources.get(id);
  if (!source || preparing.has(id))
    throw Error("La vista previa no está disponible.");
  const controller = new AbortController();
  preparing.set(id, controller);
  res.on("close", () => {
    if (!res.writableEnded) controller.abort();
  });
  try {
    const data = await preview(source, controller.signal);
    if (data.duration) source.media.duration = data.duration;
    res.json(data);
  } finally {
    preparing.delete(id);
  }
});
app.post("/api/discard", async (req, res) => {
  const s = sources.get(req.body.id);
  if (s && !dialog) {
    preparing.get(req.body.id)?.abort();
    sources.delete(req.body.id);
    await clean(s.dir);
  }
  res.json({});
});
app.post("/api/jobs", async (req, res) => {
  const { id, ...out } = req.body;
  const { format } = out;
  const s = sources.get(id);
  if (!s) throw Error("La selección caducó. Volvé a cargar el archivo.");
  validate(s.media, out);
  if (dialog) throw Error("Ya hay una ventana de guardado abierta.");
  dialog = true;
  let dest: string;
  try {
    dest = await saveAs(s.media.title, format);
  } finally {
    dialog = false;
  }
  if (!dest) return res.json({ cancelled: true });
  if (!sources.delete(id)) throw Error("Volvé a cargar el archivo.");
  preparing.get(id)?.abort();
  const job = queue.add(path.basename(dest), async (signal, report) => {
    await convert(s, out, dest, signal, report);
    await clean(s.dir);
  });
  destinations.set(job, dest);
  folders.set(job, s.dir);
  res.json({ job });
});
app.post("/api/action", async (req, res) => {
  const { action, id } = req.body;
  const job = queue.jobs.find((j) => j.id === id);
  if (action === "exit") {
    if (
      dialog ||
      analyzing ||
      queue.active ||
      queue.jobs.some((j) => j.state === "waiting")
    )
      throw Error(
        "Esperá a que terminen las tareas o cancelalas antes de salir.",
      );
    for (const controller of preparing.values()) controller.abort();
    res.json({});
    server.close();
    for (const client of clients) client.end();
    for (let i = 0; preparing.size && i < 50; i++)
      await new Promise((resolve) => setTimeout(resolve, 100));
    await clean(root);
    process.exit(0);
  }
  if (!job) throw Error("Trabajo no encontrado.");
  if (action === "cancel") queue.cancel(id);
  else if (action === "retry") queue.retry(id);
  else if (action === "show" && job.state === "done")
    reveal(destinations.get(id)!);
  else if (
    action === "remove" &&
    ["error", "cancelled", "done"].includes(job.state)
  ) {
    const folder = folders.get(id);
    if (folder) await clean(folder);
    folders.delete(id);
    queue.tasks.delete(id);
    destinations.delete(id);
    queue.jobs = queue.jobs.filter((j) => j.id !== id);
    queue.notify();
  } else throw Error("Acción no disponible.");
  res.json({});
});
const errors: ErrorRequestHandler = (err, req, res, next) => {
  if (!res.headersSent)
    res.status(400).json({
      error:
        err.code === "ENOSPC"
          ? "No hay suficiente espacio en disco."
          : err.message,
    });
};
app.use(errors);
const server = app.listen(port, host, () => console.log("Flux. " + origin));
server.requestTimeout = 0;
server.on("error", async (e) => {
  console.error(e);
  await clean(root);
  process.exit(1);
});
process.on("SIGINT", async () => {
  if (queue.active) queue.cancel(queue.active.id);
  await clean(root);
  process.exit();
});
