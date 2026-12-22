import { sampleDance, type DanceCount } from "./dance-motion";
import type { Baseline, Motion, Observation, Recognition } from "./dance-recognition";

export const textbookIds = ["conga","crossPoint","hully","pivot"] as const;
export type TextbookStep = typeof textbookIds[number];
export const isTextbookStep = (id: string): id is TextbookStep => textbookIds.some(step => step === id);

type Channel = "left" | "right" | "depth" | "lift" | "turn";
const channels: Record<TextbookStep, Channel[]> = {
  conga: ["depth","lift"], crossPoint: ["left","right"], hully: ["left","right"], pivot: ["turn","lift"],
};
type Features = Record<Channel, number> & { span: number };
const range = (a: number[]) => Math.max(...a) - Math.min(...a);

// Compare the direction and shape independently of stride size. A constant channel
// supplies no evidence, even when it happens to be close to the expected mean.
function similarity(a:number[], b:number[]) {
  const mean = (v:number[]) => v.reduce((sum,n)=>sum+n,0)/v.length;
  const ma=mean(a), mb=mean(b);
  let aa=0, bb=0, ab=0;
  for (let i=0;i<a.length;i++) {
    const x=a[i]-ma,y=b[i]-mb;
    aa+=x*x; bb+=y*y; ab+=x*y;
  }
  return ab/Math.sqrt(aa*bb || 1);
}
function angle(value:number) { return Math.atan2(Math.sin(value),Math.cos(value)); }

// Good only. Require travel toward/away from the lens AND alternating steps.
// Average half-beat windows so a lifted foot or one noisy frame can't decide
// direction. The fourth beat is a toe tap, not another full walking stride.
function shortWalk(path: Features[], direction: number, firstRight: boolean) {
  function average(key: "span" | "depth" | "lift", center: number) {
    let total = 0;
    for (let i = center - 2; i <= center + 2; i++) total += path[i][key];
    return total / 5;
  }
  const start = average("span", 2), end = average("span", 30);
  if (!(start > 0 && end > 0 && direction * (end - start) >= 0.04 * start)) return false;
  const lead = firstRight ? 1 : -1;
  function alternating(key: "depth" | "lift", first: number, sign: number, minimum: number) {
    const middle = average(key, first + 8);
    const outer = sign * average(key, first), last = sign * average(key, first + 16);
    // A single peak on the middle beat is not three steps.
    return Math.min(outer, last) - sign * middle >= minimum &&
      Math.max(outer - sign * average(key, 2), last - sign * average(key, 30)) >= minimum * .25;
  }
  // Depth peaks at each landing, height midway through the step. Either
  // can be unreliable on a front camera, especially with low foot lifts.
  return alternating("depth", 8, lead * direction, .12) || alternating("lift", 4, lead, .07);
}

export function recognizeTextbook(step:TextbookStep, counts:DanceCount[], base:Baseline, frames:Observation[],
  start:number, period:number, relaxed = false): Recognition {
  const answer = (verdict:Recognition["verdict"], timingShift?:number): Recognition => ({verdict,offsets:[],timingShift});
  const lateral = step==="crossPoint" || step==="hully";
  const samples = frames.flatMap(f=>f.motion && (step==="pivot" || (lateral || relaxed ? f.motion.anklesVisible : f.motion.bothFeet)) ?
    [{t:(f.t-start)/period, ...f.motion}] : []);
  const times = Array.from({length:33},(_,i)=>i/8);
  const axes=channels[step];
  const heading=counts[0].fromYaw;
  const target = times.map(t=>{
    const p=sampleDance(counts,t);
    return {left:-p.left.x/.4,right:-p.right.x/.4,depth:(p.right.z-p.left.z)/.4,
      lift:(p.right.y-p.left.y)/.4,turn:angle(p.yaw-heading)};
  });
  function features(m:Motion):Features {
    return {left:m.left/base.width,right:m.right/base.width,depth:m.depth,lift:m.lift,
      turn:angle(m.yaw-heading),span:m.span ?? 0};
  }
  // A missed frame on a slow tablet can span most of one beat. Never
  // interpolate across a full walking step, even on the Good-only retry.
  const maxGap = !relaxed ? Math.min(.58,430/period) :
    step === "conga" ? Math.min(.96,720/period) : Math.min(.82,580/period);
  function at(t:number) {
    let lo=0, hi=samples.length-1;
    while(hi-lo>1){const mid=(lo+hi)>>1;if(samples[mid].t<t)lo=mid;else hi=mid;}
    const a=samples[lo], b=samples[hi];
    if (!a || !b || t<a.t-.13 || t>b.t+.13 || b.t-a.t>maxGap) return null;
    const fraction=Math.max(0,Math.min(1,(t-a.t)/(b.t-a.t||1)));
    const x=features(a), y=features(b);
    for(const key of Object.keys(x) as (keyof Features)[]) x[key] += (key==="turn"?angle(y[key]-x[key]):y[key]-x[key])*fraction;
    return x;
  }
  const core=times.map(at);
  if(core.some(x=>!x))return answer("인식 불확실");
  const still = (Object.keys(target[0]) as Channel[]).every(key=>range(core.map(p=>p![key]))<.19);
  if(still && !(relaxed && step==="conga"))return answer("정지");
  let best=-Infinity, offset=0, visible=false;
  let walkShift: number | undefined;
  for(let k=-4;k<=15;k++){
    const shift=k/10, path=times.map(t=>at(t+shift));
    if(path.some(x=>!x || axes.some(key=>!Number.isFinite(x[key]))))continue;
    visible=true;
    const observed=path as Features[];
    if(step==="pivot"){
      const lifting=samples.filter(p=>p.t>=shift+1 && p.t<=shift+3.15 && p.bothFeet);
      const planted=samples.filter(p=>p.t>=shift && p.t<=shift+4 && p.pivotFoot);
      if(lifting.length<3 || planted.length<6 || Math.max(...lifting.map(p=>p.lift))<.23 ||
        range(planted.map(p=>p.left/base.width))>.57)continue;
      if(Math.abs(observed[0].turn)>.7 || Math.abs(angle(observed[32].turn-target[32].turn))>.7 ||
        Math.abs(angle(observed[32].turn-observed[0].turn))<.85)continue;
    } else {
      // The pose model can swap left and right for a few frames (fast arm swings do it),
      // which reads as facing backwards. Only a sustained turn rules the phrase out.
      const inside=samples.filter(p=>p.t>shift+.3 && p.t<shift+3.8);
      if(inside.filter(p=>Math.abs(angle(p.yaw))>1.05).length>Math.max(2,inside.length*.12))continue;
    }
    if(step==="crossPoint"){
      // For Good, allow one clear crossing or two close approaches. Still
      // require the sideways points, forward/back direction and depth pattern.
      const gaps = [8,24].map(i=>Math.min(...observed.slice(i-2,i+3).map(p=>p.right-p.left)));
      const crossed = gaps.filter(g=>g<.04).length;
      if (crossed < 2 && !(relaxed && (crossed === 1 || gaps.every(g=>g<=.30)))) continue;
      const direction=counts[0].action==="crossBackTravel"?-1:1;
      const endpoints=samples.filter(p=>p.t>=shift && p.t<=shift+4);
      if(endpoints.length<2 || direction*(endpoints.at(-1)!.floorY-endpoints[0].floorY)/base.width<-.08)continue;
      if(similarity(target.map(p=>p.depth),observed.map(p=>p.depth))<.15)continue;
    }
    if(step==="hully"){
      const side=counts[0].foot==="right"?1:-1;
      const advance=side*((observed[32].right+observed[32].left)-(observed[0].right+observed[0].left))/2;
      if(advance<(relaxed ? .36 : .60) || observed.filter(p=>p.right-p.left<-.08).length>4)continue;
    }
    if(step==="conga"){
      const initial=samples.find(p=>p.t>=shift-.06);
      const final=samples.find(p=>p.t>=shift+3.94);
      const sign=counts[0].action==="forward"?1:-1;
      if(range(observed.map(p=>(p.right+p.left)/2))>(relaxed ? .90 : .72) ||
        observed.filter(p=>p.right-p.left<-.08).length>4)continue;
      if(relaxed && Math.abs(shift) <= .6 && (walkShift === undefined || Math.abs(shift) < Math.abs(walkShift))
        && shortWalk(observed, sign, counts[0].foot === "right")) walkShift = shift;
      if(still || !initial || !final || sign*(final.floorY-initial.floorY)/base.width<-.08)continue;
    }
    const scores=axes.map(key=>{
      if(step==="conga" && key==="depth"){
        // Monocular forward/backward estimates can settle after the visible foot
        // lift. Match the same alternating strides within this phrase only.
        const expected=target.map(p=>p.depth), actual=observed.map(p=>p.depth);
        if(range(actual)<(relaxed ? .13 : .19))return -1;
        let match=similarity(expected,actual);
        for(let lag=1;lag<=2;lag++){
          match=Math.max(match,similarity(expected.slice(0,-lag),actual.slice(lag)));
        }
        return match;
      }
      if(step==="pivot" && key==="lift"){
        // In profile the far ankle can be hidden. Only time a knee lift from
        // frames with both legs visible; the shoulder turn spans the full phrase.
        const clear=samples.filter(p=>p.bothFeet && p.t>=shift && p.t<=shift+4);
        const heights=clear.map(p=>p.lift);
        const reference=clear.map(p=>target[Math.round((p.t-shift)*8)].lift);
        if(clear.length<4 || range(reference)<.18)return 0;
        return similarity(reference,heights);
      }
      const values=observed.map(p=>p[key]);
      const minimum = key==="turn" ? .7 : relaxed && key==="lift" ? .08 : .19;
      if(range(values)<minimum)return -1;
      return similarity(target.map(p=>p[key]),values);
    });
    // Depth order distinguishes the alternating forward strides. Foot height is
    // secondary because monocular depth can bias the inferred floor plane.
    if(step==="conga" || step==="pivot" ? scores[0]<(relaxed ? .52 : .58) || scores[1]<-.1 : Math.min(...scores)<.30)continue;
    const score=step==="conga" || step==="pivot" ? .78*scores[0]+.22*scores[1] : scores.reduce((a,b)=>a+b,0)/scores.length;
    if(score>best){best=score;offset=shift;}
  }
  if(!visible)return answer("인식 불확실");
  if(walkShift !== undefined && best < .54)return answer("동작 성공", walkShift);
  if(still)return answer("정지");
  if(best<(relaxed ? .54 : .62))return answer("동작 다시 확인");
  return answer(Math.abs(offset)<=.35?"정박":Math.abs(offset-1)<=.35?"한 박 늦음":"박자 다시 확인",offset);
}
