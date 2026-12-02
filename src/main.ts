import { bindCameraGestures } from "./cam";
import { Game } from "./game";
import { Input } from "./input";
import { bindSensitivity } from "./controlSensitivity";
import { EquipmentAudio } from "./audio";

const canvas = document.querySelector("#view");
if (!(canvas instanceof HTMLCanvasElement)) {
  throw new Error("Missing canvas");
}

const game = new Game(canvas);
const input = new Input();
bindSensitivity(document);
const audio = new EquipmentAudio();
const soundButton = document.querySelector<HTMLButtonElement>("#btn-sound");
if (soundButton) {
  const refreshSound = () => {
    soundButton.textContent = audio.enabled ? "Sound: On" : "Sound: Off";
    soundButton.setAttribute("aria-pressed", String(audio.enabled));
  };
  soundButton.addEventListener("click", () => { audio.setEnabled(!audio.enabled); refreshSound(); });
  refreshSound();
}

const menu = must("#menu");
const hud = must("#hud");
const garageUi = must("#garage-ui");
const end = must("#end");
const hudTitle = must("#hud-title");
const hudObjective = must("#hud-objective");
const hudHint = must("#hud-hint");
const hudMeters = must("#hud-meters");
const btnAction = must("#btn-action");
const btnSwitch = must("#btn-switch");
const btnCam = must("#btn-cam");
const stickAdjust = must("#stick-adjust");
const stickRight = must("#stick-right");
const labelRight = must("#label-right");
const craneAxes = must("#crane-axes");
const garageName = must("#garage-name");
const garageBlurb = must("#garage-blurb");
const endKicker = must("#end-kicker");
const endTitle = must("#end-title");
const endStars = must("#end-stars");
const endBody = must("#end-body");

input.bind(must("#stick-left"), must("#stick-right"));
input.bindButtons({
  action: btnAction,
  swap: btnSwitch,
  stickIn: must("#btn-stick-in"),
  stickOut: must("#btn-stick-out"),
});

menu.addEventListener("click", (event) => {
  const btn = (event.target as HTMLElement).closest("button[data-go]");
  if (!(btn instanceof HTMLElement)) return;
  const go = btn.dataset.go;
  if (go === "levee") game.startLevee();
  else if (go === "airfield") game.startAirfield();
  else if (go === "port") game.startPortBlackout();
  else if (go === "interstate") game.startInterstateCollapse();
  else if (go === "dam" || go === "mountain") game.startEarthworks(go);
  else if (go === "garage") game.showGarage();
});

must("#btn-menu").addEventListener("click", () => game.showMenu());
btnCam.addEventListener("pointerdown", (event) => {
  event.preventDefault();
  game.cycleCam();
});
window.addEventListener("keydown", (event) => {
  if (event.repeat) return;
  if (event.key.toLowerCase() === "c") game.cycleCam();
});
bindCameraGestures(
  canvas,
  (dx, dy) => game.orbitCam(dx, dy),
  (scale) => game.zoomCam(scale),
);
must("#btn-prev").addEventListener("click", () => game.nextGarage(-1));
must("#btn-next").addEventListener("click", () => game.nextGarage(1));
must("#btn-garage-back").addEventListener("click", () => game.showMenu());
must("#btn-replay").addEventListener("click", () => game.replay());
must("#btn-other").addEventListener("click", () => game.otherMission());
must("#btn-end-menu").addEventListener("click", () => game.showMenu());
hudHint.addEventListener("click", () => game.dismissHint());

const missionNames = new Map<string, string>();
menu.querySelectorAll<HTMLButtonElement>("button[data-go]").forEach((button) => {
  if (button.dataset.go && button.dataset.go !== "garage") missionNames.set(button.dataset.go, button.textContent ?? "");
});
let bestStars: Record<string, number> = {};
try {
  const saved: unknown = JSON.parse(localStorage.getItem("corps-command-medals") ?? "{}");
  if (saved && typeof saved === "object" && !Array.isArray(saved)) {
    for (const key of missionNames.keys()) {
      const value = (saved as Record<string, unknown>)[key];
      if (typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 3) bestStars[key] = value;
    }
  }
} catch { /* Private mode or unavailable storage: play remains available. */ }
function refreshMedals(): void {
  const completed = [...missionNames.keys()].filter(key => (bestStars[key] ?? 0) > 0).length;
  const progress = document.querySelector("#career-progress");
  if (progress) progress.textContent = `${completed}/${missionNames.size} completed · ${Object.values(bestStars).reduce((a,b)=>a+b,0)}/${missionNames.size*3} medals`;
  menu.querySelectorAll<HTMLButtonElement>("button[data-go]").forEach((button) => {
    const key = button.dataset.go ?? "";
    const name = missionNames.get(key);
    if (!name) return;
    const stars = bestStars[key] ?? 0;
    button.textContent = stars ? `${name} · ${"★".repeat(stars)}${"☆".repeat(3 - stars)}` : name;
  });
}
refreshMedals();

let lastMode = game.mode;
game.onChange = () => {
  if (game.mode !== lastMode) { input.reset(); lastMode = game.mode; }
  syncUi();
};
syncUi();

function syncUi(): void {
  const mode = game.end ? "end" : game.mode;
  menu.hidden = mode !== "menu";
  hud.hidden = mode !== "levee" && mode !== "airfield" && mode !== "dam" && mode !== "mountain";
  garageUi.hidden = mode !== "garage";
  end.hidden = mode !== "end";

  if (mode === "garage") {
    const cap = game.garageCaption();
    garageName.textContent = cap.name;
    garageBlurb.textContent = cap.blurb;
  }

  if (mode === "end" && game.end) {
    if (game.end.won && game.end.stars > (bestStars[game.end.mission] ?? 0)) {
      bestStars[game.end.mission] = game.end.stars;
      try { localStorage.setItem("corps-command-medals", JSON.stringify(bestStars)); } catch { /* Storage unavailable. */ }
      refreshMedals();
    }
    endKicker.textContent = game.end.won ? "Mission complete" : "Mission failed";
    endTitle.textContent = game.end.title;
    endBody.textContent = game.end.body;
    endStars.textContent = "★".repeat(game.end.stars) + "☆".repeat(Math.max(0, 3 - game.end.stars));
  }

  if (mode === "levee" || mode === "airfield" || mode === "dam" || mode === "mountain") {
    applyHud(true);
  }
}

function applyHud(rebuildMeters: boolean): void {
  const state = game.hud;
  hudTitle.textContent = state.title;
  hudObjective.textContent = state.objective;
  hudHint.textContent = state.hint;
  hudHint.hidden = !state.hint;
  btnAction.textContent = state.action;
  btnAction.hidden = !state.showAction;
  btnSwitch.textContent = state.swap;
  btnCam.dataset.view = game.camLabel();
  btnCam.setAttribute("aria-label", `Camera, ${game.camLabel()}`);
  stickAdjust.hidden = state.rightStick !== "crane";
  stickRight.hidden = state.rightStick === "none";
  craneAxes.hidden = state.rightStick !== "crane";
  labelRight.hidden = state.rightStick !== "blade";
  labelRight.textContent = "Lift · Tilt";
  if (rebuildMeters) {
    hudMeters.replaceChildren();
    for (const meter of state.meters) {
      const wrap = document.createElement("div");
      wrap.className = "meter";
      const label = document.createElement("span");
      label.textContent = meter.label;
      const track = document.createElement("i");
      const bar = document.createElement("b");
      if (meter.tone) bar.className = meter.tone;
      bar.style.width = `${Math.round(THREE_CLAMP(meter.value) * 100)}%`;
      track.append(bar);
      wrap.append(label, track);
      hudMeters.append(wrap);
    }
  }
}

function THREE_CLAMP(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function must(sel: string): HTMLElement {
  const el = document.querySelector(sel);
  if (!(el instanceof HTMLElement)) throw new Error(`Missing ${sel}`);
  return el;
}

window.addEventListener("resize", () => game.resize());

function frame(): void {
  input.update();
  game.step(input);
  audio.update(game.soundState(input));
  if (!hud.hidden) {
    applyHud(false);
    const bars = hudMeters.querySelectorAll("b");
    game.hud.meters.forEach((meter, i) => {
      const bar = bars[i];
      if (!(bar instanceof HTMLElement)) return;
      bar.style.width = `${Math.round(THREE_CLAMP(meter.value) * 100)}%`;
      bar.className = meter.tone ?? "";
    });
    if (game.end) syncUi();
  }
  input.endFrame();
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
