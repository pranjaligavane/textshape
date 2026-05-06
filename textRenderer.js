/**
 * textRenderer.js — Dense interior fill (reference-style)
 */
const TextRenderer = (() => {

  const canvas = document.getElementById('mainCanvas');
  const ctx    = canvas.getContext('2d');

  let animFrameId = null;
  let isAnimating = false;
  let audioCtx = null, analyser = null, audioActive = false;
  let bgTick = 0;

  // Tighter density = more text characters per row/col
  const LINE_MULT = { tight: 1.05, medium: 1.25, loose: 1.9 };
  const CHAR_MULT = { tight: 1.0,  medium: 1.15, loose: 1.7 };

  function render(cfg) {
    const { mask, maskW, maskH, bgType, bgColor, gradFrom, gradTo, gradStyle, bgAnim,
            text, font, fontSize, textColor, effect, density, direction,
            layered, fadeProgress } = cfg;

    const W = maskW || 800, H = maskH || 800;
    canvas.width = W; canvas.height = H;

    _drawBg(W, H, bgType, bgColor, gradFrom, gradTo, gradStyle, bgAnim);
    if (!mask || !text) return;
    if (layered) {
      ctx.save(); ctx.globalAlpha = 0.06; ctx.fillStyle = '#fff';
      _fillMask(mask, W, H, text, font, Math.max(6, fontSize-3), textColor, 'none', 'tight', 'horizontal', 1);
      ctx.restore();
    }
    _fillMask(mask, W, H, text, font, fontSize, textColor, effect, density, direction,
              fadeProgress !== undefined ? fadeProgress : 1);
  }

  function _drawBg(W, H, type, solid, gFrom, gTo, gStyle, anim) {
    ctx.clearRect(0, 0, W, H);
    if (type === 'solid') {
      ctx.fillStyle = solid; ctx.fillRect(0, 0, W, H);
    } else if (type === 'gradient') {
      const gr = gStyle === 'radial'
        ? ctx.createRadialGradient(W/2,H/2,0,W/2,H/2,Math.max(W,H)/2)
        : ctx.createLinearGradient(0,0,W,H);
      gr.addColorStop(0, gFrom); gr.addColorStop(1, gTo);
      ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H);
    } else { _animBg(W, H, anim); }
  }

  function _animBg(W, H, anim) {
    bgTick++;
    const t = bgTick / 60;
    if (anim === 'shimmer') {
      const gr = ctx.createLinearGradient(0,0,W,H);
      const p = (Math.sin(t*0.5)+1)/2;
      gr.addColorStop(0,`hsl(${260+p*40},60%,10%)`);
      gr.addColorStop(0.5,`hsl(${280+p*40},70%,18%)`);
      gr.addColorStop(1,`hsl(${320+p*30},60%,10%)`);
      ctx.fillStyle=gr; ctx.fillRect(0,0,W,H);
      const sx=((t*0.3)%1.5-0.25)*W;
      const sg=ctx.createLinearGradient(sx-60,0,sx+60,0);
      sg.addColorStop(0,'rgba(255,255,255,0)'); sg.addColorStop(0.5,'rgba(255,255,255,0.05)'); sg.addColorStop(1,'rgba(255,255,255,0)');
      ctx.fillStyle=sg; ctx.fillRect(0,0,W,H);
    } else if (anim === 'nebula') {
      ctx.fillStyle='#050510'; ctx.fillRect(0,0,W,H);
      for (let i=0;i<4;i++) {
        const cx=W*(0.2+0.6*(((i+Math.sin(t*0.2+i))%1+1)%1));
        const cy=H*(0.2+0.6*(((i*0.37+Math.cos(t*0.15+i))%1+1)%1));
        const r=W*(0.12+0.06*Math.sin(t*0.3+i));
        const g=ctx.createRadialGradient(cx,cy,0,cx,cy,r);
        g.addColorStop(0,`hsla(${[260,300,200,340][i]},80%,50%,0.14)`);
        g.addColorStop(1,'transparent');
        ctx.fillStyle=g; ctx.fillRect(0,0,W,H);
      }
    } else {
      const sky=ctx.createLinearGradient(0,0,0,H);
      sky.addColorStop(0,`hsl(${200+Math.sin(t*0.1)*20},70%,${10+Math.sin(t*0.1)*5}%)`);
      sky.addColorStop(1,`hsl(${240+Math.sin(t*0.1)*20},60%,8%)`);
      ctx.fillStyle=sky; ctx.fillRect(0,0,W,H);
      ctx.fillStyle='rgba(255,255,255,0.6)';
      for(let s=0;s<80;s++){const sx=(s*137.5*W/1000)%W,sy=(s*97.3*H/1000)%H;ctx.beginPath();ctx.arc(sx,sy,0.5+(Math.sin(t+s)+1)*0.5,0,Math.PI*2);ctx.fill();}
    }
  }

  // ---- Core fill: places characters at every grid point inside the mask ----
  function _fillMask(mask, W, H, text, font, fontSize, color, effect, density, direction, progress) {
    const lm  = LINE_MULT[density]  || 1.25;
    const cm  = CHAR_MULT[density]  || 1.15;

    // Measure a typical character width for this font/size
    ctx.font = `${fontSize}px '${font}'`;
    const charW  = ctx.measureText('m').width * cm;
    const lineH  = fontSize * lm;

    // Build repeating text (ensure we never run out)
    let buf = text.trim().replace(/\s+/g, ' ');
    while (buf.length < 12000) buf += ' ' + buf;
    let ci = 0;  // character index into buf

    // Count total inside-mask cells first (for animation progress)
    let totalIn = 0;
    for (let y = 0; y < H; y += lineH)
      for (let x = 0; x < W; x += charW) {
        const mx = Math.min(W-1, x|0), my = Math.min(H-1, y|0);
        if (mask[my * W + mx] >= 128) totalIn++;
      }

    const revealMax = Math.floor(totalIn * Math.max(0, Math.min(1, progress)));
    let drawn = 0;

    // Apply persistent effects outside the loop
    ctx.shadowBlur  = 0;
    ctx.shadowColor = 'transparent';
    ctx.filter      = 'none';
    if (effect === 'glow')  { ctx.shadowBlur = fontSize*1.6; ctx.shadowColor = color; }
    if (effect === 'blur')  { ctx.filter = `blur(${Math.max(1, fontSize*0.2)}px)`; }
    ctx.fillStyle   = color;
    ctx.strokeStyle = color;
    ctx.lineWidth   = 0.6;
    ctx.textBaseline = 'top';
    ctx.font = `${fontSize}px '${font}'`;

    for (let y = 0; y < H; y += lineH) {
      for (let x = 0; x < W; x += charW) {
        // Sample mask at this position
        const mx = Math.min(W-1, x|0), my = Math.min(H-1, y|0);
        if (mask[my * W + mx] < 128) continue;   // outside shape

        if (drawn >= revealMax) { ctx.filter='none'; ctx.shadowBlur=0; return; }
        drawn++;

        const ch = buf[ci % buf.length]; ci++;

        ctx.save();

        if (direction === 'vertical') {
          ctx.translate(x + charW/2, y + fontSize/2);
          ctx.rotate(Math.PI/2);
          ctx.translate(-charW/2, -fontSize/2);
        } else if (direction === 'angled') {
          ctx.translate(x + charW/2, y + fontSize/2);
          ctx.rotate(Math.PI/6);
          ctx.translate(-charW/2, -fontSize/2);
        }

        const dx = direction === 'horizontal' ? x : 0;
        const dy = direction === 'horizontal' ? y : 0;

        if (effect === 'gradient') {
          const gr = ctx.createLinearGradient(dx, dy, dx + fontSize*4, dy);
          gr.addColorStop(0, color); gr.addColorStop(0.5,'#f472b6'); gr.addColorStop(1,'#34d399');
          ctx.fillStyle = gr;
          ctx.fillText(ch, dx, dy);
        } else if (effect === 'outline') {
          ctx.strokeText(ch, dx, dy);
        } else {
          ctx.fillText(ch, dx, dy);
        }

        ctx.restore();
      }
    }
    ctx.filter = 'none'; ctx.shadowBlur = 0;
  }

  // ---- Animation ----
  function startAnimation(cfg, speed) {
    if (animFrameId) cancelAnimationFrame(animFrameId);
    isAnimating = true;
    let prog = 0;
    function loop() {
      if (!isAnimating) return;
      prog = Math.min(1, prog + 0.005*(speed||1));
      render({ ...cfg, fadeProgress: prog });
      if (cfg.bgType === 'animated' || prog < 1) animFrameId = requestAnimationFrame(loop);
    }
    loop();
  }

  function stopAnimation() {
    isAnimating = false;
    if (animFrameId) cancelAnimationFrame(animFrameId);
    animFrameId = null;
  }

  async function startAudio() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      audioCtx = new AudioContext();
      const src = audioCtx.createMediaStreamSource(stream);
      analyser  = audioCtx.createAnalyser(); analyser.fftSize = 256;
      src.connect(analyser); audioActive = true; return true;
    } catch(e) { return false; }
  }
  function getAudioLevel() {
    if (!analyser||!audioActive) return 0;
    const b=new Uint8Array(analyser.frequencyBinCount); analyser.getByteFrequencyData(b);
    return b.reduce((a,v)=>a+v,0)/b.length/128;
  }
  function stopAudio() { audioActive=false; if(audioCtx){audioCtx.close();audioCtx=null;} }

  return { render, startAnimation, stopAnimation, startAudio, stopAudio,
           getAudioLevel, isAnimating: ()=>isAnimating, canvas, ctx };
})();
