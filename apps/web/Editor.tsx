import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Camera,
  Film,
  LoaderCircle,
  Music2,
  Play,
  RotateCcw,
  Scissors,
  Settings2,
  Video,
} from "lucide-react";
import type { Media, Output, Format } from "../../packages/contracts/index.ts";
import {
  images,
  video,
  audio,
  qualities,
} from "../../packages/domain/media.ts";
import "./editor.css";
type Preview = {
  file: string;
  frames: boolean;
  wave: boolean;
  duration: number;
};
type Props = {
  media: Media;
  preference: Format;
  save: (o: Output) => void;
  busy: string;
  post: (
    route: string,
    data: unknown,
    signal?: AbortSignal,
  ) => Promise<Preview>;
};
function clock(seconds: number) {
  const t = Math.round(seconds * 100);
  return (
    [Math.floor(t / 6000), Math.floor(t / 100) % 60]
      .map((n) => String(n).padStart(2, "0"))
      .join(":") +
    "." +
    String(t % 100).padStart(2, "0")
  );
}
export function Editor({ media: m, preference, save, busy, post }: Props) {
  const initial = m.image
    ? "png"
    : (audio.includes(preference) ? m.audio : m.video)
      ? preference
      : m.video
        ? "mp4"
        : "mp3";
  function preferred(f: Format) {
    const q =
      f === "mp3"
        ? Number(localStorage.bitrate)
        : video.includes(f)
          ? Number(localStorage.resolution)
          : 0;
    return qualities(m, f).includes(q) ? q : f === "mp3" ? 320 : 0;
  }
  const [format, setFormat] = useState<Format>(initial);
  const [quality, setQuality] = useState(() => preferred(initial));
  const [start, setStart] = useState(0),
    [end, setEnd] = useState<number>();
  const [current, setCurrent] = useState(0);
  const [preview, setPreview] = useState<Preview>();
  const [open, setOpen] = useState(
      !m.platform &&
        (m.image || (m.size < 512 * 1024 * 1024 && m.duration < 900)),
    ),
    [failed, setFailed] = useState(false);
  const [mute, setMute] = useState(false),
    [compress, setCompress] = useState(false);
  const [fps, setFps] = useState(0),
    [width, setWidth] = useState(""),
    [height, setHeight] = useState("");
  const player = useRef<HTMLVideoElement>(null);
  const duration = preview?.duration || m.duration || 0;
  const finish = Math.min(end ?? duration, duration);
  const still = images.includes(format),
    movie = video.includes(format),
    sound = audio.includes(format),
    gif = format === "gif";
  const frame = still && !m.image;
  const base = "/api/preview/" + m.id + "/";
  const cropped = start > 0 || finish < duration;
  useEffect(() => {
    if (!open || preview) return;
    const controller = new AbortController();
    setFailed(false);
    post("preview", { id: m.id }, controller.signal)
      .then(setPreview)
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [open, preview, m.id, post]);
  function seek(n: number) {
    const t = Math.min(Math.max(n, 0), duration);
    setCurrent(t);
    if (player.current) {
      player.current.pause();
      player.current.currentTime = t;
    }
  }
  function select(f: Format) {
    setQuality((width || height) && video.includes(f) ? 0 : preferred(f));
    setFormat(f);
    if (images.includes(f) || f === "gif") setOpen(true);
  }
  function exportFile() {
    player.current?.pause();
    const options: Output = { format, quality };
    if (frame)
      options.start = Math.min(
        player.current?.currentTime ?? current,
        Math.max(0, duration - 0.05),
      );
    else if (cropped) {
      options.start = start;
      options.end = finish;
    }
    if (!sound) {
      options.compress = compress;
      if (width) options.width = Number(width);
      if (height) options.height = Number(height);
      if (movie) options.mute = mute;
      if ((movie || gif) && fps) options.fps = fps;
    }
    save(options);
  }
  const categories = [
    ...(m.video
      ? [{ name: "Video", icon: Video, f: "mp4" as const, on: movie }]
      : []),
    ...(m.audio
      ? [{ name: "Audio", icon: Music2, f: "mp3" as const, on: sound }]
      : []),
    ...(m.video
      ? [
          { name: "GIF", icon: Film, f: "gif" as const, on: gif },
          { name: "Fotograma", icon: Camera, f: "png" as const, on: still },
        ]
      : []),
  ];
  const label = m.image
    ? "imagen"
    : frame
      ? "fotograma"
      : gif
        ? "GIF"
        : sound
          ? "audio"
          : "video";
  return (
    <fieldset disabled={!!busy} className="editor">
      {!open && (
        <button className="openEditor" onClick={() => setOpen(true)}>
          <Scissors />
          Previsualizar y recortar
        </button>
      )}
      {open && !preview && (
        <div className="preparing" role="status">
          {failed ? (
            "No se pudo preparar la vista previa."
          ) : (
            <>
              <LoaderCircle className="spin" />
              Preparando vista previa…
            </>
          )}
          <button onClick={() => setOpen(false)}>
            {failed ? "Cerrar" : "Cancelar"}
          </button>
        </div>
      )}
      {preview && (
        <div className="viewer">
          {m.image ? (
            <img className="photo" src={base + preview.file} alt={m.title} />
          ) : (
            <video
              className={m.video ? "picture" : "audioPlayer"}
              playsInline
              controls
              ref={player}
              src={base + preview.file}
              muted={(movie && mute) || gif}
              onTimeUpdate={(e) => {
                const p = e.currentTarget;
                setCurrent(p.currentTime);
                if (!frame && !p.paused && p.currentTime >= finish) {
                  p.pause();
                  p.currentTime = finish;
                }
              }}
              onPlay={(e) => {
                const p = e.currentTarget;
                if (
                  !frame &&
                  (p.currentTime < start || p.currentTime >= finish)
                )
                  p.currentTime = start;
              }}
            />
          )}
        </div>
      )}
      {!m.image && duration > 0 && (
        <div className="cut">
          <div className="readout">
            <strong>
              {frame ? "Fotograma" : cropped ? "Recorte" : "Duración"}{" "}
              <span>{clock(frame ? current : finish - start)}</span>
            </strong>
            {cropped && !frame && (
              <button
                onClick={() => {
                  setStart(0);
                  setEnd(undefined);
                  seek(0);
                }}
              >
                <RotateCcw />
                Restablecer
              </button>
            )}
            {preview && !frame && (
              <button
                onClick={() => {
                  seek(start);
                  void player.current?.play();
                }}
              >
                <Play />
                Probar
              </button>
            )}
          </div>
          <div className="timeline">
            {preview?.frames && <img alt="" src={base + "strip.jpg"} />}
            {preview?.wave && (
              <img alt="Onda de audio" src={base + "wave.png"} />
            )}
            <input
              className="scrub"
              aria-label="Posición"
              type="range"
              min={0}
              max={duration}
              step="0.001"
              value={current}
              onChange={(e) => seek(+e.target.value)}
            />
            <i style={{ left: (current / duration) * 100 + "%" }} />
            {!frame && (
              <>
                <div
                  className="outside"
                  style={{ width: (start / duration) * 100 + "%" }}
                />
                <div
                  className="outside"
                  style={{
                    right: 0,
                    width: (1 - finish / duration) * 100 + "%",
                  }}
                />
                <div
                  className="selection"
                  style={{
                    left: (start / duration) * 100 + "%",
                    right: (1 - finish / duration) * 100 + "%",
                  }}
                />
                {["Inicio", "Fin"].map((label, i) => (
                  <input
                    key={label}
                    aria-label={label + " del recorte"}
                    className={"handle " + (i ? "last" : "first")}
                    type="range"
                    min={0}
                    max={duration}
                    step="0.001"
                    value={i ? finish : start}
                    onChange={(e) => {
                      const t = i
                        ? Math.min(
                            duration,
                            Math.max(start + 0.01, +e.target.value),
                          )
                        : Math.max(0, Math.min(finish - 0.01, +e.target.value));
                      if (i) setEnd(t);
                      else setStart(t);
                      seek(t);
                    }}
                  />
                ))}
              </>
            )}
          </div>
          <div className="times">
            {frame ? (
              <label>
                Segundo
                <input
                  type="number"
                  min={0}
                  max={duration}
                  step=".01"
                  value={Number(current.toFixed(3))}
                  onChange={(e) => seek(+e.target.value)}
                />
              </label>
            ) : (
              <>
                <label>
                  Inicio (s)
                  <input
                    type="number"
                    min={0}
                    max={finish}
                    step=".01"
                    value={Number(start.toFixed(3))}
                    onChange={(e) => {
                      const t = Math.max(
                        0,
                        Math.min(finish - 0.01, +e.target.value),
                      );
                      setStart(t);
                      seek(t);
                    }}
                  />
                </label>
                <label>
                  Fin (s)
                  <input
                    type="number"
                    min={start}
                    max={duration}
                    step=".01"
                    value={Number(finish.toFixed(3))}
                    onChange={(e) => {
                      const t = Math.min(
                        duration,
                        Math.max(start + 0.01, +e.target.value),
                      );
                      setEnd(t);
                      seek(t);
                    }}
                  />
                </label>
              </>
            )}
          </div>
        </div>
      )}
      {categories.length > 1 && (
        <div className="group modes">
          {categories.map(({ name, icon: Icon, f, on }) => (
            <button key={name} aria-pressed={on} onClick={() => select(f)}>
              <Icon />
              {name}
            </button>
          ))}
        </div>
      )}
      {!gif && (
        <div className="group formats">
          {(still ? images : movie ? video : audio).map((f) => (
            <button
              key={f}
              aria-pressed={format === f}
              onClick={() => select(f)}
            >
              {f.toUpperCase()}
            </button>
          ))}
        </div>
      )}
      {(movie || sound) && (
        <label className="flex items-center justify-between">
          Calidad
          <select
            value={quality}
            onChange={(e) => {
              setQuality(+e.target.value);
              setWidth("");
              setHeight("");
            }}
          >
            {qualities(m, format).map((q) => (
              <option key={q} value={q}>
                {q
                  ? q + (movie ? "p" : " kbps")
                  : movie
                    ? width || height
                      ? "Personalizada"
                      : "Original"
                    : "PCM 16 bits"}
              </option>
            ))}
          </select>
        </label>
      )}
      {!sound && (
        <details className="advanced">
          <summary>
            <Settings2 />{" "}
            {still
              ? "Tamaño y compresión"
              : gif
                ? "Tamaño, FPS y compresión"
                : "Tamaño, FPS y compresión"}
          </summary>
          <div className="sizes">
            <label>
              Ancho
              <input
                type="number"
                min="2"
                max="8192"
                placeholder={gif ? "640" : String(m.width || "Auto")}
                value={width}
                onChange={(e) => {
                  setQuality(0);
                  setWidth(e.target.value);
                }}
              />
            </label>
            <label>
              Alto
              <input
                type="number"
                min="2"
                max="8192"
                placeholder="Auto"
                value={height}
                onChange={(e) => {
                  setQuality(0);
                  setHeight(e.target.value);
                }}
              />
            </label>
            {!still && (
              <label>
                FPS
                <input
                  type="number"
                  min="1"
                  max="120"
                  placeholder={gif ? "12" : "Original"}
                  value={fps || ""}
                  onChange={(e) => setFps(+e.target.value)}
                />
              </label>
            )}
          </div>
          <small>
            Completá una sola dimensión para conservar la proporción.
            {movie ? " Usá valores pares." : ""}
          </small>
          <label>
            <input
              type="checkbox"
              checked={compress}
              onChange={(e) => setCompress(e.target.checked)}
            />
            Mayor compresión
          </label>
          {movie && m.audio && (
            <label>
              <input
                type="checkbox"
                checked={mute}
                onChange={(e) => setMute(e.target.checked)}
              />
              Quitar audio
            </label>
          )}
        </details>
      )}
      {gif && finish - start > 30 && (
        <p>
          Un GIF largo puede ocupar mucho espacio. Probá con un recorte de pocos
          segundos.
        </p>
      )}
      <button className="primary save" onClick={exportFile}>
        {busy || "Guardar " + label}
        <ArrowRight />
      </button>
    </fieldset>
  );
}
