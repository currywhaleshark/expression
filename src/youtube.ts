// A YouTube video as the music, through YouTube's own embedded player (IFrame Player API).
// The page never touches the audio itself, so the beat cannot be detected: it is tapped in.

type YTPlayer = {
  getCurrentTime(): number; getDuration(): number; getPlayerState(): number;
  getVideoData?(): { title?: string } | undefined;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  playVideo(): void; pauseVideo(): void; setVolume(volume: number): void; destroy(): void;
};
type YTApi = { Player: new (element: HTMLElement, options: Record<string, unknown>) => YTPlayer };
declare global {
  interface Window { YT?: YTApi; onYouTubeIframeAPIReady?: () => void }
}

const PLAYING = 1, ENDED = 0;

/** The 11-character video id in a YouTube link (watch, youtu.be, shorts, embed, live), or the id itself. */
export function videoId(text: string): string | null {
  const trimmed = text.trim();
  if (/^[\w-]{11}$/.test(trimmed)) return trimmed;
  let url: URL;
  try { url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`); } catch { return null; }
  const host = url.hostname.replace(/^(www|m|music)\./, "");
  const id = host === "youtu.be" ? url.pathname.slice(1).split("/")[0]
    : host === "youtube.com" || host === "youtube-nocookie.com"
      ? url.searchParams.get("v") ?? url.pathname.match(/^\/(?:shorts|embed|live|v)\/([^/?]+)/)?.[1] ?? ""
      : "";
  return /^[\w-]{11}$/.test(id) ? id : null;
}

let api: Promise<YTApi> | null = null;
function loadApi(): Promise<YTApi> {
  return api ??= new Promise((resolve, reject) => {
    if (window.YT?.Player) return resolve(window.YT);
    const earlier = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { earlier?.(); resolve(window.YT!); };
    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    script.onerror = () => { api = null; reject(new Error("youtube-api")); };
    document.head.append(script);
  });
}

export type Video = {
  id: string;
  title: string;
  /** Length in seconds, or 0 when YouTube has not said. */
  duration: number;
  /** Seeks to `seconds` and plays. */
  playFrom(seconds: number): void;
  /** Stops at once, or fades out over `fade` seconds. */
  pause(fade?: number): void;
  /** Where the video is at performance.now() time `now`, in seconds. */
  mediaTime(now: number): number;
  /** Playing right now, so mediaTime is moving. */
  playing(): boolean;
  /** Asked to play a while ago but still not playing: the browser wants a tap on the player. */
  blocked(): boolean;
  destroy(): void;
};

// Error codes 101 and 150 mean the owner does not allow playing the video on other sites.
export class VideoError extends Error {
  constructor(public code: number) { super(`youtube-${code}`); }
  get embeddingOff() { return this.code === 101 || this.code === 150; }
}

export async function openVideo(holder: HTMLElement, id: string, onError: (error: VideoError) => void): Promise<Video> {
  const YT = await loadApi();
  const mount = document.createElement("div");
  holder.replaceChildren(mount);
  let ready = false;
  const player = await new Promise<YTPlayer>((resolve, reject) => {
    const timeout = window.setTimeout(() => reject(new VideoError(0)), 15000);
    const made: YTPlayer = new YT.Player(mount, {
      width: "100%", height: "100%", videoId: id, host: "https://www.youtube-nocookie.com",
      playerVars: { playsinline: 1, rel: 0, fs: 0, origin: location.origin },
      events: {
        onReady: () => { clearTimeout(timeout); ready = true; resolve(made); },
        onError: (event: { data: number }) => {
          clearTimeout(timeout);
          const error = new VideoError(event.data);
          if (ready) onError(error); else reject(error);
        },
      },
    });
  });
  // An embedding refusal can arrive a moment after "ready".
  await new Promise(resolve => setTimeout(resolve, 600));

  // getCurrentTime() may only be refreshed a few times a second. The newest reading is the one
  // where "now minus media time" is smallest, so that minimum over a short window is the clock.
  let samples: number[] = [], zero: number | null = null, frozen = 0, asked = 0, fading = 0;
  const watch = window.setInterval(() => {
    const state = player.getPlayerState(), now = performance.now();
    if (state === PLAYING) {
      const sample = now - player.getCurrentTime() * 1000;
      if (samples.length && Math.abs(sample - samples[samples.length - 1]) > 200) samples = []; // a seek
      samples.push(sample);
      if (samples.length > 30) samples.shift();
      zero = Math.min(...samples);
      asked = 0;
    } else if (state !== ENDED && zero !== null) {
      // Paused or buffering: the clock stands still where it was.
      frozen = (now - zero) / 1000;
      zero = null;
      samples = [];
    }
  }, 50);

  return {
    id,
    title: player.getVideoData?.()?.title || "유튜브 영상",
    duration: player.getDuration() || 0,
    playFrom(seconds) {
      clearInterval(fading);
      player.setVolume(100);
      samples = []; zero = null; frozen = seconds; asked = performance.now();
      player.seekTo(seconds, true);
      player.playVideo();
    },
    pause(fade = 0) {
      asked = 0;
      clearInterval(fading);
      if (fade <= 0) return player.pauseVideo();
      const started = performance.now();
      fading = window.setInterval(() => {
        const left = 1 - (performance.now() - started) / (fade * 1000);
        if (left > 0) return player.setVolume(Math.round(100 * left));
        clearInterval(fading);
        player.pauseVideo();
        player.setVolume(100);
      }, 100);
    },
    mediaTime: now => (zero === null ? frozen : (now - zero) / 1000),
    playing: () => zero !== null,
    blocked: () => asked > 0 && performance.now() - asked > 3000,
    destroy() {
      clearInterval(watch);
      clearInterval(fading);
      player.destroy();
      holder.replaceChildren();
    },
  };
}
