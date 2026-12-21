// A single static layer shared by both WebGL viewports. Redraw only on resize.
export function paintBackdrop(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d")!;
  function draw() {
    const scale = Math.min(devicePixelRatio, 1.5);
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    canvas.width = w * scale;
    canvas.height = h * scale;
    ctx.scale(scale, scale);
    const horizon = h * 0.605;
    let seed = 431;
    const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    const sky = ctx.createLinearGradient(0, 0, 0, horizon);
    ["#070822", "#111043", "#342078", "#8031a6", "#ed5baf"].forEach((c,i) => sky.addColorStop(i / 4, c));
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, horizon + 1);
    function glow(x: number, y: number, rx: number, ry: number, color: string) {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(rx, ry);
      const light = ctx.createRadialGradient(0,0,0,0,0,1);
      light.addColorStop(0, color);
      light.addColorStop(1, "transparent");
      ctx.fillStyle = light;
      ctx.fillRect(-1, -1, 2, 2);
      ctx.restore();
    }
    glow(0, horizon, w * .63, h * .66, "#007cff");
    glow(w, horizon, w * .55, h * .64, "#db178c");
    glow(w/2, horizon, w * .33, h * .43, "#ff8661");
    // Light cones from the edges of the rig.
    for (const side of [0, 1]) {
      ctx.save();
      if (side) { ctx.translate(w, 0); ctx.scale(-1, 1); }
      const beam = ctx.createLinearGradient(0,0,0,horizon);
      beam.addColorStop(0, "transparent");
      beam.addColorStop(.55, side ? "#ff86ed35" : "#52efff35");
      beam.addColorStop(1, "transparent");
      for (const [x, end, width] of [[-.04,.24,.11],[.06,.21,.045],[.41,.23,.067],[.45,.24,.012]]) {
        ctx.fillStyle = beam;
        ctx.beginPath();
        ctx.moveTo(x*w,0);
        ctx.lineTo(end*w,horizon);
        ctx.lineTo((end+width)*w,horizon);
        ctx.closePath(); ctx.fill();
      }
      ctx.restore();
    }
    for (let i = 0; i < w * h / 2700; i++) {
      const x = rand()*w, y = rand()*horizon, r = rand()**4;
      ctx.fillStyle = i % 3 ? "#ffffffa0" : "#7efaffab";
      ctx.fillRect(x,y,1+r,1+r);
      if (r > .86) {
        glow(x,y,10,10,"#ae9bff99");
        ctx.fillRect(x-4,y,9,1); ctx.fillRect(x,y-5,1,11);
      }
    }
    const radius = Math.min(h*.196, w*.162);
    const sun = ctx.createLinearGradient(0, horizon-2*radius,0,horizon);
    sun.addColorStop(0,"#ffe28e"); sun.addColorStop(.43,"#ff8e89"); sun.addColorStop(1,"#ff329e");
    ctx.save();
    ctx.beginPath(); ctx.arc(w/2, horizon-radius, radius, 0, Math.PI*2); ctx.clip();
    ctx.fillStyle = sun;
    ctx.fillRect(0,horizon-2*radius,w,radius*.7);
    for (let i = 0; i < 11; i++) {
      ctx.fillRect(0,horizon-radius*(1.28-i*.12),w,radius*(.1-i*.007));
    }
    ctx.restore();
    // Three layers of stepped rooftops with lit windows, antennae and neon trim.
    const unit = Math.max(2, Math.min(w/260,h/118));
    for (let layer = 0; layer < 3; layer++) {
      for (let x = -2; x < w;) {
        const edge = Math.min(1,Math.abs(x/w-.5)*3);
        const bw = unit * (3 + Math.floor(rand()*7) + layer*2);
        const y = horizon - unit*(2+rand()*9+edge*(3+rand()*22)*(1-layer*.28));
        ctx.fillStyle = ["#391c76a6", "#211455", "#0e0c34"][layer];
        ctx.fillRect(x,y,bw,horizon-y);
        if (rand() > .5) {
          ctx.fillRect(x+bw*.18,y-unit,bw*.6,unit+1);
          ctx.fillRect(x+bw*.25,y-4*unit,1.5,unit*4);
          ctx.fillStyle = "#ff8ad9"; ctx.fillRect(x+bw*.25,y-4*unit,2,2);
        }
        const neon = x < w*.5 ? "#45dfff" : "#ff63ce";
        if (rand() > .64) {
          ctx.fillStyle = neon+"85";
          ctx.fillRect(x,y,bw,1.5); ctx.fillRect(x,y,1.5,unit*4);
        }
        for (let wx=x+unit*.6; wx<x+bw-unit; wx+=unit*1.25) {
          for (let wy=y+unit; wy<horizon-unit; wy+=unit*1.6) {
            if (rand() > .38) continue;
            ctx.fillStyle = rand() > .6 ? neon+"9a" : "#a394ff58";
            ctx.fillRect(wx,wy,unit*.58,unit*.75);
          }
        }
        x += bw + (rand()-.45)*unit;
      }
    }
    const floor = ctx.createLinearGradient(0,horizon,0,h);
    floor.addColorStop(0,"#352072"); floor.addColorStop(.23,"#1f1555"); floor.addColorStop(1,"#09091f");
    ctx.fillStyle = floor; ctx.fillRect(0,horizon,w,h-horizon);
    const lights = ctx.createLinearGradient(0,0,w,0);
    lights.addColorStop(0,"#14cfff"); lights.addColorStop(.5,"#9980ff"); lights.addColorStop(1,"#ff41c6");
    ctx.strokeStyle = lights; ctx.fillStyle = lights;
    ctx.globalAlpha = .34;
    ctx.beginPath();
    for (let i=-24;i<=24;i++) {
      ctx.moveTo(w/2+i*w/45,horizon); ctx.lineTo(w/2+i*w/8,h);
    }
    for (let i=1;i<=10;i++) {
      const y=horizon+(h-horizon)*((1.33**i-1)/(1.33**10-1));
      ctx.moveTo(0,y); ctx.lineTo(w,y);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.fillRect(0,horizon-2,w,2);
    for (const side of [0,1]) {
      const c = side ? "#ff29c4" : "#00eaff";
      glow(w*(side?.75:.25),h*.77,w*.26,h*.23,c+"55");
      for (let i=0;i<7;i++) {
        const x = w*(side?1-(.02+i*.08):(.02+i*.08));
        glow(x,horizon,unit*6,unit*2,c);
        ctx.fillStyle = "#efefff";
        ctx.fillRect(x-unit,horizon-3,unit*2,3);
      }
    }
    const shade = ctx.createLinearGradient(0,0,0,h*.27);
    shade.addColorStop(0,"#080920"); shade.addColorStop(1,"transparent");
    ctx.fillStyle=shade; ctx.fillRect(0,0,w,h*.27);
  }
  new ResizeObserver(draw).observe(canvas);
  draw();
}
