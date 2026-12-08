// Yuletide's wallpaper: a still winter night behind the threads. It's drawn
// in layers so it fits any pane: the sky is a CSS gradient that stretches,
// snow hangs in the air as a tile that repeats, the hills and a cabin with a
// lit window sit along the bottom, and a stand of snowy firs grows at each
// side, the left one dressed with a star and baubles. Nothing in it moves,
// so it never costs a repaint.

const r = (n) => Math.round(n * 10) / 10;

export const NIGHT = {
  sky: "linear-gradient(180deg, #071421 0%, #0b1d2e 38%, #12293d 70%, #1d3a50 100%)",
  snow: "#f3f7fb",
  snowShade: "#c4d4e2",
  hillFar: "#5f7c94",
  firs: "#0a2a1c",
  firsFar: "#16384a",
  firLit: "#123d29",
  trunk: "#3a2416",
  cabin: "#2b1b14",
  roof: "#eef4f9",
  window: "#ffcf70",
  glow: "#ffb347",
};

// A fir: tiers stacked from the bottom up, each with a point, bowed sides, a
// scalloped hem and a cap of snow along it.
function fir({ x, base, height, width, fill, snow = NIGHT.snow, lit = null, trunk = NIGHT.trunk }) {
  const tiers = 5;
  const trunkH = height * 0.07;
  const top = base - height;
  const body = [];
  const caps = [];
  const shine = [];
  for (let i = 0; i < tiers; i++) {
    // Tier i runs from t0 to t1 (fractions of the height above the trunk).
    const t1 = 1 - i / (tiers + 0.6);
    const tTop = top + (base - trunkH - top) * (i === 0 ? 0 : (i - 0.55) / tiers);
    const tBottom = top + (base - trunkH - top) * ((i + 1) / tiers);
    const half = (width / 2) * (0.32 + 0.68 * ((i + 1) / tiers)) * (0.9 + 0.1 * t1);
    const h = tBottom - tTop;
    const hem = [];
    const n = 6;
    for (let k = 0; k <= n; k++) hem.push([x - half + (2 * half * k) / n, tBottom - (k % 2 ? h * 0.07 : 0)]);
    body.push(
      `M${r(x)} ${r(tTop)}Q${r(x - half * 0.3)} ${r(tTop + h * 0.6)} ${r(x - half)} ${r(tBottom)}` +
        hem.slice(1).map(([hx, hy]) => `L${r(hx)} ${r(hy)}`).join("") +
        `Q${r(x + half * 0.3)} ${r(tTop + h * 0.6)} ${r(x)} ${r(tTop)}Z`,
    );
    caps.push(
      `M${r(x - half)} ${r(tBottom)}Q${r(x - half * 0.2)} ${r(tBottom - h * 0.3)} ${r(x + half)} ${r(tBottom)}` +
        `Q${r(x)} ${r(tBottom - h * 0.12)} ${r(x - half)} ${r(tBottom)}Z`,
    );
    if (lit) shine.push(`M${r(x)} ${r(tTop)}L${r(x - half * 0.18)} ${r(tBottom - h * 0.1)}L${r(x)} ${r(tBottom - h * 0.14)}Z`);
  }
  return (
    `<rect x="${r(x - width * 0.035)}" y="${r(base - trunkH - 2)}" width="${r(width * 0.07)}" height="${r(trunkH + 2)}" fill="${trunk}"/>` +
    `<path fill="${fill}" d="${body.join("")}"/>` +
    (lit ? `<path fill="${lit}" d="${shine.join("")}"/>` : "") +
    `<path fill="${snow}" opacity="0.92" d="${caps.join("")}"/>`
  );
}

function starPoints(cx, cy, outer, inner) {
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const a = (-90 + i * 36) * (Math.PI / 180);
    const rad = i % 2 ? inner : outer;
    pts.push(`${r(cx + rad * Math.cos(a))},${r(cy + rad * Math.sin(a))}`);
  }
  return pts.join(" ");
}

// The left stand: a tall fir dressed for Christmas, with a smaller one in
// front of it. Drawn on a 420 by 1000 canvas, bottom-left anchored.
export function firsLeft() {
  const c = NIGHT;
  const big = { x: 175, base: 1000, height: 840, width: 330 };
  const baubleColours = ["#e0313f", "#f2c35b", "#e8eef5", "#e0313f", "#f2c35b"];
  const baubles = [];
  // Hang baubles a little above each tier's hem, inside its outline.
  const top = 1000 - big.height;
  const span = 1000 - big.height * 0.07 - top;
  for (let j = 0; j < 5; j++) {
    const bottom = top + span * ((j + 1) / 5);
    const half = (big.width / 2) * (0.32 + 0.68 * ((j + 1) / 5)) * 0.95;
    const y = bottom - 30;
    const count = 2 + j;
    const reach = half * 0.62;
    for (let k = 0; k < count; k++) {
      const x = big.x - reach + ((2 * reach) / (count - 1)) * k + (j % 2 ? 7 : -5);
      const col = baubleColours[(j + k) % baubleColours.length];
      baubles.push(`<circle cx="${r(x)}" cy="${r(y)}" r="7" fill="${col}"/>`);
      baubles.push(`<circle cx="${r(x - 2.2)}" cy="${r(y - 2.4)}" r="2" fill="#ffffff" opacity="0.55"/>`);
    }
  }
  return svg(420, 1000, [
    `<defs><radialGradient id="g" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#ffd970" stop-opacity="0.55"/><stop offset="1" stop-color="#ffb347" stop-opacity="0"/></radialGradient></defs>`,
    fir({ ...big, fill: c.firs, lit: c.firLit }),
    baubles.join(""),
    `<circle cx="${big.x}" cy="${1000 - big.height + 4}" r="54" fill="url(#g)"/>`,
    `<polygon points="${starPoints(big.x, 1000 - big.height + 4, 24, 10)}" fill="#ffd970"/>`,
    fir({ x: 345, base: 1000, height: 380, width: 150, fill: c.firs }),
  ]);
}

// The right stand: a tall fir and a shorter one, plain and snowy. Drawn on a
// 360 by 1000 canvas, bottom-right anchored.
export function firsRight() {
  const c = NIGHT;
  return svg(360, 1000, [
    fir({ x: 120, base: 1000, height: 560, width: 210, fill: c.firsFar, snow: c.snowShade }),
    fir({ x: 260, base: 1000, height: 760, width: 240, fill: c.firs, lit: c.firLit }),
  ]);
}

// The bottom: two snowy hills, a few small firs on the far one and a cabin
// with a warm lit window. 1600 by 300, bottom anchored.
export function hills() {
  const c = NIGHT;
  const H = 300;
  const smallFirs = [
    [150, 196, 70], [190, 204, 52], [420, 178, 64], [1120, 172, 58], [1160, 182, 74], [1390, 200, 56], [1430, 206, 44],
  ]
    .map(([x, base, h]) => fir({ x, base, height: h, width: h * 0.55, fill: c.firsFar, snow: c.snowShade }))
    .join("");
  const cabinX = 900;
  const cabinBase = 218;
  const cabin = [
    `<ellipse cx="${cabinX + 4}" cy="${cabinBase - 22}" rx="120" ry="60" fill="url(#warm)"/>`,
    `<rect x="${cabinX - 38}" y="${cabinBase - 42}" width="76" height="44" fill="${c.cabin}"/>`,
    `<rect x="${cabinX + 18}" y="${cabinBase - 78}" width="10" height="26" fill="${c.cabin}"/>`,
    `<path d="M${cabinX - 50} ${cabinBase - 40}L${cabinX} ${cabinBase - 76}L${cabinX + 50} ${cabinBase - 40}L${cabinX + 44} ${cabinBase - 34}L${cabinX} ${cabinBase - 64}L${cabinX - 44} ${cabinBase - 34}Z" fill="${c.roof}"/>`,
    `<rect x="${cabinX - 26}" y="${cabinBase - 30}" width="16" height="14" fill="${c.window}"/>`,
    `<rect x="${cabinX + 10}" y="${cabinBase - 30}" width="16" height="14" fill="${c.window}"/>`,
    `<path d="M${cabinX - 18} ${cabinBase - 30}V${cabinBase - 16}M${cabinX - 26} ${cabinBase - 23}H${cabinX - 10}M${cabinX + 18} ${cabinBase - 30}V${cabinBase - 16}M${cabinX + 10} ${cabinBase - 23}H${cabinX + 26}" stroke="${c.cabin}" stroke-width="2"/>`,
  ].join("");
  return svg(1600, H, [
    `<defs>
<linearGradient id="near" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c.snow}"/><stop offset="1" stop-color="${c.snowShade}"/></linearGradient>
<radialGradient id="warm" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="${c.glow}" stop-opacity="0.45"/><stop offset="1" stop-color="${c.glow}" stop-opacity="0"/></radialGradient>
</defs>`,
    `<path fill="${c.hillFar}" d="M0 200Q260 150 520 180Q800 210 1080 160Q1360 120 1600 190L1600 ${H}L0 ${H}Z"/>`,
    `<path fill="#9fb6c9" opacity="0.55" d="M0 206Q260 160 520 188Q800 216 1080 168Q1360 130 1600 196L1600 ${H}L0 ${H}Z"/>`,
    smallFirs,
    cabin,
    `<path fill="url(#near)" d="M0 236Q300 196 640 222Q900 242 1180 214Q1420 192 1600 226L1600 ${H}L0 ${H}Z"/>`,
    `<path fill="${c.snowShade}" opacity="0.45" d="M0 262Q380 238 760 258Q1120 276 1600 250L1600 ${H}L0 ${H}Z"/>`,
  ]);
}

// Snow hanging in the air, as a tile that repeats across and down the sky.
// A steady scatter of three sizes, none moving.
export function snowfall() {
  let seed = 7;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  const dots = [];
  for (let i = 0; i < 46; i++) {
    const x = r(rand() * 480);
    const y = r(rand() * 480);
    const big = rand();
    const s = big > 0.9 ? 2.4 : big > 0.6 ? 1.6 : 1;
    const o = big > 0.9 ? 0.85 : big > 0.6 ? 0.6 : 0.45;
    dots.push(`<circle cx="${x}" cy="${y}" r="${s}" opacity="${o}"/>`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 480" width="480" height="480"><g fill="${NIGHT.snow}">${dots.join("")}</g></svg>`;
}

// A light dusting for the bars: a few tiny flakes in a short tile.
export function dusting() {
  const pts = [[14, 9, 0.9], [61, 31, 0.7], [97, 14, 1.1], [143, 40, 0.8], [182, 6, 0.7], [211, 27, 1]];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 230 48" width="230" height="48"><g fill="#ffffff">${pts
    .map(([x, y, s]) => `<circle cx="${x}" cy="${y}" r="${s}" opacity="0.32"/>`)
    .join("")}</g></svg>`;
}

function svg(w, h, parts) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" preserveAspectRatio="xMidYMax meet">${parts.join("")}</svg>`;
}

export function toUrl(svgText) {
  const encoded = svgText.replace(/\n/g, "").replace(/[#%<>"{}|\\^`]/g, (ch) => encodeURIComponent(ch));
  return `url("data:image/svg+xml,${encoded}")`;
}
