/**
 * exportManager.js
 * Handles PNG, hi-res, and animated GIF export.
 * Uses canvas for PNG/hi-res and gif.js for GIF.
 */

const ExportManager = (() => {

  // ---- Download canvas as PNG ----
  function downloadPNG(canvas, filename = 'textshape-studio.png', scale = 1) {
    const exportCanvas = document.createElement('canvas');
    exportCanvas.width  = canvas.width  * scale;
    exportCanvas.height = canvas.height * scale;
    const ectx = exportCanvas.getContext('2d');
    ectx.scale(scale, scale);
    ectx.drawImage(canvas, 0, 0);

    exportCanvas.toBlob(blob => {
      const url  = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href  = url;
      link.download = filename;
      link.click();
      URL.revokeObjectURL(url);
    }, 'image/png');
  }

  // ---- Download at custom resolution ----
  function downloadAtSize(renderFn, width, height, filename) {
    const offCanvas = document.createElement('canvas');
    offCanvas.width  = width;
    offCanvas.height = height;
    renderFn(offCanvas, width, height);
    offCanvas.toBlob(blob => {
      const url  = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href  = url;
      link.download = filename;
      link.click();
      URL.revokeObjectURL(url);
    }, 'image/png');
  }

  // ---- Simple GIF export via frame capture ----
  // We'll create a minimal GIF by capturing multiple frames of the canvas
  // using the gif.js library loaded from CDN dynamically
  function downloadGIF(canvas, cfg, renderFn, showToast) {
    showToast('⏳ Generating GIF… this may take a moment');

    // Load gif.js dynamically
    const script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/gif.js@0.2.0/dist/gif.js';
    script.onload = () => {
      const gif = new GIF({
        workers: 2,
        quality: 8,
        width: canvas.width,
        height: canvas.height,
        workerScript: 'https://cdn.jsdelivr.net/npm/gif.js@0.2.0/dist/gif.worker.js',
      });

      const frames = 30;
      const tempCanvas = document.createElement('canvas');
      tempCanvas.width  = canvas.width;
      tempCanvas.height = canvas.height;

      for (let f = 0; f < frames; f++) {
        const progress = f / frames;
        renderFn(tempCanvas, progress);
        gif.addFrame(tempCanvas, { delay: 80, copy: true });
      }

      gif.on('finished', blob => {
        const url  = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href  = url;
        link.download = 'textshape-animated.gif';
        link.click();
        URL.revokeObjectURL(url);
        showToast('✅ GIF downloaded!');
      });

      gif.render();
    };
    script.onerror = () => {
      showToast('⚠ GIF library unavailable. Downloading PNG instead.');
      downloadPNG(canvas, 'textshape-animated-frame.png');
    };
    document.head.appendChild(script);
  }

  return { downloadPNG, downloadAtSize, downloadGIF };

})();
