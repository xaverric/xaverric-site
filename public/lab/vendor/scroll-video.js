// Seek runtime for scrub-video.mjs output: scroll, pointer or drag -> frame -> video.currentTime or a canvas frame sequence.
// Classic script, inline it into a single-file page; exposes window.ScrollVideo. Ideas from oil-oil/oil-motion (MIT).
const ScrollVideo = (() => {
  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
  const wrap = (v, n) => ((v % n) + n) % n;

  const motionAllowed = () =>
    matchMedia("(prefers-reduced-motion: no-preference)").matches && !navigator.connection?.saveData && !matchMedia("print").matches;

  const pickVideo = (manifest, base = "", phone = "(max-width: 760px)") =>
    base + (manifest.mobile && matchMedia(phone).matches ? manifest.mobile.file : manifest.video.file);

  const onPresented = (video, done) => {
    let called = false;
    const once = () => called || ((called = true), done());
    video.requestVideoFrameCallback?.(once);
    setTimeout(once, 60);
  };

  const videoScrubber = (video, { frames, fps }) => {
    let target = 0;
    let shown = -1;
    let busy = false;
    const seek = () => {
      if (busy || target === shown || video.readyState < 1) return;
      busy = true;
      shown = target;
      video.currentTime = (target + 0.5) / fps;
    };
    video.addEventListener("seeked", () => onPresented(video, () => ((busy = false), seek())));
    video.addEventListener("loadedmetadata", seek);
    return {
      frame: (f) => ((target = clamp(Math.round(f), 0, frames - 1)), seek()),
      get shown() { return shown; },
    };
  };

  const coarseToFine = (count) => {
    const seen = new Set();
    return [16, 8, 4, 2, 1].flatMap((step) => Array.from({ length: Math.ceil(count / step) }, (_, i) => i * step))
      .concat(count - 1).filter((i) => i < count && !seen.has(i) && seen.add(i));
  };

  const sequenceScrubber = (canvas, { frames, pattern, base = "", width, height, concurrency = 6 }) => {
    const ctx = canvas.getContext("2d");
    const images = new Array(frames);
    const url = (i) => base + pattern.replace(/%0(\d)d/, (_, n) => String(i + 1).padStart(Number(n), "0"));
    let target = 0;
    let drawn = -1;
    let raf = 0;
    canvas.width = width;
    canvas.height = height;
    const nearest = (f) => {
      for (let d = 0; d < frames; d++) {
        if (images[f - d]) return f - d;
        if (images[f + d]) return f + d;
      }
      return -1;
    };
    const draw = () => {
      raf = 0;
      const f = nearest(target);
      if (f < 0 || f === drawn) return;
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(images[f], 0, 0, width, height);
      drawn = f;
      canvas.dataset.frame = f;
    };
    const schedule = () => raf || (raf = requestAnimationFrame(draw));
    const queue = coarseToFine(frames);
    const load = async () => {
      for (let i = queue.shift(); i !== undefined; i = queue.shift()) {
        const img = new Image();
        img.src = url(i);
        try { await img.decode(); images[i] = img; schedule(); } catch {}
      }
    };
    Array.from({ length: concurrency }, load);
    return {
      frame: (f) => ((target = clamp(Math.round(f), 0, frames - 1)), schedule()),
      get shown() { return drawn; },
    };
  };

  const atlasScrubber = (canvas, { sheets, columns, perSheet, cell }, frames, base = "") => {
    const ctx = canvas.getContext("2d");
    const images = sheets.map((sheet) => Object.assign(new Image(), { src: base + sheet }));
    let target = 0;
    let drawn = -1;
    canvas.width = cell.width;
    canvas.height = cell.height;
    const draw = () => {
      const img = images[Math.floor(target / perSheet)];
      if (!img.complete || target === drawn) return;
      const i = target % perSheet;
      ctx.clearRect(0, 0, cell.width, cell.height);
      ctx.drawImage(img, (i % columns) * cell.width, Math.floor(i / columns) * cell.height, cell.width, cell.height, 0, 0, cell.width, cell.height);
      drawn = target;
    };
    images.forEach((img) => img.addEventListener("load", draw));
    return {
      frame: (f) => ((target = clamp(Math.round(f), 0, frames - 1)), draw()),
      get shown() { return drawn; },
    };
  };

  const follow = (apply, smooth = 0.2) => {
    let current = null;
    let goal = 0;
    let raf = 0;
    const tick = () => {
      current += (goal - current) * smooth;
      if (Math.abs(goal - current) < 0.05) current = goal;
      apply(current);
      raf = current === goal ? 0 : requestAnimationFrame(tick);
    };
    return (value) => {
      goal = value;
      current ??= value;
      raf ||= requestAnimationFrame(tick);
    };
  };

  const scrollDrive = (section, scrubber, frames, { scrub = 0.5, start = "top top", end = "bottom bottom" } = {}) => {
    if (window.ScrollTrigger) {
      const state = { frame: 0 };
      return gsap.to(state, { frame: frames - 1, ease: "none", onUpdate: () => scrubber.frame(state.frame), scrollTrigger: { trigger: section, start, end, scrub } });
    }
    const set = follow((f) => scrubber.frame(f));
    const read = () => {
      const r = section.getBoundingClientRect();
      set(clamp(-r.top / (r.height - innerHeight), 0, 1) * (frames - 1));
    };
    addEventListener("scroll", read, { passive: true });
    read();
  };

  const pointerDrive = (el, scrubber, frames) => {
    const set = follow((f) => scrubber.frame(f));
    el.addEventListener("pointermove", (e) => {
      const r = el.getBoundingClientRect();
      set(clamp((e.clientX - r.left) / r.width, 0, 1) * (frames - 1));
    });
  };

  const dragDrive = (el, scrubber, frames, { pxPerFrame = 8, loop = true, step = 1 } = {}) => {
    let value = 0;
    let grab = null;
    const set = follow((f) => scrubber.frame(loop ? wrap(Math.round(f), frames) : f));
    const move = (to) => set((value = loop ? to : clamp(to, 0, frames - 1)));
    el.addEventListener("pointerdown", (e) => { el.setPointerCapture(e.pointerId); grab = { x: e.clientX, from: value }; });
    el.addEventListener("pointermove", (e) => grab && move(grab.from - (e.clientX - grab.x) / pxPerFrame));
    el.addEventListener("pointerup", () => (grab = null));
    el.addEventListener("pointercancel", () => (grab = null));
    el.addEventListener("keydown", (e) => {
      const delta = { ArrowLeft: -step, ArrowRight: step }[e.key];
      if (delta) { e.preventDefault(); move(value + delta); }
    });
  };

  return { motionAllowed, pickVideo, videoScrubber, sequenceScrubber, atlasScrubber, follow, scrollDrive, pointerDrive, dragDrive };
})();
window.ScrollVideo = ScrollVideo;
