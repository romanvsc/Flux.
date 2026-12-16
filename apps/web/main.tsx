import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/manrope/index.css";
import "./style.css";
import {
  ArrowRight,
  ArrowUp,
  Check,
  Clipboard,
  FileAudio,
  Film,
  Image as Photo,
  FolderOpen,
  Link2,
  LoaderCircle,
  Moon,
  Power,
  RefreshCw,
  Settings2,
  Sun,
  X,
} from "lucide-react";
import type { Media, Format, Job } from "../../packages/contracts/index.ts";
import { Editor } from "./Editor.tsx";
import type { Output } from "../../packages/contracts/index.ts";
import { video, audio } from "../../packages/domain/media.ts";

async function post(route: string, data: unknown, signal?: AbortSignal) {
  const file = data instanceof File;
  const res = await fetch("/api/" + route, {
    method: "POST",
    headers: {
      "X-Flux": "1",
      ...(file
        ? {
            "Content-Type": "application/octet-stream",
            "X-Name": encodeURIComponent(data.name),
          }
        : { "Content-Type": "application/json" }),
    },
    body: file ? data : JSON.stringify(data),
    signal,
  });
  const result = await res.json();
  if (!res.ok) throw Error(result.error);
  return result;
}
function Platforms() {
  return (
    <div className="platforms flex justify-center items-center">
      <span>
        <svg viewBox="0 0 24 24">
          <path
            fillRule="evenodd"
            d="M4 4.5Q12 3.5 20 4.5Q23 5 23 8V16Q23 19 20 19.5Q12 20.5 4 19.5Q1 19 1 16V8Q1 5 4 4.5M10 8.5V15.5L16 12Z"
          />
        </svg>
        YouTube
      </span>
      <span>
        <svg viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.2">
          <rect x="3" y="3" width="18" height="18" rx="5.5" fill="none" />
          <circle cx="12" cy="12" r="4.3" fill="none" />
          <circle cx="17.5" cy="6.8" r=".35" />
        </svg>
        Instagram
      </span>
      <span>
        <svg viewBox="0 0 24 24">
          <path d="M13 2h4c.3 3.4 2 5 5 5.4v4A10 10 0 0117 10v6a7 7 0 11-8-7v4a3.1 3.1 0 104 3z" />
        </svg>
        TikTok
      </span>
    </div>
  );
}
const states = {
  waiting: "En espera",
  downloading: "Descargando",
  processing: "Convirtiendo",
  done: "Listo",
  error: "Error",
  cancelled: "Cancelado",
};
function Activity({
  jobs,
  act,
}: {
  jobs: Job[];
  act: (action: string, id: string) => void;
}) {
  return jobs.length ? (
    <section className="jobs">
      <h2>
        Actividad <small>{jobs.length}</small>
      </h2>
      {jobs.map((j) => {
        const done = j.state === "done",
          failed = ["cancelled", "error"].includes(j.state),
          busy = !done && !failed;
        return (
          <article key={j.id} className="flex items-center gap-4">
            {done ? (
              <Check className="accent" />
            ) : busy ? (
              <LoaderCircle className="spin" />
            ) : (
              <RefreshCw />
            )}
            <div className="flex-1 min-w-0">
              <strong className="block truncate" title={j.name}>
                {j.name}
              </strong>
              <small role="status">
                {states[j.state]}{" "}
                {busy && j.progress != null ? j.progress + "%" : ""}
              </small>
              {j.error && <p className="error">{j.error}</p>}
              {busy && (
                <div className="track">
                  <div style={{ width: (j.progress || 0) + "%" }} />
                </div>
              )}
            </div>
            {done && (
              <button
                title="Mostrar en el Explorador"
                onClick={() => act("show", j.id)}
              >
                <FolderOpen />
              </button>
            )}
            {failed && (
              <button title="Reintentar" onClick={() => act("retry", j.id)}>
                <RefreshCw />
              </button>
            )}
            <button
              title={busy ? "Cancelar" : "Quitar de la lista"}
              onClick={() => act(busy ? "cancel" : "remove", j.id)}
            >
              <X />
            </button>
          </article>
        );
      })}
    </section>
  ) : null;
}
function App() {
  const [dark, setDark] = useState(localStorage.theme === "dark");
  const [media, setMedia] = useState<Media>();
  const [link, setLink] = useState("");
  const [jobs, setJobs] = useState<Job[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [drag, setDrag] = useState(false);
  const [online, setOnline] = useState(false);
  const [closed, setClosed] = useState(false);
  const input = useRef<HTMLInputElement>(null),
    picker = useRef<HTMLInputElement>(null),
    settings = useRef<HTMLDialogElement>(null),
    request = useRef<AbortController | null>(null);
  const [defaultFormat, prefer] = useState<Format>(
    localStorage.format || "mp4",
  );

  const [folder, setFolder] = useState("");
  const [version, setVersion] = useState("…");
  const [pending, setPending] = useState("");
  const [feedback, setFeedback] = useState("");
  async function configure(op: string) {
    setPending(op);
    setFeedback("");
    try {
      const data = await post("settings", { op });
      if (data.folder !== undefined) setFolder(data.folder);
      if (data.version) setVersion(data.version);
      if (op === "update") setFeedback("yt-dlp está al día.");
    } catch (e) {
      setFeedback((e as Error).message);
    } finally {
      setPending("");
    }
  }
  useEffect(() => {
    if (closed) return;
    const stream = new EventSource("/api/events");
    stream.onmessage = (e) => {
      setOnline(true);
      setJobs(JSON.parse(e.data));
    };
    stream.onerror = () => setOnline(false);
    return () => stream.close();
  }, [closed]);
  function theme() {
    const toggle = () => {
      document.documentElement.dataset.theme = localStorage.theme = dark
        ? "light"
        : "dark";
      flushSync(() => setDark(!dark));
    };
    if (
      !document.startViewTransition ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return toggle();
    document.startViewTransition(toggle);
  }
  function fail(e: unknown) {
    if ((e as Error).name !== "AbortError")
      setError(
        e instanceof TypeError
          ? "No se pudo conectar con Flux."
          : (e as Error).message,
      );
  }
  async function analyze(file?: File, url = link.trim()) {
    if (busy || media || request.current) return;
    if (!file && !url) {
      input.current?.focus();
      return;
    }
    const controller = (request.current = new AbortController());
    setError("");
    setBusy(file ? "Analizando archivo" : "Analizando enlace");
    try {
      const m: Media = await post(
        "analyze",
        file ?? { url },
        controller.signal,
      );
      setMedia(m);
    } catch (e) {
      fail(e);
    } finally {
      setBusy("");
      request.current = null;
    }
  }
  async function paste() {
    try {
      const url = (await navigator.clipboard.readText()).trim();
      setLink(url);
      if (url) void analyze(undefined, url);
      else input.current?.focus();
    } catch {
      input.current?.focus();
      setError("Pegá el enlace con Ctrl + V.");
    }
  }
  function reset() {
    setMedia(undefined);
    setLink("");
    setError("");
  }
  async function save(output: Output) {
    setBusy("Elegí dónde guardar");
    setError("");
    try {
      const result = await post("jobs", { id: media!.id, ...output });
      if (!result.cancelled) reset();
    } catch (e) {
      fail(e);
    } finally {
      setBusy("");
    }
  }
  async function act(action: string, id?: string) {
    setError("");
    try {
      await post("action", { action, id });
      if (action === "exit") setClosed(true);
    } catch (e) {
      fail(e);
    }
  }
  return (
    <main
      onDragOver={(e) => {
        e.preventDefault();
        if (!busy && !media) setDrag(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrag(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDrag(false);
        if (e.dataTransfer.files.length) void analyze(e.dataTransfer.files[0]);
        else void analyze(undefined, e.dataTransfer.getData("text").trim());
      }}
    >
      <header className="flex items-center justify-between">
        <h1>
          Flux<span>.</span>
        </h1>
        <div className="flex gap-4">
          <button
            className="round"
            title={dark ? "Tema claro" : "Tema oscuro"}
            onClick={theme}
          >
            {dark ? <Sun /> : <Moon />}
          </button>
          <button
            className="round"
            title="Ajustes"
            disabled={closed}
            onClick={() => {
              settings.current?.showModal();
              if (!pending) void configure("read");
            }}
          >
            <Settings2 />
          </button>
        </div>
      </header>
      {closed ? (
        <section className="panel text-center">
          Flux se cerró. Podés cerrar esta pestaña.
        </section>
      ) : (
        <>
          <section className={"panel " + (drag ? "drag" : "")}>
            {!media && !busy && (
              <>
                <form
                  className="link flex items-center"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void analyze();
                  }}
                >
                  <Link2 className="linkIcon" />
                  <input
                    aria-label="Enlace del video"
                    ref={input}
                    placeholder="Pegá un enlace acá"
                    value={link}
                    onChange={(e) => {
                      setLink(e.target.value);
                      setError("");
                    }}
                  />
                  {link ? (
                    <button className="primary" aria-label="Analizar enlace">
                      <ArrowRight />
                    </button>
                  ) : (
                    <button type="button" className="paste" onClick={paste}>
                      <Clipboard />
                      Pegar
                    </button>
                  )}
                </form>
                <div className="separator">o</div>
                <div className="drop text-center">
                  <div className="cloud" aria-hidden="true">
                    <svg viewBox="0 0 130 90">
                      <path d="M31 80a26 26 0 0 1-5-51A36 36 0 0 1 95 35a23 23 0 1 1 4 45Z" />
                    </svg>
                    <ArrowUp />
                  </div>
                  <h2>
                    {drag ? "Soltá el archivo acá" : "Arrastrá un archivo acá"}
                  </h2>
                  <p>Video, audio o imagen desde tu computadora</p>
                  <button
                    className="selectFile"
                    onClick={() => picker.current?.click()}
                  >
                    <FolderOpen />
                    Seleccionar archivo
                  </button>
                  <input
                    type="file"
                    hidden
                    ref={picker}
                    accept="video/*,audio/*,.png,.jpg,.jpeg,.webp,.avif,.mkv,.mov,.flac,.webm,.avi"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = "";
                      if (f) void analyze(f);
                    }}
                  />
                </div>
              </>
            )}
            {busy && !media && (
              <div role="status" className="loading">
                <LoaderCircle className="spin" />
                {busy}
                <button onClick={() => request.current?.abort()}>
                  Cancelar
                </button>
              </div>
            )}
            {media && (
              <div className="options">
                <div className="flex gap-4 items-center">
                  {media.thumbnail ? (
                    <img
                      referrerPolicy="no-referrer"
                      src={media.thumbnail}
                      alt=""
                    />
                  ) : media.image ? (
                    <Photo />
                  ) : media.video ? (
                    <Film />
                  ) : (
                    <FileAudio />
                  )}
                  <div className="min-w-0 flex-1">
                    <h2 className="truncate" title={media.title}>
                      {media.title}
                    </h2>
                    <small>
                      {[
                        media.platform,
                        media.width ? media.width + " × " + media.height : null,
                        media.duration
                          ? new Date(media.duration * 1000)
                              .toISOString()
                              .slice(11, 19)
                          : null,
                        media.size
                          ? (media.platform ? "≈ " : "") +
                            (media.size / 1048576).toFixed(1) +
                            " MB"
                          : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </small>
                  </div>
                  <button
                    title="Cambiar origen"
                    disabled={!!busy}
                    onClick={() => {
                      void post("discard", { id: media.id }).catch(fail);
                      reset();
                    }}
                  >
                    <X />
                  </button>
                </div>
                <Editor
                  key={media.id}
                  media={media}
                  preference={defaultFormat}
                  save={save}
                  busy={busy}
                  post={post}
                />
              </div>
            )}
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
          </section>
          {!online && (
            <p className="text-center mt-5" role="status">
              Conectando con el servicio local…
            </p>
          )}
          {!media && !busy && <Platforms />}
          <Activity jobs={jobs} act={act} />
        </>
      )}
      <dialog ref={settings} className="panel">
        <div className="flex justify-between items-center">
          <h2>
            Ajustes <small>v1.0</small>
          </h2>
          <button title="Cerrar" onClick={() => settings.current?.close()}>
            <X />
          </button>
        </div>
        <label>
          Formato predeterminado
          <select
            value={defaultFormat}
            onChange={(e) => {
              localStorage.format = e.target.value;
              prefer(e.target.value as Format);
            }}
          >
            {[...video, ...audio].map((f) => (
              <option key={f} value={f}>
                {f.toUpperCase()}
              </option>
            ))}
          </select>
        </label>
        <label>
          Resolución de video
          <select
            defaultValue={localStorage.resolution || "0"}
            onChange={(e) => (localStorage.resolution = e.target.value)}
          >
            {[0, 2160, 1440, 1080, 720, 480, 360].map((n) => (
              <option key={n} value={n}>
                {n ? n + "p" : "Original"}
              </option>
            ))}
          </select>
        </label>
        <label>
          Calidad MP3
          <select
            defaultValue={localStorage.bitrate || "320"}
            onChange={(e) => (localStorage.bitrate = e.target.value)}
          >
            {[320, 192, 128].map((n) => (
              <option key={n} value={n}>
                {n} kbps
              </option>
            ))}
          </select>
        </label>
        <section className="prefs">
          <strong>Carpeta de «Guardar como»</strong>
          <p className="folder">{folder || "Última carpeta de Windows"}</p>
          <button disabled={!!pending} onClick={() => void configure("folder")}>
            <FolderOpen />
            Elegir carpeta
          </button>
          {folder && (
            <button
              disabled={!!pending}
              onClick={() => void configure("reset")}
            >
              Restablecer
            </button>
          )}
        </section>
        <section className="prefs">
          <div className="flex items-center justify-between gap-2">
            <strong>
              yt-dlp <small>{version}</small>
            </strong>
            <button
              disabled={!!pending}
              onClick={() => void configure("update")}
            >
              {pending === "update" ? "Actualizando…" : "Actualizar"}
            </button>
          </div>
          <small role="status">{feedback}</small>
        </section>
        <p>
          Al cerrar la pestaña, la cola sigue activa. Al salir de Flux se limpia
          la actividad y se conservan tus archivos.
        </p>
        <button
          disabled={!!pending}
          onClick={() => {
            settings.current?.close();
            void act("exit");
          }}
        >
          <Power />
          Salir de Flux
        </button>
      </dialog>
    </main>
  );
}
document.documentElement.dataset.theme = localStorage.theme || "light";
createRoot(document.getElementById("root")!).render(<App />);
