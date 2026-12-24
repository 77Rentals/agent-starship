import * as THREE from "three";

/** Small seeded random, so the stars and screens look the same on every load. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d") as CanvasRenderingContext2D];
}

function finish(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const cache = new Map<string, THREE.Texture>();
function cached(key: string, make: () => THREE.Texture): THREE.Texture {
  let t = cache.get(key);
  if (!t) {
    t = make();
    cache.set(key, t);
  }
  return t;
}

/** Deep space with stars, a soft nebula and a ringed planet: the viewscreen and lounge window. */
export function spaceTexture(): THREE.Texture {
  return cached("space", () => {
    const [c, g] = canvas(1024, 384);
    const bg = g.createLinearGradient(0, 0, 0, 384);
    bg.addColorStop(0, "#0a1233");
    bg.addColorStop(1, "#141d4a");
    g.fillStyle = bg;
    g.fillRect(0, 0, 1024, 384);
    const neb = g.createRadialGradient(300, 220, 10, 300, 220, 260);
    neb.addColorStop(0, "rgba(120, 90, 220, 0.45)");
    neb.addColorStop(1, "rgba(120, 90, 220, 0)");
    g.fillStyle = neb;
    g.fillRect(0, 0, 1024, 384);
    const rnd = seeded(7);
    for (let i = 0; i < 420; i++) {
      const r = rnd() < 0.08 ? 2.2 : rnd() * 1.3 + 0.4;
      g.fillStyle = `rgba(255, 255, 255, ${0.45 + rnd() * 0.55})`;
      g.beginPath();
      g.arc(rnd() * 1024, rnd() * 384, r, 0, Math.PI * 2);
      g.fill();
    }
    const planet = g.createRadialGradient(700, 170, 8, 730, 200, 90);
    planet.addColorStop(0, "#ffd8a0");
    planet.addColorStop(0.6, "#e08a4a");
    planet.addColorStop(1, "#5a2c3c");
    g.fillStyle = planet;
    g.beginPath();
    g.arc(730, 200, 80, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = "rgba(255, 226, 180, 0.7)";
    g.lineWidth = 5;
    g.beginPath();
    g.ellipse(730, 205, 135, 26, -0.25, 0, Math.PI * 2);
    g.stroke();
    return finish(c);
  });
}

/** A console screen: rows of light "text" on dark glass. Tinted by the material color. */
export function screenTexture(): THREE.Texture {
  return cached("screen", () => {
    const [c, g] = canvas(256, 256);
    g.fillStyle = "#1a2134";
    g.fillRect(0, 0, 256, 256);
    const rnd = seeded(3);
    for (let y = 14; y < 256; y += 18) {
      let x = 14;
      while (x < 230) {
        const w = 12 + rnd() * 50;
        g.fillStyle = `rgba(255, 255, 255, ${0.35 + rnd() * 0.6})`;
        g.fillRect(x, y, Math.min(w, 242 - x), 7);
        x += w + 8;
        if (rnd() < 0.25) break;
      }
    }
    const t = finish(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  });
}

/** The big operations wall display: charts and a booking grid. */
export function opsDisplayTexture(): THREE.Texture {
  return cached("ops-display", () => {
    const [c, g] = canvas(1024, 192);
    g.fillStyle = "#141a2c";
    g.fillRect(0, 0, 1024, 192);
    g.strokeStyle = "rgba(255, 255, 255, 0.08)";
    g.lineWidth = 1;
    for (let x = 0; x < 1024; x += 32) {
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, 192);
      g.stroke();
    }
    const rnd = seeded(11);
    const lines = ["#ff8a80", "#ffffff", "#ffcf6e"];
    lines.forEach((color, k) => {
      g.strokeStyle = color;
      g.lineWidth = 3;
      g.beginPath();
      let y = 60 + k * 40;
      for (let x = 20; x <= 600; x += 20) {
        y = Math.max(20, Math.min(172, y + (rnd() - 0.5) * 30));
        if (x === 20) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.stroke();
    });
    for (let row = 0; row < 6; row++) {
      for (let col = 0; col < 12; col++) {
        const on = rnd() < 0.55;
        g.fillStyle = on ? "rgba(255, 120, 110, 0.85)" : "rgba(255, 255, 255, 0.12)";
        g.fillRect(650 + col * 30, 22 + row * 26, 24, 18);
      }
    }
    return finish(c);
  });
}

/** Room name painted on the floor. */
export function labelTexture(text: string, color: string): THREE.Texture {
  return cached(`label:${text}:${color}`, () => {
    const [c, g] = canvas(1024, 192);
    g.fillStyle = color;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.font = '700 112px "Bahnschrift", "DIN Alternate", "Arial Narrow", system-ui, sans-serif';
    const label = text.toUpperCase().split("").join(String.fromCharCode(8202));
    g.fillText(label, 512, 100, 980);
    return finish(c);
  });
}

/** A soft round glow, used under holograms and for the nebula behind the ship. */
export function glowTexture(): THREE.Texture {
  return cached("glow", () => {
    const [c, g] = canvas(128, 128);
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, "rgba(255, 255, 255, 1)");
    grad.addColorStop(0.35, "rgba(255, 255, 255, 0.45)");
    grad.addColorStop(1, "rgba(255, 255, 255, 0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    return finish(c);
  });
}

const LABEL_ROW = 192;

/**
 * Every painted name on board in one texture, one row each, so all labels and door signs
 * draw together. Returns the texture and the row of each name.
 */
export function labelAtlas(names: string[]): { texture: THREE.Texture; row: (name: string) => number; rows: number } {
  const key = `atlas:${names.join("|")}`;
  const texture = cached(key, () => {
    const [c, g] = canvas(1024, LABEL_ROW * names.length);
    g.fillStyle = "#ffffff";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.font = '700 112px "Bahnschrift", "DIN Alternate", "Arial Narrow", system-ui, sans-serif';
    names.forEach((name, i) => {
      const label = name.toUpperCase().split("").join(String.fromCharCode(8202));
      g.fillText(label, 512, LABEL_ROW * i + 100, 980);
    });
    return finish(c);
  });
  return { texture, row: (name) => names.indexOf(name), rows: names.length };
}

/** One sign row in signAtlas: panel height in pixels (the sign's full height). */
const SIGN_ROW = 160;
const SIGN_W = 768;

function roundedPath(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/**
 * Room name signs, one row each: a dark panel, the name, and a thin bar in the room's accent.
 * Drawn a little over the largest size a sign reaches on screen. Not cached: the caller owns
 * the texture and disposes it. `u` is the part of each row the panel covers (0..1 across).
 */
export function signAtlas(signs: { name: string; accent: string }[]): {
  texture: THREE.Texture;
  rows: { u: [number, number]; aspect: number }[];
} {
  const [c, g] = canvas(SIGN_W, SIGN_ROW * signs.length);
  g.font = '700 80px "Bahnschrift", "DIN Alternate", "Arial Narrow", system-ui, sans-serif';
  g.textAlign = "center";
  g.textBaseline = "middle";
  const rows = signs.map((s, i) => {
    const label = s.name.toUpperCase().split("").join(String.fromCharCode(8202));
    const w = Math.min(SIGN_W - 8, Math.ceil(g.measureText(label).width) + 94);
    const x = Math.floor((SIGN_W - w) / 2);
    const y = SIGN_ROW * i;
    roundedPath(g, x + 3, y + 5, w - 6, SIGN_ROW - 10, 25);
    g.fillStyle = "rgba(14, 19, 44, 0.9)";
    g.fill();
    g.lineWidth = 3.5;
    g.strokeStyle = "rgba(230, 236, 255, 0.28)";
    g.stroke();
    roundedPath(g, x + 37, y + SIGN_ROW - 33, w - 74, 10, 5);
    g.fillStyle = s.accent;
    g.fill();
    g.fillStyle = "#F6F3EC";
    g.fillText(label, SIGN_W / 2, y + 70, SIGN_W - 100);
    return { u: [x / SIGN_W, (x + w) / SIGN_W] as [number, number], aspect: w / SIGN_ROW };
  });
  return { texture: finish(c), rows };
}

/** Chevrons for the corridor's centre strip; they scroll toward the bridge. */
export function chevronTexture(): THREE.Texture {
  return cached("chevrons", () => {
    const [c, g] = canvas(64, 32);
    g.fillStyle = "rgba(0, 0, 0, 1)";
    g.fillRect(0, 0, 64, 32);
    g.strokeStyle = "#ffffff";
    g.lineWidth = 7;
    g.lineCap = "round";
    g.beginPath();
    g.moveTo(22, 6);
    g.lineTo(38, 16);
    g.lineTo(22, 26);
    g.stroke();
    const t = finish(c);
    t.wrapS = THREE.RepeatWrapping;
    return t;
  });
}

/** Operations' wall map: a made-up coastline with three made-up ports. */
export const MAP_CITIES: { name: string; u: number; v: number }[] = [
  { name: "Port Alder", u: 0.2, v: 0.36 },
  { name: "Northbay", u: 0.5, v: 0.22 },
  { name: "Highmoor", u: 0.62, v: 0.78 },
];

export function opsMapTexture(): THREE.Texture {
  return cached("ops-map", () => {
    const W = 1024;
    const H = 300;
    const [c, g] = canvas(W, H);
    g.fillStyle = "#0f1830";
    g.fillRect(0, 0, W, H);
    g.strokeStyle = "rgba(120, 170, 255, 0.10)";
    g.lineWidth = 1;
    for (let x = 0; x < W; x += 32) {
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, H);
      g.stroke();
    }
    for (let y = 0; y < H; y += 32) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(W, y);
      g.stroke();
    }
    // Land: everything south of a wavy coast.
    g.fillStyle = "#1f3a4a";
    g.beginPath();
    g.moveTo(0, 150);
    const rnd = seeded(21);
    for (let x = 0; x <= W; x += 32) {
      const y = 120 - Math.sin(x / 160) * 40 + Math.sin(x / 47) * 10 + rnd() * 8 - (x > 400 && x < 560 ? 40 : 0);
      g.lineTo(x, Math.max(30, y));
    }
    g.lineTo(W, H);
    g.lineTo(0, H);
    g.closePath();
    g.fill();
    g.strokeStyle = "rgba(111, 231, 255, 0.55)";
    g.lineWidth = 3;
    g.stroke();
    // Mountains: little chevrons inland.
    g.strokeStyle = "rgba(255, 255, 255, 0.18)";
    g.lineWidth = 2;
    for (let i = 0; i < 26; i++) {
      const x = 380 + rnd() * 420;
      const y = 170 + rnd() * 110;
      g.beginPath();
      g.moveTo(x - 10, y + 6);
      g.lineTo(x, y - 6);
      g.lineTo(x + 10, y + 6);
      g.stroke();
    }
    g.font = '600 26px "Bahnschrift", "Arial Narrow", system-ui, sans-serif';
    g.textBaseline = "middle";
    for (const city of MAP_CITIES) {
      const x = city.u * W;
      const y = city.v * H;
      g.fillStyle = "rgba(255, 207, 110, 0.35)";
      g.beginPath();
      g.arc(x, y, 16, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#ffffff";
      g.fillText(city.name.toUpperCase(), x + 24, y - 2);
    }
    g.fillStyle = "rgba(255, 255, 255, 0.5)";
    g.font = '600 20px "Bahnschrift", "Arial Narrow", system-ui, sans-serif';
    g.fillText("ROUTES", 24, 22);
    return finish(c);
  });
}

/** A distant planet, one of three looks, with transparent space around it. */
export function planetTexture(variant: number): THREE.Texture {
  return cached(`planet:${variant}`, () => {
    const S = 512;
    const [c, g] = canvas(S, S);
    const looks = [
      ["#bff3ff", "#3fa7c9", "#163a6b", "rgba(220, 245, 255, 0.55)"],
      ["#ffe1a8", "#e08a4a", "#5a2c3c", "rgba(255, 226, 180, 0.7)"],
      ["#f3d9ff", "#9a6fd6", "#2c2060", "rgba(230, 210, 255, 0.6)"],
    ][variant % 3];
    const R = 150;
    const cx = S / 2;
    const cy = S / 2;
    const ringBack = () => {
      if (variant % 3 === 0) return;
      g.strokeStyle = looks[3];
      g.lineWidth = 10;
      g.beginPath();
      g.ellipse(cx, cy, R * 1.65, R * 0.34, -0.3, Math.PI, Math.PI * 2);
      g.stroke();
    };
    ringBack();
    const body = g.createRadialGradient(cx - R * 0.4, cy - R * 0.4, R * 0.1, cx, cy, R);
    body.addColorStop(0, looks[0]);
    body.addColorStop(0.55, looks[1]);
    body.addColorStop(1, looks[2]);
    g.fillStyle = body;
    g.beginPath();
    g.arc(cx, cy, R, 0, Math.PI * 2);
    g.fill();
    g.save();
    g.clip();
    const rnd = seeded(31 + variant);
    g.globalAlpha = 0.22;
    for (let i = 0; i < 7; i++) {
      g.fillStyle = i % 2 ? "#ffffff" : looks[2];
      const y = cy - R + rnd() * R * 2;
      g.fillRect(cx - R, y, R * 2, 6 + rnd() * 16);
    }
    g.restore();
    g.globalAlpha = 1;
    if (variant % 3 !== 0) {
      g.strokeStyle = looks[3];
      g.lineWidth = 10;
      g.beginPath();
      g.ellipse(cx, cy, R * 1.65, R * 0.34, -0.3, 0, Math.PI);
      g.stroke();
    }
    return finish(c);
  });
}

/** Share of the nebula's half width that stays solid before it fades to nothing at the edge. */
const NEBULA_SOLID = 0.6;

/** A soft nebula: a few overlapping coloured clouds and some bright stars. */
export function nebulaTexture(variant: number): THREE.Texture {
  return cached(`nebula:${variant}`, () => {
    const S = 512;
    const [c, g] = canvas(S, S);
    const colors = [
      ["120, 90, 220", "60, 160, 230", "230, 110, 190"],
      ["60, 200, 190", "90, 120, 230", "160, 230, 150"],
      ["240, 140, 90", "200, 80, 160", "120, 90, 220"],
    ][variant % 3];
    const rnd = seeded(51 + variant);
    for (let i = 0; i < 9; i++) {
      const x = 120 + rnd() * 272;
      const y = 120 + rnd() * 272;
      const r = 80 + rnd() * 120;
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, `rgba(${colors[i % 3]}, 0.42)`);
      grad.addColorStop(1, `rgba(${colors[i % 3]}, 0)`);
      g.fillStyle = grad;
      g.fillRect(0, 0, S, S);
    }
    for (let i = 0; i < 40; i++) {
      const x = 80 + rnd() * 352;
      const y = 80 + rnd() * 352;
      g.fillStyle = `rgba(255, 255, 255, ${0.4 + rnd() * 0.6})`;
      g.beginPath();
      g.arc(x, y, rnd() < 0.15 ? 2.6 : 1.3, 0, Math.PI * 2);
      g.fill();
    }
    // The clouds run past the canvas edge; fade everything out well inside it so the plane's
    // square sides never show.
    g.globalCompositeOperation = "destination-in";
    const fade = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    fade.addColorStop(NEBULA_SOLID, "rgba(0, 0, 0, 1)");
    fade.addColorStop(1, "rgba(0, 0, 0, 0)");
    g.fillStyle = fade;
    g.fillRect(0, 0, S, S);
    g.globalCompositeOperation = "source-over";
    return finish(c);
  });
}

/** Big centred text for the bridge viewscreen, on a clear background. Not cached: the text changes. */
export function viewscreenTextTexture(text: string): THREE.CanvasTexture {
  const [c, g] = canvas(1024, 192);
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.font = '700 120px "Bahnschrift", "DIN Alternate", "Arial Narrow", system-ui, sans-serif';
  g.shadowColor = "rgba(0, 0, 0, 0.7)";
  g.shadowBlur = 16;
  g.fillStyle = "#F5CF6A";
  g.fillText(text, 512, 100, 1000);
  return finish(c);
}
