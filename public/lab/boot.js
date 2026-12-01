{
  const root = document.documentElement;
  const motionAllowed = matchMedia("(prefers-reduced-motion: no-preference)").matches && !navigator.connection?.saveData;
  root.classList.add("js");
  if (motionAllowed) root.classList.add("scrub-on");
}
