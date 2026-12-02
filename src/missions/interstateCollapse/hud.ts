import { scaleStick, bindSensitivity } from "../../controlSensitivity";
import "./interstate.css";

export type Stick = { x: number; y: number };

export type InterstateHudView = {
  objective: string;
  hint: string;
  action: string;
  swap: string;
  cam: string;
  leftLabel: string;
  rightMode: "arm" | "blade";
  showAction: boolean;
  showStick: boolean;
  meters: { label: string; value: number; tone?: "good" | "warn" | "bad" }[];
};

function clampStick(x: number, y: number): Stick {
  return scaleStick(x, y);
}

/** Self-contained two-thumb HUD for Interstate Collapse only. */
export class InterstateHud {
  readonly left: Stick = { x: 0, y: 0 };
  readonly right: Stick = { x: 0, y: 0 };
  actionHeld = false;
  actionPressed = false;
  switchPressed = false;
  menuPressed = false;
  stickIn = false;
  stickOut = false;

  private root: HTMLElement;
  private hintEl: HTMLButtonElement;
  private objEl: HTMLElement;
  private actionEl: HTMLButtonElement;
  private swapEl: HTMLButtonElement;
  private camEl: HTMLButtonElement;
  private stickRow: HTMLElement;
  private metersEl: HTMLElement;
  private leftLabel: HTMLElement;
  private rightLabel: HTMLElement;
  private armAxes: HTMLElement;
  private pointers = new Map<number, { side: "left" | "right" }>();
  private keys = new Set<string>();
  private actionButtonDown = false;
  private stickInButton = false;
  private stickOutButton = false;
  private onKeyDown: (event: KeyboardEvent) => void;
  private onKeyUp: (event: KeyboardEvent) => void;

  constructor(onMenu: () => void, onDismissHint: () => void, onCam: () => void) {
    this.root = document.createElement("div");
    this.root.id = "interstate-hud";
    this.root.innerHTML = `
      <div class="top">
        <button type="button" data-role="menu">Menu</button>
        <button type="button" class="speed-setting" data-sensitivity>Speed</button>
        <div class="copy">
          <p class="title">Interstate Collapse</p>
          <p class="obj"></p>
        </div>
      </div>
      <div class="col">
        <button type="button" class="hint" hidden></button>
        <div class="meters"></div>
      </div>
      <div class="stick left" data-stick="left">
        <span class="lbl">Drive</span>
        <i></i>
      </div>
      <div class="stick right" data-stick="right">
        <span class="lbl">Blade</span>
        <span class="arm-axes" hidden>
          <span class="axis top">Boom</span>
          <span class="axis mid">Swing</span>
        </span>
        <i></i>
      </div>
      <div class="actions">
        <button type="button" data-role="cam">Cam</button>
        <button type="button" data-role="swap">Dozer</button>
        <div class="row" data-role="stick-row">
          <button type="button" data-role="stick-in">In</button>
          <button type="button" data-role="stick-out">Out</button>
        </div>
        <button type="button" class="action" data-role="action">Break</button>
      </div>
    `;
    document.body.append(this.root);
    bindSensitivity(this.root);

    this.hintEl = this.root.querySelector(".hint") as HTMLButtonElement;
    this.objEl = this.root.querySelector(".obj") as HTMLElement;
    this.actionEl = this.root.querySelector("[data-role=action]") as HTMLButtonElement;
    this.swapEl = this.root.querySelector("[data-role=swap]") as HTMLButtonElement;
    this.camEl = this.root.querySelector("[data-role=cam]") as HTMLButtonElement;
    this.stickRow = this.root.querySelector("[data-role=stick-row]") as HTMLElement;
    this.metersEl = this.root.querySelector(".meters") as HTMLElement;
    this.leftLabel = this.root.querySelector(".stick.left .lbl") as HTMLElement;
    this.rightLabel = this.root.querySelector(".stick.right .lbl") as HTMLElement;
    this.armAxes = this.root.querySelector(".arm-axes") as HTMLElement;

    this.root.querySelector("[data-role=menu]")?.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      this.menuPressed = true;
      onMenu();
    });
    this.swapEl.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      this.switchPressed = true;
    });
    this.camEl.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      onCam();
    });
    const hold = (el: HTMLElement, set: (on: boolean) => void, press?: () => void) => {
      el.addEventListener("pointerdown", (event) => {
        event.preventDefault();
        el.setPointerCapture(event.pointerId);
        set(true);
        press?.();
      });
      const up = () => set(false);
      el.addEventListener("pointerup", up);
      el.addEventListener("pointercancel", up);
      el.addEventListener("lostpointercapture", up);
    };
    hold(this.actionEl, (on) => {
      this.actionButtonDown = on;
    }, () => {
      this.actionPressed = true;
    });
    hold(this.root.querySelector("[data-role=stick-in]") as HTMLElement, (on) => {
      this.stickInButton = on;
    });
    hold(this.root.querySelector("[data-role=stick-out]") as HTMLElement, (on) => {
      this.stickOutButton = on;
    });
    this.hintEl.addEventListener("click", () => onDismissHint());

    this.bindStick(this.root.querySelector("[data-stick=left]") as HTMLElement, "left");
    this.bindStick(this.root.querySelector("[data-stick=right]") as HTMLElement, "right");

    this.onKeyDown = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if (this.keys.has(key)) return;
      this.keys.add(key);
      if (event.key === " " || event.key === "Tab") event.preventDefault();
      if (key === "v" || event.key === "Tab") this.switchPressed = true;
      if (event.key === " ") this.actionPressed = true;
      if (key === "m" || event.key === "escape") {
        this.menuPressed = true;
        onMenu();
      }
    };
    this.onKeyUp = (event: KeyboardEvent) => {
      this.keys.delete(event.key.toLowerCase());
    };
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.resetControls);
    document.addEventListener("visibilitychange", this.onVisibility);
  }

  updateView(view: InterstateHudView): void {
    this.objEl.textContent = view.objective;
    this.hintEl.textContent = view.hint;
    this.hintEl.hidden = !view.hint;
    this.actionEl.textContent = view.action;
    this.actionEl.hidden = !view.showAction;
    this.swapEl.textContent = view.swap;
    this.camEl.dataset.view = view.cam;
    this.camEl.setAttribute("aria-label", `Camera, ${view.cam}`);
    this.leftLabel.textContent = view.leftLabel;
    const arm = view.rightMode === "arm";
    this.armAxes.hidden = !arm;
    this.rightLabel.hidden = arm;
    if (!arm) this.rightLabel.textContent = "Lift · Tilt";
    this.stickRow.hidden = !view.showStick;
    if (this.metersEl.children.length !== view.meters.length) {
      this.metersEl.replaceChildren();
      for (const _meter of view.meters) {
        const wrap = document.createElement("div");
        wrap.className = "meter";
        const label = document.createElement("span");
        const track = document.createElement("i");
        const bar = document.createElement("b");
        track.append(bar);
        wrap.append(label, track);
        this.metersEl.append(wrap);
      }
    }
    view.meters.forEach((meter, index) => {
      const wrap = this.metersEl.children[index];
      const label = wrap.querySelector("span");
      const bar = wrap.querySelector("b");
      if (label && label.textContent !== meter.label) label.textContent = meter.label;
      if (bar) {
        bar.className = meter.tone ?? "";
        bar.style.width = `${Math.round(Math.max(0, Math.min(1, meter.value)) * 100)}%`;
      }
    });
  }

  poll(): void {
    if (!this.hasPointer("left")) {
      const x = (this.keys.has("d") ? 1 : 0) - (this.keys.has("a") ? 1 : 0);
      const y = (this.keys.has("w") ? 1 : 0) - (this.keys.has("s") ? 1 : 0);
      const next = clampStick(x, y);
      this.left.x = next.x;
      this.left.y = next.y;
    }
    if (!this.hasPointer("right")) {
      const x = (this.keys.has("l") ? 1 : 0) - (this.keys.has("j") ? 1 : 0);
      const y = (this.keys.has("i") ? 1 : 0) - (this.keys.has("k") ? 1 : 0);
      const next = clampStick(x, y);
      this.right.x = next.x;
      this.right.y = next.y;
    }
    this.actionHeld = this.actionButtonDown || this.keys.has(" ");
    this.stickIn = this.stickInButton || this.keys.has("q");
    this.stickOut = this.stickOutButton || this.keys.has("e");
  }

  endFrame(): void {
    this.actionPressed = false;
    this.switchPressed = false;
    this.menuPressed = false;
  }

  private onVisibility = (): void => { if (document.hidden) this.resetControls(); };

  private resetControls = (): void => {
    this.keys.clear();
    this.pointers.clear();
    this.left.x = this.left.y = this.right.x = this.right.y = 0;
    this.actionHeld = this.actionPressed = this.switchPressed = this.menuPressed = false;
    this.actionButtonDown = false;
    this.stickIn = this.stickOut = this.stickInButton = this.stickOutButton = false;
    this.root.querySelectorAll(".stick i").forEach((el) => {
      if (el instanceof HTMLElement) el.style.transform = "";
    });
  };

  dispose(): void {
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.resetControls);
    document.removeEventListener("visibilitychange", this.onVisibility);
    this.root.remove();
  }

  private hasPointer(side: "left" | "right"): boolean {
    for (const value of this.pointers.values()) {
      if (value.side === side) return true;
    }
    return false;
  }

  private bindStick(el: HTMLElement, side: "left" | "right"): void {
    el.addEventListener("pointerdown", (event) => {
      el.setPointerCapture(event.pointerId);
      this.pointers.set(event.pointerId, { side });
      this.moveStick(side, el, event);
    });
    el.addEventListener("pointermove", (event) => {
      if (!this.pointers.has(event.pointerId)) return;
      this.moveStick(side, el, event);
    });
    const end = (event: PointerEvent) => {
      if (!this.pointers.has(event.pointerId)) return;
      this.pointers.delete(event.pointerId);
      const stick = side === "left" ? this.left : this.right;
      stick.x = 0;
      stick.y = 0;
      const knob = el.querySelector("i");
      if (knob instanceof HTMLElement) knob.style.transform = "";
    };
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
    el.addEventListener("lostpointercapture", end);
  }

  private moveStick(side: "left" | "right", el: HTMLElement, event: PointerEvent): void {
    const rect = el.getBoundingClientRect();
    const stick = clampStick(
      (event.clientX - (rect.left + rect.width / 2)) / (rect.width * 0.5),
      -(event.clientY - (rect.top + rect.height / 2)) / (rect.height * 0.5),
    );
    const target = side === "left" ? this.left : this.right;
    target.x = stick.x;
    target.y = stick.y;
    const knob = el.querySelector("i");
    if (knob instanceof HTMLElement) {
      knob.style.transform = `translate(${stick.x * rect.width * 0.225}px, ${-stick.y * rect.height * 0.225}px)`;
    }
  }
}
