const KEY = "corps-command-control-sensitivity";
const levels = [40, 60, 80, 100];
let value = 80;
try {
  const saved = Number(localStorage.getItem(KEY));
  if (levels.includes(saved)) value = saved;
} catch { /* Storage is optional. */ }

export function scaleStick(x: number, y: number): { x: number; y: number } {
  const factor = value / 100 / Math.max(1, Math.hypot(x, y));
  return { x: x * factor, y: y * factor };
}

export function bindSensitivity(root: ParentNode): void {
  const update = () => document.querySelectorAll<HTMLButtonElement>("[data-sensitivity]").forEach(button => {
    button.textContent = "Speed " + value + "%";
    button.setAttribute("aria-label", "Control sensitivity " + value + " percent; tap to change");
  });
  root.querySelectorAll<HTMLButtonElement>("[data-sensitivity]").forEach(button => {
    button.addEventListener("click", () => {
      value = levels[(levels.indexOf(value) + 1) % levels.length];
      try { localStorage.setItem(KEY, String(value)); } catch { /* Optional storage. */ }
      update();
    });
  });
  update();
}
