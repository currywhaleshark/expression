import { inFrame } from "./occlusion";
import { facingCamera, type Point } from "./retarget";

// Walking towards the lens cuts off the head first, and without a head the pose model swaps
// left and right or loses the dancer. So the model gets a picture with room above the frame,
// and there the upper body photographed in the starting pose is drawn on top of the real
// hips. Pixels the camera saw are never covered, and the photo never leaves this page.

/** Pixels: a hip centre and how far below it the lower knee and the lower ankle are. */
type Body = { x: number; y: number; knee: number; ankle: number | null };
type Reference = { x: number; y: number; knee: number; ankle: number; crown: number; half: number };
export type Placement = { x: number; y: number; scale: number };

const HOLD_MS = 1000, TURN_MS = 300;

/** Room above the picture. A landscape frame becomes square, which costs the model no detail. */
export const roomAbove = (width: number, height: number) => Math.round(Math.max(width - height, height / 4));

function measure(p: Point[], width: number, height: number): Body | null {
  const seen = (i: number) => (p[i].visibility ?? 0) >= .5 && inFrame(p[i]);
  if (![23, 24, 25, 26].every(seen)) return null;
  const y = (p[23].y + p[24].y) / 2 * height;
  const knee = Math.max(p[25].y, p[26].y) * height - y;
  if (knee < height * .05) return null;
  return { x: (p[23].x + p[24].x) / 2 * width, y, knee,
    ankle: seen(27) && seen(28) ? Math.max(p[27].y, p[28].y) * height - y : null };
}

/** Where the missing upper body belongs, from the hips and legs the camera still sees. */
export class TopPlacer {
  reference: Reference | null = null;
  private last: Body | null = null;
  private scale = 1;
  private at = -Infinity;
  /** When the dancer last faced the camera. One odd reading must not end the filling-in. */
  private front = -Infinity;

  reset() { this.reference = this.last = null; this.at = this.front = -Infinity; }

  /** Takes the size of a dancer standing whole in the picture. False if this frame will not do. */
  learn(p: Point[], width: number, height: number) {
    const body = measure(p, width, height);
    const shoulder = (p[11].y + p[12].y) / 2 * height, nose = p[0].y * height;
    const neck = shoulder - nose, crown = nose - .8 * neck;
    // Hair just over the edge will do, a missing face will not. With the head cut off the model
    // still guesses a nose, but too close to the shoulders.
    if (!body?.ankle || shoulder < 0 || nose < .3 * neck || neck < .33 * (body.y - shoulder) || (p[0].visibility ?? 0) < .5) return false;
    this.reference = { x: body.x, y: body.y, knee: body.knee, ankle: body.ankle, crown: body.y - crown,
      half: Math.abs(p[11].x - p[12].x) * width * 1.3 };
    this.scale = 1;
    return true;
  }

  follow(p: Point[], world: Point[], width: number, height: number, time: number) {
    const body = measure(p, width, height), ref = this.reference;
    if (!body || !ref) return;
    const scale = body.ankle ? body.ankle / ref.ankle : body.knee / ref.knee;
    this.scale += .5 * (Math.max(.5, Math.min(3, scale)) - this.scale);
    this.last = body;
    this.at = time;
    if (facingCamera(world)) this.front = time;
  }

  /** Null while the head is in the picture, in a turn, or once the legs were lost for a while. */
  place(time: number): Placement | null {
    const { reference: ref, last } = this;
    if (!ref || !last || this.at - this.front > TURN_MS || time - this.at > HOLD_MS || last.y - this.scale * ref.crown > 4) return null;
    return { x: last.x, y: last.y, scale: this.scale };
  }
}

/** Beside a filled-in upper body the model may report the same dancer twice. */
export function sameDancer(people: Point[][]) {
  if (people.length !== 2) return false;
  const [a, b] = people.map(p => ({ x: (p[23].x + p[24].x) / 2, y: (p[23].y + p[24].y) / 2, torso: (p[23].y + p[24].y - p[11].y - p[12].y) / 2 }));
  return Math.hypot(a.x - b.x, a.y - b.y) < .25 * Math.max(a.torso, b.torso);
}

export function createTopFill() {
  const canvas = document.createElement("canvas"), photo = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { alpha: false })!, photoCtx = photo.getContext("2d", { alpha: false })!;
  const placer = new TopPlacer();
  let width = 0, height = 0, room = 0, photoLeft = 0;
  return {
    /** The picture for the model, and whether an upper body was added above it. */
    draw(video: HTMLVideoElement, time: number) {
      const w = video.videoWidth || 640, h = video.videoHeight || 480;
      if (w !== width || h !== height) {
        width = w; height = h; room = roomAbove(w, h);
        canvas.width = w;
        canvas.height = h + room;
        placer.reset();
      }
      ctx.fillStyle = "#cdcdc8";
      ctx.fillRect(0, 0, w, room);
      const at = placer.place(time), ref = placer.reference;
      if (at && ref) {
        ctx.drawImage(photo, at.x - (ref.x - photoLeft) * at.scale, room + at.y - photo.height * at.scale,
          photo.width * at.scale, photo.height * at.scale);
      }
      ctx.drawImage(video, 0, room, w, h);
      return { canvas, filled: !!at };
    },
    /** Landmarks from the taller picture back to the camera's own: above the frame y is negative. */
    toFrame(people: Point[][]) {
      const total = height + room;
      return people.map(p => p.map(q => ({ ...q, y: (q.y * total - room) / height })));
    },
    /** Call with each reading. `standing` marks one good enough to photograph. */
    follow(p: Point[], world: Point[], time: number, standing: boolean) {
      if (!placer.reference && standing && facingCamera(world) && placer.learn(p, width, height)) {
        const { x, y, half } = placer.reference!;
        photoLeft = Math.max(0, Math.floor(x - half));
        photo.width = Math.max(1, Math.min(width, Math.ceil(x + half)) - photoLeft);
        photo.height = Math.max(1, Math.round(y));
        photoCtx.drawImage(canvas, photoLeft, room, photo.width, photo.height, 0, 0, photo.width, photo.height);
      }
      placer.follow(p, world, width, height, time);
    },
    reset: () => placer.reset(),
  };
}
