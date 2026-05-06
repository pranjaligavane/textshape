/**
 * app.js — TextShape Studio controller
 * Wires up all UI events, manages state, and coordinates
 * ImageProcessor, TextRenderer, and ExportManager.
 */

(function () {
  'use strict';

  // ============================================================
  // STATE
  // ============================================================
  const state = {
    // Image
    edgeMode: 'silhouette',
    threshold: 128,
    contrast: 1.0,
    removeBg: false,
    simplify: false,
    maskReady: false,

    // Text
    text: document.getElementById('textInput').value,
    font: 'Inter',
    fontSize: 10,
    textColor: '#ffffff',
    effect: 'none',
    density: 'medium',
    direction: 'horizontal',

    // BG
    bgType: 'solid',
    bgColor: '#000000',
    gradFrom: '#1a1a2e',
    gradTo: '#e91e8c',
    gradStyle: 'linear',
    bgAnim: 'shimmer',

    // Anim
    chkTyping: false,
    chkFadeIn: false,
    chkLayered: false,
    animSpeed: 1.0,

    // Runtime
    zoom: 1,
    bgAnimLoopId: null,
    exportFormat: 'png',
    exportSize: '800x800',
  };

  // ============================================================
  // HELPERS
  // ============================================================
  function toast(msg, dur = 2800) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove('show'), dur);
  }

  function setToggle(groupId, value) {
    document.querySelectorAll(`#${groupId} .tog-btn`).forEach(b => {
      b.classList.toggle('active', b.dataset.val === value);
    });
  }

  function onToggleGroup(groupId, cb) {
    document.getElementById(groupId).addEventListener('click', e => {
      const btn = e.target.closest('.tog-btn');
      if (!btn) return;
      document.querySelectorAll(`#${groupId} .tog-btn`).forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      cb(btn.dataset.val);
    });
  }

  function buildConfig() {
    const maskInfo = ImageProcessor.getMaskDimensions();
    return {
      mask:       ImageProcessor.getMaskData(),
      maskW:      maskInfo.width  || 800,
      maskH:      maskInfo.height || 800,
      text:       state.text,
      font:       state.font,
      fontSize:   state.fontSize,
      textColor:  state.textColor,
      effect:     state.effect,
      density:    state.density,
      direction:  state.direction,
      bgType:     state.bgType,
      bgColor:    state.bgColor,
      gradFrom:   state.gradFrom,
      gradTo:     state.gradTo,
      gradStyle:  state.gradStyle,
      bgAnim:     state.bgAnim,
      layered:    state.chkLayered,
      chkFadeIn:  state.chkFadeIn,
      chkTyping:  state.chkTyping,
    };
  }

  // ============================================================
  // RENDER (debounced)
  // ============================================================
  const MIN_WORDS = 200;

  function wordCount(str) { return str.trim().split(/\s+/).filter(Boolean).length; }

  function updateWordCounter() {
    const wc  = wordCount(state.text);
    const el  = document.getElementById('wordCounter');
    if (!el) return;
    el.textContent = `${wc} words${wc < MIN_WORDS ? ` (min ${MIN_WORDS} needed)` : ' ✓'}`;
    el.style.color = wc < MIN_WORDS ? '#f87171' : '#34d399';
  }

  let renderTimer = null;
  function scheduleRender(immediate = false) {
    updateWordCounter();
    if (wordCount(state.text) < MIN_WORDS && state.maskReady) {
      toast(`⚠ Add at least ${MIN_WORDS} words for clear masking (currently ${wordCount(state.text)}).`);
      // Still draw BG
      if (state.bgType === 'animated') startBgLoop(); else { stopBgLoop(); TextRenderer.render({ ...buildConfig(), mask: null }); }
      return;
    }
    clearTimeout(renderTimer);
    const delay = immediate ? 0 : 120;
    renderTimer = setTimeout(() => {
      TextRenderer.stopAnimation();
      if (state.bgType === 'animated') {
        startBgLoop();
      } else {
        stopBgLoop();
        TextRenderer.render({ ...buildConfig(), fadeProgress: 1 });
      }
      setDefaultZoom();
      hidePlaceholder();
    }, delay);
  }

  function hidePlaceholder() {
    document.getElementById('canvasPlaceholder').style.display = 'none';
  }

  // ---- Continuous BG animation loop ----
  let bgLoopId = null;
  function startBgLoop() {
    stopBgLoop();
    const cfg = buildConfig();
    function loop() {
      TextRenderer.render({ ...cfg, fadeProgress: 1 });
      bgLoopId = requestAnimationFrame(loop);
    }
    loop();
  }
  function stopBgLoop() {
    if (bgLoopId) { cancelAnimationFrame(bgLoopId); bgLoopId = null; }
  }

  // ============================================================
  // IMAGE UPLOAD
  // ============================================================
  const uploadZone  = document.getElementById('uploadZone');
  const fileInput   = document.getElementById('fileInput');
  const uploadThumb = document.getElementById('uploadThumb');
  const thumbImg    = document.getElementById('thumbImg');
  const imgControls = document.getElementById('imgControls');

  function handleFile(file) {
    if (!file || !file.type.startsWith('image/')) { toast('⚠ Upload a valid image.'); return; }
    toast('🔄 Processing image…');
    ImageProcessor.loadImage(file).then(img => {
      thumbImg.src = img.src;
      uploadZone.style.display  = 'none';
      uploadThumb.style.display = 'block';
      imgControls.style.display = 'flex';
      // Default to silhouette for best human figure results
      state.edgeMode = 'silhouette';
      state.removeBg = false;
      setToggle('edgeModeGroup', 'silhouette');
      document.getElementById('chkRemoveBg').checked = false;
      reprocessMask();
      setTimeout(setDefaultZoom, 80);
      setTimeout(() => toast('💡 Tip: Use Silhouette mode for human figures.'), 1200);
    }).catch(() => toast('❌ Failed to load image.'));
  }

  uploadZone.addEventListener('click', e => {
    if (e.target.closest('label[for="fileInput"]')) return;
    fileInput.click();
  });
  fileInput.addEventListener('click', e => e.stopPropagation());
  fileInput.addEventListener('change', e => {
    handleFile(e.target.files[0]);
    e.target.value = '';
  });
  uploadZone.addEventListener('dragover', e => { e.preventDefault(); uploadZone.classList.add('dragover'); });
  uploadZone.addEventListener('dragleave', () => uploadZone.classList.remove('dragover'));
  uploadZone.addEventListener('drop', e => {
    e.preventDefault();
    uploadZone.classList.remove('dragover');
    handleFile(e.dataTransfer.files[0]);
  });
  document.getElementById('thumbRemove').addEventListener('click', () => {
    thumbImg.src = '';
    uploadThumb.style.display = 'none';
    uploadZone.style.display = '';
    imgControls.style.display = 'none';
    state.maskReady = false;
    document.getElementById('canvasPlaceholder').style.display = 'flex';
    TextRenderer.ctx.clearRect(0, 0, TextRenderer.canvas.width, TextRenderer.canvas.height);
  });

  function reprocessMask() {
    const mask = ImageProcessor.generateMask(
      state.edgeMode, state.threshold, state.contrast, state.removeBg, state.simplify
    );
    state.maskReady = !!mask;
    if (state.maskReady) scheduleRender(true);
    toast('✅ Image processed!');
  }

  // ---- Image Controls ----
  onToggleGroup('edgeModeGroup', v => { state.edgeMode = v; reprocessMask(); });

  const sliderThreshold = document.getElementById('sliderThreshold');
  sliderThreshold.addEventListener('input', () => {
    state.threshold = +sliderThreshold.value;
    document.getElementById('threshVal').textContent = state.threshold;
    reprocessMask();
  });
  const sliderContrast = document.getElementById('sliderContrast');
  sliderContrast.addEventListener('input', () => {
    state.contrast = +sliderContrast.value;
    document.getElementById('contrastVal').textContent = state.contrast.toFixed(1);
    reprocessMask();
  });
  document.getElementById('chkRemoveBg').addEventListener('change', e => {
    state.removeBg = e.target.checked; reprocessMask();
  });
  document.getElementById('chkSimplify').addEventListener('change', e => {
    state.simplify = e.target.checked; reprocessMask();
  });

  // ============================================================
  // TEXT CONTROLS
  // ============================================================
  document.getElementById('textInput').addEventListener('input', e => {
    state.text = e.target.value;
    scheduleRender();
  });

  // Mood chips
  const MOODS = {
    romantic: "Love is not just a feeling — it is a choice, a commitment made every single day. In your arms I found my home, in your eyes I found my peace. You are my forever and always, my sunshine through the rain, my constant in a world of change. I love you more than words can say, more than stars can count, more than oceans can hold. Love is the warmth of a morning where I wake up thinking of you, the quiet comfort of knowing you exist somewhere in this world loving me back. It is the courage to be vulnerable, the grace to forgive, the joy of choosing you again and again across every season of life. You are the poem I never knew how to write, the song that plays in my heart when everything else goes quiet. My love for you is not perfect but it is real, it is deep, it is endless, it is mine to give and yours to keep forever and always no matter what the world brings our way.",
    dreamy:   "Somewhere between sleep and waking, between the stars and the earth, there exists a place only you and I know. Float with me through clouds of silver and gold, where time does not matter and every moment is soft and eternal. Dreams are the language of souls and mine speaks only of you. In this in-between place the flowers bloom in colors that have no names and the rivers run with liquid moonlight and the wind carries the scent of jasmine and old books and everything that has ever made you feel at peace. I have been searching for this place my whole life and I found it the moment I found you. Let us stay here a little longer in the soft haze of almost-morning where nothing can hurt us and every star is a wish we have already been granted and the universe hums its oldest lullaby just for us two dreamers adrift in the golden tide of our own making floating forever.",
    energetic:"Rise up burn bright chase the horizon with everything you have! The world is yours to conquer your dreams are fuel and your spirit is fire. No fear no limits — just you the music and the infinite sky stretching before you. Go go go you were born for this! Every heartbeat is a drumroll for your next great moment every breath is rocket fuel every step forward is a declaration that you refuse to be ordinary. The crowd roars the lights flash the energy crackles through the air like lightning before a summer storm and you are at the center of it all electric unstoppable magnificently alive. Dance harder sing louder run faster love deeper push further and never never never stop because the world needs your fire it needs your light it needs the particular brand of chaos and brilliance that only you can bring to this one wild precious life you have been given so use it use all of it now!",
    sad:      "There is a kind of silence that only the heart knows — the silence after goodbye, after the door closes for the last time. I still look for you in crowds, in songs, in the rain. Some wounds do not bleed; they simply echo. And in that echo, I carry you still. I carry the weight of every word left unsaid every hug held a second too short every night I chose sleep over one more conversation. Grief is a strange companion it arrives uninvited and rearranges all the furniture of your soul so that you keep stumbling in the dark reaching for things that are no longer where you left them. But even in the ache there is something sacred — the proof that love was real that you mattered that the space you occupied in my life was vast and warm and irreplaceable. So I let the rain fall and I let the songs play and I let the silence be what it needs to be a monument to everything we were.",
    minimal:  "Less. Breathe. Be. Still. Here. Now. Enough. Quiet. Space. Light. Slow. Soft. Open. Present. Aware. Clear. Empty. Full. Whole. Peace. Ground. Root. Bloom. Flow. Release. Trust. Simple. True. Real. Free. Breathe again. Let go. Begin. Rest. Listen. Feel. Notice. Wonder. Accept. Allow. Return. Arrive. Stay. Be. Just be. Only this. Always this. Here. Now. Still. Enough. More than enough. Always was. Always will be. Breathe. Begin. Again.",
  };
  document.getElementById('moodChips').addEventListener('click', e => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    document.querySelectorAll('.chip').forEach(c => c.classList.remove('active'));
    chip.classList.add('active');
    document.getElementById('textInput').value = MOODS[chip.dataset.mood] || '';
    state.text = MOODS[chip.dataset.mood] || '';
    scheduleRender();
  });

  // Font
  document.getElementById('fontFamily').addEventListener('change', e => {
    state.font = e.target.value; scheduleRender();
  });

  // Font size
  const sliderFontSize = document.getElementById('sliderFontSize');
  sliderFontSize.addEventListener('input', () => {
    state.fontSize = +sliderFontSize.value;
    document.getElementById('fontSizeVal').textContent = state.fontSize;
    scheduleRender();
  });

  // Text color
  document.getElementById('textColor').addEventListener('input', e => {
    state.textColor = e.target.value;
    document.getElementById('textColorHex').textContent = e.target.value;
    scheduleRender();
  });

  // Effect
  onToggleGroup('textEffectGroup', v => { state.effect = v; scheduleRender(); });

  // Density
  onToggleGroup('densityGroup', v => { state.density = v; scheduleRender(); });

  // Direction
  onToggleGroup('directionGroup', v => { state.direction = v; scheduleRender(); });

  // ============================================================
  // BACKGROUND CONTROLS
  // ============================================================
  onToggleGroup('bgTypeGroup', v => {
    state.bgType = v;
    document.getElementById('bgSolidOpts').style.display    = v === 'solid'    ? '' : 'none';
    document.getElementById('bgGradientOpts').style.display = v === 'gradient' ? '' : 'none';
    document.getElementById('bgAnimatedOpts').style.display = v === 'animated' ? '' : 'none';
    scheduleRender();
  });

  document.getElementById('bgColor').addEventListener('input', e => {
    state.bgColor = e.target.value;
    document.getElementById('bgColorHex').textContent = e.target.value;
    scheduleRender();
  });
  document.getElementById('gradFrom').addEventListener('input', e => { state.gradFrom = e.target.value; scheduleRender(); });
  document.getElementById('gradTo').addEventListener('input', e => { state.gradTo = e.target.value; scheduleRender(); });
  onToggleGroup('gradStyleGroup', v => { state.gradStyle = v; scheduleRender(); });
  onToggleGroup('bgAnimGroup', v => { state.bgAnim = v; scheduleRender(); });

  // Palette extract
  document.getElementById('btnExtractPalette').addEventListener('click', () => {
    const palette = ImageProcessor.extractPalette(6);
    const container = document.getElementById('paletteSwatch');
    container.innerHTML = '';
    if (!palette.length) { toast('⚠ Upload an image first.'); return; }
    palette.forEach(color => {
      const swatch = document.createElement('div');
      swatch.className = 'palette-color';
      swatch.style.background = color;
      swatch.title = color;
      swatch.addEventListener('click', () => {
        document.getElementById('bgColor').value = rgbToHex(color);
        state.bgColor = rgbToHex(color);
        scheduleRender();
        toast('🎨 Background color applied!');
      });
      container.appendChild(swatch);
    });
  });

  function rgbToHex(rgb) {
    const m = rgb.match(/\d+/g);
    if (!m) return '#000000';
    return '#' + m.slice(0,3).map(n => (+n).toString(16).padStart(2,'0')).join('');
  }

  // ============================================================
  // ANIMATION CONTROLS
  // ============================================================
  document.getElementById('chkTyping').addEventListener('change', e => {
    state.chkTyping = e.target.checked; scheduleRender();
  });
  document.getElementById('chkFadeIn').addEventListener('change', e => {
    state.chkFadeIn = e.target.checked; scheduleRender();
  });
  document.getElementById('chkLayered').addEventListener('change', e => {
    state.chkLayered = e.target.checked; scheduleRender();
  });
  document.getElementById('sliderAnimSpeed').addEventListener('input', e => {
    state.animSpeed = +e.target.value;
    document.getElementById('animSpeedVal').textContent = state.animSpeed.toFixed(1);
  });

  // Animate button
  document.getElementById('btnAnimate').addEventListener('click', function() {
    if (TextRenderer.isAnimating()) {
      TextRenderer.stopAnimation();
      stopBgLoop();
      this.textContent = '▶ Animate';
      this.classList.remove('active');
    } else {
      if (!state.maskReady && state.bgType !== 'animated') { toast('⚠ Upload an image first.'); return; }
      this.textContent = '⏹ Stop';
      this.classList.add('active');
      if (state.bgType === 'animated') {
        startBgLoop();
      } else {
        TextRenderer.startAnimation(buildConfig(), state.animSpeed);
      }
      hidePlaceholder();
    }
  });

  // Audio reactive
  document.getElementById('btnAudioMode').addEventListener('click', async function() {
    if (TextRenderer.isAnimating()) {
      TextRenderer.stopAudio();
      this.classList.remove('active');
      this.textContent = '🎵 Audio';
      toast('🔇 Audio mode off');
    } else {
      const ok = await TextRenderer.startAudio();
      if (ok) {
        this.classList.add('active');
        this.textContent = '🔴 Audio ON';
        toast('🎙 Audio reactive mode active!');
        // Override density based on audio
        const audioLoop = () => {
          if (!TextRenderer.isAnimating()) return;
          const level = TextRenderer.getAudioLevel();
          const dynFontSize = Math.max(6, state.fontSize + level * 10);
          TextRenderer.render({ ...buildConfig(), fontSize: dynFontSize, fadeProgress: 1 });
          requestAnimationFrame(audioLoop);
        };
        TextRenderer.startAnimation(buildConfig(), state.animSpeed);
        audioLoop();
      } else {
        toast('⚠ Microphone access denied or unavailable.');
      }
    }
  });

  // ============================================================
  // ZOOM
  // ============================================================
  let zoomLevel = 1;
  function setZoom(z) {
    zoomLevel = Math.max(0.15, Math.min(4, z));
    const container = document.getElementById('canvasContainer');
    const canvas = TextRenderer.canvas;
    const width = canvas.width || 800;
    const height = canvas.height || 800;
    container.style.transform = 'none';
    container.style.width = `${width * zoomLevel}px`;
    container.style.height = `${height * zoomLevel}px`;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    document.getElementById('zoomLevel').textContent = Math.round(zoomLevel * 100) + '%';
  }
  function getDefaultZoom() {
    return window.matchMedia('(max-width: 680px)').matches ? 0.4 : 0.6;
  }
  function setDefaultZoom() {
    setZoom(getDefaultZoom());
  }
  function fitToViewport() {
    const wrapper = document.getElementById('canvasWrapper');
    const c = TextRenderer.canvas;
    const isMobile = window.matchMedia('(max-width: 680px)').matches;
    const pad = isMobile ? 28 : 48;
    const rect = wrapper.getBoundingClientRect();
    const availW = Math.max(1, rect.width - pad);
    const availH = Math.max(1, rect.height - pad);
    const scaleX = availW / (c.width  || 800);
    const scaleY = availH / (c.height || 800);
    setZoom(Math.min(scaleX, scaleY, 1));
  }
  document.getElementById('btnZoomIn').addEventListener('click',  () => setZoom(zoomLevel + 0.15));
  document.getElementById('btnZoomOut').addEventListener('click', () => setZoom(zoomLevel - 0.15));
  document.getElementById('btnZoomFit').addEventListener('click', fitToViewport);
  window.addEventListener('resize', setDefaultZoom);

  // ============================================================
  // TEMPLATES
  // ============================================================
  const TEMPLATES = {
    love: {
      text:      MOODS.romantic,
      font:      'Dancing Script',
      fontSize:  13,
      textColor: '#f9a8d4',
      effect:    'glow',
      density:   'medium',
      direction: 'horizontal',
      bgType:    'gradient',
      gradFrom:  '#1a0010',
      gradTo:    '#4a0030',
      gradStyle: 'radial',
    },
    album: {
      text:      'Echoes of a dream I never woke from. ' + MOODS.dreamy,
      font:      'Space Mono',
      fontSize:  10,
      textColor: '#ffffff',
      effect:    'none',
      density:   'tight',
      direction: 'horizontal',
      bgType:    'solid',
      bgColor:   '#000000',
    },
    quote: {
      text:      MOODS.minimal + ' ' + MOODS.dreamy,
      font:      'Playfair Display',
      fontSize:  14,
      textColor: '#e2d9f3',
      effect:    'gradient',
      density:   'loose',
      direction: 'horizontal',
      bgType:    'gradient',
      gradFrom:  '#0f0c29',
      gradTo:    '#302b63',
      gradStyle: 'linear',
    },
    poster: {
      text:      MOODS.minimal + ' ' + MOODS.minimal,
      font:      'Inter',
      fontSize:  11,
      textColor: '#ffffff',
      effect:    'outline',
      density:   'medium',
      direction: 'angled',
      bgType:    'solid',
      bgColor:   '#111111',
    },
    dreamy: {
      text:      MOODS.dreamy,
      font:      'Dancing Script',
      fontSize:  14,
      textColor: '#c4b5fd',
      effect:    'glow',
      density:   'loose',
      direction: 'angled',
      bgType:    'animated',
      bgAnim:    'nebula',
    },
  };

  document.getElementById('templatesBar').addEventListener('click', e => {
    const chip = e.target.closest('.tpl-chip');
    if (!chip) return;
    const tpl = TEMPLATES[chip.dataset.tpl];
    if (!tpl) return;
    applyTemplate(tpl);
    toast(`✨ Template "${chip.textContent}" applied!`);
  });

  function applyTemplate(tpl) {
    Object.assign(state, tpl);

    // Sync UI
    document.getElementById('textInput').value = tpl.text;
    document.getElementById('fontFamily').value = tpl.font;
    sliderFontSize.value = tpl.fontSize;
    document.getElementById('fontSizeVal').textContent = tpl.fontSize;
    document.getElementById('textColor').value = tpl.textColor;
    document.getElementById('textColorHex').textContent = tpl.textColor;

    setToggle('textEffectGroup', tpl.effect || 'none');
    setToggle('densityGroup',    tpl.density || 'medium');
    setToggle('directionGroup',  tpl.direction || 'horizontal');
    setToggle('bgTypeGroup',     tpl.bgType || 'solid');

    const bgSolid = document.getElementById('bgSolidOpts');
    const bgGrad  = document.getElementById('bgGradientOpts');
    const bgAnm   = document.getElementById('bgAnimatedOpts');
    bgSolid.style.display = tpl.bgType === 'solid'    ? '' : 'none';
    bgGrad.style.display  = tpl.bgType === 'gradient' ? '' : 'none';
    bgAnm.style.display   = tpl.bgType === 'animated' ? '' : 'none';

    if (tpl.bgColor) {
      document.getElementById('bgColor').value = tpl.bgColor;
      document.getElementById('bgColorHex').textContent = tpl.bgColor;
    }
    if (tpl.gradFrom) document.getElementById('gradFrom').value = tpl.gradFrom;
    if (tpl.gradTo)   document.getElementById('gradTo').value   = tpl.gradTo;
    if (tpl.gradStyle) setToggle('gradStyleGroup', tpl.gradStyle);
    if (tpl.bgAnim)    setToggle('bgAnimGroup',    tpl.bgAnim);

    // Generate placeholder mask if no image
    if (!state.maskReady) {
      generatePlaceholderMask();
    }

    scheduleRender(true);
  }

  // ---- Placeholder circular mask (for templates without image) ----
  function generatePlaceholderMask() {
    const W = 800, H = 800;
    const mask = new Uint8ClampedArray(W * H);
    const cx = W / 2, cy = H / 2, r = W * 0.42;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const dx = x - cx, dy = y - cy;
        if (dx*dx + dy*dy < r*r) mask[y*W+x] = 255;
      }
    }
    // Use proper API — no monkey-patching
    ImageProcessor.setExternalMask(mask, W, H);
    state.maskReady = true;
    hidePlaceholder();
  }

  // ============================================================
  // EXPORT
  // ============================================================
  document.getElementById('btnExport').addEventListener('click', () => {
    document.getElementById('exportModal').style.display = 'flex';
  });
  document.getElementById('modalClose').addEventListener('click', () => {
    document.getElementById('exportModal').style.display = 'none';
  });
  document.getElementById('exportModal').addEventListener('click', e => {
    if (e.target === document.getElementById('exportModal')) {
      document.getElementById('exportModal').style.display = 'none';
    }
  });

  document.querySelectorAll('.export-card').forEach(card => {
    card.addEventListener('click', () => {
      const fmt  = card.dataset.fmt;
      const size = card.dataset.size.split('x').map(Number);
      const W = size[0], H = size[1];
      document.getElementById('exportModal').style.display = 'none';

      if (fmt === 'gif') {
        ExportManager.downloadGIF(
          TextRenderer.canvas, buildConfig(),
          (tempCanvas, progress) => {
            tempCanvas.width = W; tempCanvas.height = H;
            TextRenderer.render({ ...buildConfig(), maskW: W, maskH: H, fadeProgress: progress });
            tempCanvas.getContext('2d').drawImage(TextRenderer.canvas, 0, 0, W, H);
          }, toast
        );
      } else {
        const scale = fmt === 'hires' ? (W / (TextRenderer.canvas.width || 800)) : 1;
        _exportCanvas(`textshape-${W}x${H}.png`, scale);
      }
    });
  });

  const FORMAT_LABELS = { png: '⬇ Download Image (PNG)', hires: '⬇ Download Hi-Res (PNG)', gif: '⬇ Download Animated GIF' };
  onToggleGroup('exportFormatGroup', v => {
    state.exportFormat = v;
    document.getElementById('btnDownload').textContent = FORMAT_LABELS[v] || '⬇ Download Image (PNG)';
  });
  document.getElementById('exportSize').addEventListener('change', e => { state.exportSize = e.target.value; });

  document.getElementById('btnDownload').addEventListener('click', () => {
    if (!state.maskReady) { toast('⚠ Upload an image first.'); return; }
    const fmt  = state.exportFormat || 'png';
    const size = (state.exportSize || '800x800').split('x').map(Number);
    const W = size[0], H = size[1];
    if (fmt === 'gif') {
      ExportManager.downloadGIF(
        TextRenderer.canvas, buildConfig(),
        (tempCanvas, progress) => {
          tempCanvas.width = W; tempCanvas.height = H;
          TextRenderer.render({ ...buildConfig(), maskW: W, maskH: H, fadeProgress: progress });
          tempCanvas.getContext('2d').drawImage(TextRenderer.canvas, 0, 0, W, H);
        }, toast
      );
    } else {
      const scale = fmt === 'hires' ? (W / (TextRenderer.canvas.width || 800)) : 1;
      _exportCanvas(`textshape-${W}x${H}.png`, scale);
    }
  });

  // Shared export: stop loop → render clean frame → download → resume
  function _exportCanvas(filename, scale) {
    const wasLooping = !!bgLoopId;
    const wasAnimating = TextRenderer.isAnimating();
    stopBgLoop();
    TextRenderer.stopAnimation();
    // Force one clean render
    TextRenderer.render({ ...buildConfig(), fadeProgress: 1 });
    // Small delay so canvas flushes
    setTimeout(() => {
      ExportManager.downloadPNG(TextRenderer.canvas, filename, scale);
      toast('✅ Image downloaded!');
      // Resume if was running
      if (wasLooping || state.bgType === 'animated') startBgLoop();
    }, 80);
  }

  // ============================================================
  // SAVE / REMIX
  // ============================================================
  document.getElementById('btnSaveProject').addEventListener('click', () => {
    // Saves settings as JSON backup (NOT the image — use Download Now for the image)
    const projectData = {
      text: state.text, font: state.font, fontSize: state.fontSize,
      textColor: state.textColor, effect: state.effect, density: state.density,
      direction: state.direction, bgType: state.bgType, bgColor: state.bgColor,
      gradFrom: state.gradFrom, gradTo: state.gradTo, gradStyle: state.gradStyle, bgAnim: state.bgAnim,
    };
    const blob = new Blob([JSON.stringify(projectData, null, 2)], { type: 'application/json' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href = url; a.download = 'textshape-settings.json'; a.click();
    URL.revokeObjectURL(url);
    toast('📋 Settings backup saved (JSON).');
  });

  document.getElementById('btnRemix').addEventListener('click', () => {
    // Randomize text color and effect for remix
    const effects = ['none','glow','outline','gradient','blur'];
    const colors  = ['#a78bfa','#f472b6','#34d399','#fb923c','#60a5fa','#ffffff'];
    state.effect    = effects[Math.floor(Math.random() * effects.length)];
    state.textColor = colors[Math.floor(Math.random() * colors.length)];
    document.getElementById('textColor').value = state.textColor;
    document.getElementById('textColorHex').textContent = state.textColor;
    setToggle('textEffectGroup', state.effect);
    scheduleRender(true);
    toast('⟳ Remixed! New color & effect applied.');
  });

  // ============================================================
  // INITIAL RENDER
  // ============================================================
  (function initDefault() {
    generatePlaceholderMask();
    state.bgType    = 'solid';
    state.bgColor   = '#000000';
    state.bgAnim    = 'nebula';
    state.text      = document.getElementById('textInput').value;
    state.font      = 'Dancing Script';
    state.fontSize  = 10;
    state.textColor = '#c4b5fd';
    state.effect    = 'glow';
    state.density   = 'medium';
    state.edgeMode  = 'silhouette';
    setToggle('bgTypeGroup',    'solid');
    setToggle('edgeModeGroup',  'silhouette');
    document.getElementById('bgSolidOpts').style.display    = '';
    document.getElementById('bgGradientOpts').style.display = 'none';
    document.getElementById('bgAnimatedOpts').style.display = 'none';
    document.getElementById('bgColor').value                = '#000000';
    document.getElementById('bgColorHex').textContent       = '#000000';
    document.getElementById('fontFamily').value             = 'Dancing Script';
    sliderFontSize.value = 10;
    document.getElementById('fontSizeVal').textContent      = 10;
    document.getElementById('textColor').value              = '#c4b5fd';
    document.getElementById('textColorHex').textContent     = '#c4b5fd';
    setToggle('textEffectGroup', 'glow');
    hidePlaceholder();
    stopBgLoop();
    TextRenderer.render({ ...buildConfig(), fadeProgress: 1 });
    setDefaultZoom();
  })();

  // ============================================================
  // MOBILE TABS
  // ============================================================
  (function initMobileTabs() {
    const tabs   = document.querySelectorAll('.mob-tab');
    const panelL = document.getElementById('panelLeft');
    const panelR = document.getElementById('panelRight');
    const closeButtons = document.querySelectorAll('.mobile-panel-close');
    if (!tabs.length) return;

    function closeMobilePanels() {
      panelL.classList.remove('mob-visible');
      panelR.classList.remove('mob-visible');
      tabs.forEach(t => t.classList.remove('active'));
      setTimeout(setDefaultZoom, 120);
    }

    tabs.forEach(tab => {
      tab.addEventListener('click', () => {
        tabs.forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
        if (tab.dataset.panel === 'left') {
          panelL.classList.add('mob-visible');
          panelR.classList.remove('mob-visible');
        } else {
          panelR.classList.add('mob-visible');
          panelL.classList.remove('mob-visible');
        }
        const target = document.getElementById(tab.dataset.section);
        if (target) setTimeout(() => target.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
      });
    });

    closeButtons.forEach(btn => btn.addEventListener('click', closeMobilePanels));

    if (window.innerWidth <= 680) {
      setTimeout(setDefaultZoom, 300);
    }
  })();

})();
