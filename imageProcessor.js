const ImageProcessor = (() => {
  let originalImage = null;
  let personMask = null;
  let maskData = null, maskWidth = 0, maskHeight = 0;
  const pCanvas = document.getElementById('processingCanvas');
  const pCtx = pCanvas.getContext('2d', { willReadFrequently: true });

  function loadImage(file) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = async () => {
        originalImage = img;
        personMask = null;
        URL.revokeObjectURL(url);
        await detectPersonMask(img).catch(() => { personMask = null; });
        resolve(img);
      };
      img.onerror = reject; img.src = url;
    });
  }

  function detectPersonMask(img) {
    return new Promise(resolve => {
      if (!window.SelfieSegmentation) { resolve(null); return; }

      const W = 800, H = 800;
      const seg = new window.SelfieSegmentation({
        locateFile: file => `https://cdn.jsdelivr.net/npm/@mediapipe/selfie_segmentation/${file}`
      });
      seg.setOptions({ modelSelection: 1, selfieMode: false });
      seg.onResults(results => {
        const c = document.createElement('canvas');
        c.width = W; c.height = H;
        const cx = c.getContext('2d', { willReadFrequently: true });
        cx.drawImage(results.segmentationMask, 0, 0, W, H);
        const d = cx.getImageData(0, 0, W, H).data;
        const mask = new Uint8ClampedArray(W * H);
        for (let i = 0; i < W * H; i++) mask[i] = d[i * 4] > 28 ? 255 : 0;
        personMask = keepLargest(mask, W, H);
        resolve(personMask);
      });

      const input = document.createElement('canvas');
      input.width = W; input.height = H;
      input.getContext('2d').drawImage(img, 0, 0, W, H);
      seg.send({ image: input }).catch(() => resolve(null));
    });
  }

  function drawTo(w, h) {
    pCanvas.width = w; pCanvas.height = h;
    pCtx.clearRect(0, 0, w, h);
    pCtx.drawImage(originalImage, 0, 0, w, h);
  }

  // ---- Separable fast dilate ----
  function dilate(mask, W, H, r) {
    const t = new Uint8Array(W * H);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++)
        for (let dx = -r; dx <= r; dx++) {
          const nx = x + dx;
          if (nx >= 0 && nx < W && mask[y * W + nx]) { t[y * W + x] = 1; break; }
        }
    const out = new Uint8ClampedArray(W * H);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++)
        for (let dy = -r; dy <= r; dy++) {
          const ny = y + dy;
          if (ny >= 0 && ny < H && t[ny * W + x]) { out[y * W + x] = 255; break; }
        }
    return out;
  }

  // ---- Separable fast erode ----
  function erode(mask, W, H, r) {
    const t = new Uint8Array(W * H);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        let ok = true;
        for (let dx = -r; dx <= r && ok; dx++) { const nx = x+dx; if (nx<0||nx>=W||!mask[y*W+nx]) ok=false; }
        if (ok) t[y * W + x] = 1;
      }
    const out = new Uint8ClampedArray(W * H);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        let ok = true;
        for (let dy = -r; dy <= r && ok; dy++) { const ny = y+dy; if (ny<0||ny>=H||!t[ny*W+x]) ok=false; }
        if (ok) out[y * W + x] = 255;
      }
    return out;
  }

  // ---- Keep ONLY the largest connected foreground component ----
  // Eliminates stray pixels / noise outside the main figure.
  function keepLargest(mask, W, H) {
    const visited = new Uint8Array(W * H);
    let bestSize = 0, bestStart = -1;

    for (let s = 0; s < W * H; s++) {
      if (!mask[s] || visited[s]) continue;
      // BFS to measure component size
      const q = [s]; visited[s] = 1; let qi = 0, size = 0;
      while (qi < q.length) {
        const p = q[qi++]; size++;
        const x = p % W, y = (p / W) | 0;
        const ns = [];
        if (x > 0)     ns.push(p-1);
        if (x < W-1)   ns.push(p+1);
        if (y > 0)     ns.push(p-W);
        if (y < H-1)   ns.push(p+W);
        for (const n of ns) if (mask[n] && !visited[n]) { visited[n]=1; q.push(n); }
      }
      if (size > bestSize) { bestSize = size; bestStart = s; }
    }

    // BFS again from the winning start to collect its pixels
    const out = new Uint8ClampedArray(W * H);
    if (bestStart < 0) return out;
    const vis2 = new Uint8Array(W * H);
    const q2 = [bestStart]; vis2[bestStart] = 1; let qi2 = 0;
    while (qi2 < q2.length) {
      const p = q2[qi2++]; out[p] = 255;
      const x = p%W, y=(p/W)|0;
      const ns=[];
      if(x>0) ns.push(p-1); if(x<W-1) ns.push(p+1);
      if(y>0) ns.push(p-W); if(y<H-1) ns.push(p+W);
      for(const n of ns) if(out[n]===0&&mask[n]&&!vis2[n]) { vis2[n]=1; q2.push(n); }
    }
    return out;
  }

  // ---- Flood-fill outer background on the MASK (to solidly fill interior) ----
  function fillInterior(mask, W, H) {
    // Find connected background reachable from image border
    const outerBg = new Uint8Array(W * H);
    const q = []; let qi = 0;
    function seed(i) { if (!outerBg[i] && !mask[i]) { outerBg[i]=1; q.push(i); } }
    for (let x=0;x<W;x++) { seed(x); seed((H-1)*W+x); }
    for (let y=1;y<H-1;y++) { seed(y*W); seed(y*W+W-1); }
    while (qi < q.length) {
      const p=q[qi++], x=p%W, y=(p/W)|0;
      const ns=[];
      if(x>0) ns.push(p-1); if(x<W-1) ns.push(p+1);
      if(y>0) ns.push(p-W); if(y<H-1) ns.push(p+W);
      for(const n of ns) if(!outerBg[n]&&!mask[n]) { outerBg[n]=1; q.push(n); }
    }
    // Everything not outer-BG = inside shape → fill
    const out = new Uint8ClampedArray(W*H);
    for (let i=0;i<W*H;i++) out[i] = outerBg[i] ? 0 : 255;
    return out;
  }

  // ---- Sample a small region average color ----
  function sampleRegion(pixels, W, H, x0, y0, sz) {
    let r=0,g=0,b=0,n=0;
    for (let dy=0;dy<sz;dy++) for (let dx=0;dx<sz;dx++) {
      const i=(Math.min(H-1,y0+dy)*W+Math.min(W-1,x0+dx))*4;
      r+=pixels[i]; g+=pixels[i+1]; b+=pixels[i+2]; n++;
    }
    return [r/n,g/n,b/n];
  }

  function colorDist(a, b) {
    const dr = a[0] - b[0], dg = a[1] - b[1], db = a[2] - b[2];
    const ya = a[0]*0.299 + a[1]*0.587 + a[2]*0.114;
    const yb = b[0]*0.299 + b[1]*0.587 + b[2]*0.114;
    return Math.sqrt(dr*dr + dg*dg + db*db) + Math.abs(ya - yb) * 0.35;
  }

  function edgeStrength(pixels, W, H, x, y) {
    if (x <= 0 || y <= 0 || x >= W - 1 || y >= H - 1) return 0;
    const l = (y * W + x - 1) * 4, r = (y * W + x + 1) * 4;
    const u = ((y - 1) * W + x) * 4, d = ((y + 1) * W + x) * 4;
    return Math.abs(pixels[l] - pixels[r]) + Math.abs(pixels[l+1] - pixels[r+1]) + Math.abs(pixels[l+2] - pixels[r+2]) +
           Math.abs(pixels[u] - pixels[d]) + Math.abs(pixels[u+1] - pixels[d+1]) + Math.abs(pixels[u+2] - pixels[d+2]);
  }

  function buildBorderRefs(pixels, W, H) {
    const refs = [];
    const sz = Math.max(5, (W * 0.018) | 0);
    const step = Math.max(24, (W * 0.08) | 0);
    for (let x = 0; x < W; x += step) {
      refs.push(sampleRegion(pixels, W, H, x, 0, sz));
      refs.push(sampleRegion(pixels, W, H, x, H - sz, sz));
    }
    for (let y = 0; y < H; y += step) {
      refs.push(sampleRegion(pixels, W, H, 0, y, sz));
      refs.push(sampleRegion(pixels, W, H, W - sz, y, sz));
    }
    return refs;
  }

  // ---- Flood BG from image borders using corner color references ----
  function floodBackground(pixels, W, H, tol) {
    const sz = Math.max(6,(W*0.04)|0);
    const refs = [
      sampleRegion(pixels,W,H,0,0,sz), sampleRegion(pixels,W,H,W-sz,0,sz),
      sampleRegion(pixels,W,H,0,H-sz,sz), sampleRegion(pixels,W,H,W-sz,H-sz,sz),
    ];
    function isBg(idx) {
      const ri=idx*4, r=pixels[ri], g=pixels[ri+1], b=pixels[ri+2];
      return refs.some(([br,bg,bb])=>Math.abs(r-br)+Math.abs(g-bg)+Math.abs(b-bb)<tol);
    }
    const bg=new Uint8Array(W*H); const q=[]; let qi=0;
    function seed(i){if(!bg[i]&&isBg(i)){bg[i]=1;q.push(i);}}
    for(let x=0;x<W;x++){seed(x);seed((H-1)*W+x);}
    for(let y=1;y<H-1;y++){seed(y*W);seed(y*W+W-1);}
    while(qi<q.length){
      const p=q[qi++],x=p%W,y=(p/W)|0;
      const ns=[];
      if(x>0) ns.push(p-1); if(x<W-1) ns.push(p+1);
      if(y>0) ns.push(p-W); if(y<H-1) ns.push(p+W);
      for(const n of ns) if(!bg[n]&&isBg(n)){bg[n]=1;q.push(n);}
    }
    return bg;
  }

  function countMask(mask) {
    let n = 0;
    for (let i = 0; i < mask.length; i++) if (mask[i]) n++;
    return n;
  }

  function keepMainObject(mask, W, H) {
    const visited = new Uint8Array(W * H);
    let bestScore = -Infinity, bestStart = -1;
    const cx = W / 2, cy = H / 2;

    for (let s = 0; s < W * H; s++) {
      if (!mask[s] || visited[s]) continue;
      const q = [s]; visited[s] = 1; let qi = 0, size = 0;
      let sx = 0, sy = 0, border = 0, minX = W, maxX = 0, minY = H, maxY = 0;
      while (qi < q.length) {
        const p = q[qi++], x = p % W, y = (p / W) | 0;
        size++; sx += x; sy += y;
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
        if (x < 4 || y < 4 || x > W - 5 || y > H - 5) border++;
        const ns = [];
        if (x > 0) ns.push(p - 1); if (x < W - 1) ns.push(p + 1);
        if (y > 0) ns.push(p - W); if (y < H - 1) ns.push(p + W);
        for (const n of ns) if (mask[n] && !visited[n]) { visited[n] = 1; q.push(n); }
      }
      if (size < 220) continue;
      const mx = sx / size, my = sy / size;
      const centerDist = Math.hypot((mx - cx) / W, (my - cy) / H);
      const boxArea = Math.max(1, (maxX - minX + 1) * (maxY - minY + 1));
      const solidity = size / boxArea;
      const borderPenalty = 1 - Math.min(0.65, border / Math.max(1, size) * 3);
      const score = size * (1.35 - Math.min(1, centerDist * 2.2)) * (0.75 + solidity) * borderPenalty;
      if (score > bestScore) { bestScore = score; bestStart = s; }
    }

    if (bestStart < 0) return keepLargest(mask, W, H);
    const out = new Uint8ClampedArray(W * H);
    const seen = new Uint8Array(W * H);
    const q = [bestStart]; seen[bestStart] = 1; let qi = 0;
    while (qi < q.length) {
      const p = q[qi++], x = p % W, y = (p / W) | 0;
      out[p] = 255;
      const ns = [];
      if (x > 0) ns.push(p - 1); if (x < W - 1) ns.push(p + 1);
      if (y > 0) ns.push(p - W); if (y < H - 1) ns.push(p + W);
      for (const n of ns) if (mask[n] && !seen[n]) { seen[n] = 1; q.push(n); }
    }
    return out;
  }

  function traceOutline(subject, W, H, thickness = 7) {
    const outline = new Uint8ClampedArray(W * H);
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        const i = y * W + x;
        if (!subject[i]) continue;
        if (!subject[i - 1] || !subject[i + 1] || !subject[i - W] || !subject[i + W]) outline[i] = 255;
      }
    }
    return thickness > 1 ? dilate(outline, W, H, thickness) : outline;
  }

  function fillOutsideOutline(subject, W, H, thickness = 7) {
    const outline = traceOutline(subject, W, H, thickness);
    const out = new Uint8ClampedArray(W * H);
    for (let i = 0; i < W * H; i++) {
      out[i] = subject[i] && !outline[i] ? 0 : 255;
    }
    return out;
  }

  function buildSubjectMask(pixels, W, H, threshVal, removeBgFlag, simplify) {
    if (personMask && countMask(personMask) / (W * H) > 0.01) {
      let subject = new Uint8ClampedArray(personMask);
      subject = dilate(subject, W, H, 5);
      subject = erode(subject, W, H, 4);
      subject = fillInterior(subject, W, H);
      return simplify ? erode(dilate(subject, W, H, 4), W, H, 4) : subject;
    }

    const tol = 20 + threshVal * 0.25 + (removeBgFlag ? 14 : 0);
    const bg = floodBackground(pixels, W, H, tol);
    let subject = new Uint8ClampedArray(W * H);
    for (let i = 0; i < W * H; i++) subject[i] = bg[i] ? 0 : 255;

    const coverage = countMask(subject) / (W * H);
    if (removeBgFlag && (coverage < 0.02 || coverage > 0.7)) {
      subject = borderContrastMask(pixels, W, H, 44 + threshVal * 0.22);
    }

    subject = keepMainObject(subject, W, H);
    subject = dilate(subject, W, H, 16);
    subject = erode(subject, W, H, 14);
    subject = fillInterior(subject, W, H);
    subject = keepMainObject(subject, W, H);
    if (simplify) subject = erode(dilate(subject, W, H, 4), W, H, 4);
    return subject;
  }

  function borderContrastMask(pixels, W, H, tol) {
    const refs = buildBorderRefs(pixels, W, H);
    const out = new Uint8ClampedArray(W * H);
    const cx = W / 2, cy = H / 2;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const idx = y * W + x, ri = idx * 4;
        const c = [pixels[ri], pixels[ri+1], pixels[ri+2]];
        let nearest = Infinity;
        for (const ref of refs) nearest = Math.min(nearest, colorDist(c, ref));
        const centerDist = Math.hypot((x - cx) / (W * 0.58), (y - cy) / (H * 0.58));
        const centerBias = Math.max(0, 1 - centerDist);
        const localEdge = edgeStrength(pixels, W, H, x, y);
        const cut = tol * (0.82 - centerBias * 0.24);
        if (nearest > cut || (centerBias > 0.45 && localEdge > 95)) out[idx] = 255;
      }
    }
    return out;
  }

  // ---- Main mask generator ----
  function generateMask(mode, threshVal, contrastVal, removeBgFlag, simplify) {
    if (!originalImage) return null;
    const W=800, H=800;
    maskWidth=W; maskHeight=H;
    drawTo(W,H);
    const imgData=pCtx.getImageData(0,0,W,H);
    const pixels=imgData.data;

    if (contrastVal !== 1.0)
      for(let i=0;i<pixels.length;i+=4){
        pixels[i]  =Math.min(255,Math.max(0,(pixels[i]  -128)*contrastVal+128));
        pixels[i+1]=Math.min(255,Math.max(0,(pixels[i+1]-128)*contrastVal+128));
        pixels[i+2]=Math.min(255,Math.max(0,(pixels[i+2]-128)*contrastVal+128));
      }

    let mask = new Uint8ClampedArray(W*H);

    if (mode === 'original') {
      for(let i=0;i<W*H;i++) mask[i]=pixels[i*4+3]>10?255:0;

    } else if (mode === 'silhouette') {
      mask = buildSubjectMask(pixels, W, H, threshVal, removeBgFlag, simplify);
      maskData = mask;
      return {mask, width:W, height:H};

      if (personMask && countMask(personMask) / (W * H) > 0.01) {
        mask = new Uint8ClampedArray(personMask);
        mask = dilate(mask, W, H, 5);
        mask = erode(mask, W, H, 4);
        mask = fillInterior(mask, W, H);
        if (simplify) { mask = dilate(mask,W,H,4); mask = erode(mask,W,H,4); }
        maskData=mask;
        return {mask, width:W, height:H};
      }

      // Step 1: background flood from borders (conservative tolerance)
      const tol = 20 + threshVal * 0.25;
      const bg  = floodBackground(pixels, W, H, tol);
      for(let i=0;i<W*H;i++) mask[i]=bg[i]?0:255;

      // Step 2: morphological closing — joins disconnected regions
      mask = dilate(mask, W, H, 18);
      mask = erode(mask, W, H, 16);

      // Step 3: flood-fill interior so it's completely solid
      mask = fillInterior(mask, W, H);

      // Step 4: KEEP ONLY LARGEST COMPONENT — removes stray exterior regions
      mask = keepLargest(mask, W, H);

      // Step 5: optional smooth
      if (simplify) { mask = dilate(mask,W,H,4); mask = erode(mask,W,H,4); }

    } else {
      const subject = buildSubjectMask(pixels, W, H, threshVal, removeBgFlag, simplify);
      mask = fillOutsideOutline(subject, W, H, 7);
      maskData = mask;
      return {mask, width:W, height:H};

      // Edges: detect silhouette boundary with dilation for text to fit
      const tol = 20 + threshVal * 0.25;
      const bg  = floodBackground(pixels, W, H, tol);
      const sil = new Uint8ClampedArray(W*H);
      for(let i=0;i<W*H;i++) sil[i]=bg[i]?0:255;
      const closed = dilate(sil, W, H, 6);
      const cleanSil = keepLargest(closed, W, H);

      for(let y=1;y<H-1;y++) for(let x=1;x<W-1;x++){
        const i=y*W+x;
        if(!cleanSil[i]) continue;
        if(!cleanSil[i-1]||!cleanSil[i+1]||!cleanSil[i-W]||!cleanSil[i+W]) mask[i]=255;
      }
      mask = dilate(mask, W, H, 8);
    }

    maskData=mask;
    return {mask, width:W, height:H};
  }

  function setExternalMask(mask,w,h){maskData=mask;maskWidth=w;maskHeight=h;}

  function extractPalette(n=6){
    if(!originalImage) return [];
    const S=80; pCanvas.width=S; pCanvas.height=S;
    pCtx.drawImage(originalImage,0,0,S,S);
    const d=pCtx.getImageData(0,0,S,S).data;
    const px=[];
    for(let i=0;i<d.length;i+=4){if(d[i+3]<50)continue;px.push([d[i],d[i+1],d[i+2]]);}
    const step=Math.floor(px.length/n);
    let centers=[];
    for(let i=0;i<n;i++) centers.push([...px[i*step]]);
    for(let it=0;it<8;it++){
      const sums=Array.from({length:n},()=>[0,0,0,0]);
      px.forEach(p=>{let b=0,bd=Infinity;centers.forEach((c,ci)=>{const d=(p[0]-c[0])**2+(p[1]-c[1])**2+(p[2]-c[2])**2;if(d<bd){bd=d;b=ci;}});sums[b][0]+=p[0];sums[b][1]+=p[1];sums[b][2]+=p[2];sums[b][3]++;});
      centers=sums.map(s=>s[3]>0?[s[0]/s[3],s[1]/s[3],s[2]/s[3]]:[128,128,128]);
    }
    return centers.map(c=>`rgb(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])})`);
  }

  return {
    loadImage, generateMask, setExternalMask, extractPalette,
    getMaskData: ()=>maskData,
    getMaskDimensions: ()=>({width:maskWidth,height:maskHeight}),
    getImage: ()=>originalImage,
  };
})();
