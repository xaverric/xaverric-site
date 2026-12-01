const root = document.documentElement;
const section = document.querySelector(".lamp");
const buttons = [...section.querySelectorAll(".pose")];
const note = section.querySelector("[data-note]");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

const NOTES = {
  loading: "Loading the model and three.js.",
  live: "Drag the lamp to turn it.",
  failed: "The 3D view could not start here, so this stays a still.",
};

let lamp = null;
let loading = null;

const press = (name) => buttons.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.pose === name)));
const busy = (on) => buttons.forEach((b) => (on ? b.setAttribute("aria-busy", "true") : b.removeAttribute("aria-busy")));
const say = (key) => (note.textContent = NOTES[key]);

const wake = async () => {
  busy(true);
  say("loading");
  try {
    const { createLamp } = await import("./lamp-live.js");
    lamp = await createLamp(section.querySelector(".lamp__canvas"));
    root.classList.add("lamp-live");
    say("live");
    window.__lamp = lamp;
    return lamp;
  } catch (error) {
    console.warn("3D unavailable, the still stays:", error.message);
    say("failed");
    return null;
  } finally {
    busy(false);
  }
};

const choose = async (name) => {
  press(name);
  loading ??= wake();
  const live = await loading;
  live?.pose(name, { animate: !reducedMotion.matches });
};

buttons.forEach((b) => b.addEventListener("click", () => choose(b.dataset.pose)));
