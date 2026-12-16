export type Format =
  | "mp4"
  | "mov"
  | "webm"
  | "mp3"
  | "wav"
  | "gif"
  | "jpg"
  | "png"
  | "webp"
  | "avif";
export type Media = {
  id: string;
  title: string;
  image?: boolean;
  video: boolean;
  audio: boolean;
  width: number;
  height: number;
  duration: number;
  size: number;
  thumbnail?: string;
  platform?: string;
};
export type Output = {
  format: Format;
  quality: number;
  start?: number;
  end?: number;
  mute?: boolean;
  fps?: number;
  compress?: boolean;
  width?: number;
  height?: number;
};
export type State =
  "waiting" | "downloading" | "processing" | "done" | "error" | "cancelled";
export type Job = {
  id: string;
  name: string;
  state: State;
  progress: number | null;
  error?: string;
};
