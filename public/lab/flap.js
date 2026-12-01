{
  const MANIFEST = { frames: 71, fps: 30, video: { file: "video.mp4" }, mobile: { file: "video-mobile.mp4" } };
  const BASE = "/lab/flap/";

  const root = document.documentElement;
  const section = document.querySelector(".flap");
  const video = section.querySelector(".flap__video");
  const { ScrollVideo } = window;

  const fallBack = () => root.classList.remove("scrub-on");

  const loadVideo = async (src) => {
    const response = await fetch(src);
    if (!response.ok) throw new Error(`video ${response.status}`);
    return URL.createObjectURL(await response.blob());
  };

  const start = async () => {
    if (!root.classList.contains("scrub-on")) return;
    if (!ScrollVideo?.motionAllowed()) return fallBack();
    video.addEventListener("error", fallBack, { once: true });
    video.src = await loadVideo(ScrollVideo.pickVideo(MANIFEST, BASE));
    const scrubber = ScrollVideo.videoScrubber(video, MANIFEST);
    const last = MANIFEST.frames - 1;
    const set = ScrollVideo.follow((f) => scrubber.frame(f));
    const read = () => {
      const r = section.getBoundingClientRect();
      const p = Math.min(1, Math.max(0, -r.top / (r.height - innerHeight)));
      set(last * Math.abs(1 - 2 * p));
    };
    addEventListener("scroll", read, { passive: true });
    addEventListener("resize", read, { passive: true });
    scrubber.frame(last);
    read();
    window.__flap = { scrubber, frames: MANIFEST.frames };
  };

  start().catch(fallBack);
}
