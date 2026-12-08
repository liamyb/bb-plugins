// The little scene at the foot of the rail: a snowy fir on a drift, with a
// gold star on top, a few baubles and a scatter of snow in the air, all drawn
// here as SVG so the theme needs no image files. scene(false) is still;
// scene(true) is the same picture with the star twinkling and the baubles
// blinking in turn, which the skin shows only while agents are working. The
// blinking is in discrete steps, so it repaints a few times a second at most.
//
// The picture is 44 by 96 units and is drawn at that size in pixels.

const PINE = "#0c2f20";
const PINE_LIT = "#14462f";
const SNOW = "#f4f8fb";
const SNOW_SHADE = "#c9d8e4";

const r = (n) => Math.round(n * 100) / 100;

// One tier of a fir: a point at the top, the sides bowing out a little and a
// scalloped hem, with a cap of snow along the hem.
function tier(cx, top, bottom, half) {
  const h = bottom - top;
  const hem = [];
  const n = 4;
  for (let i = 0; i <= n; i++) {
    const x = cx - half + (2 * half * i) / n;
    hem.push([x, bottom - (i % 2 ? h * 0.08 : 0)]);
  }
  const body =
    `M${r(cx)} ${r(top)}` +
    `Q${r(cx - half * 0.35)} ${r(top + h * 0.55)} ${r(cx - half)} ${r(bottom)}` +
    hem.slice(1).map(([x, y]) => `L${r(x)} ${r(y)}`).join("") +
    `Q${r(cx + half * 0.35)} ${r(top + h * 0.55)} ${r(cx)} ${r(top)}Z`;
  const snow =
    `M${r(cx - half)} ${r(bottom)}` +
    `Q${r(cx)} ${r(bottom - h * 0.32)} ${r(cx + half)} ${r(bottom)}` +
    `Q${r(cx)} ${r(bottom - h * 0.16)} ${r(cx - half)} ${r(bottom)}Z`;
  return { body, snow };
}

export function scene(live) {
  const step = (values, dur, begin) =>
    live ? `<animate attributeName="opacity" values="${values}" dur="${dur}s" begin="${begin}s" calcMode="discrete" repeatCount="indefinite"/>` : "";

  const cx = 22;
  const tiers = [
    tier(cx, 30, 48, 8),
    tier(cx, 40, 60, 11.5),
    tier(cx, 51, 73, 15),
  ];
  const bodies = tiers.map((t) => t.body).join("");
  const caps = tiers.map((t) => t.snow).join("");

  // Baubles: red, gold and a frosty white, hung along each tier.
  const baubles = [
    [19, 45, "#e0313f", "0s"],
    [25.5, 44, "#f2c35b", "0.4s"],
    [15.5, 57, "#f2c35b", "0.8s"],
    [22.5, 55, "#e0313f", "1.2s"],
    [28.5, 58, "#eaf4ff", "0.2s"],
    [13, 70, "#e0313f", "0.6s"],
    [19.5, 68, "#eaf4ff", "1s"],
    [26, 69.5, "#f2c35b", "1.4s"],
    [31.5, 70, "#e0313f", "0.3s"],
  ]
    .map(
      ([x, y, c, b]) =>
        `<circle cx="${x}" cy="${y}" r="1.25" fill="${c}">${step("1;1;0.35;1", "1.6", b)}</circle>`,
    )
    .join("");

  // Snow in the air: still dots of a few sizes.
  const flakes = [
    [5, 8, 0.9], [14, 18, 0.6], [35, 6, 0.8], [40, 22, 0.6], [8, 30, 0.7], [37, 36, 0.9],
    [3, 48, 0.6], [41, 52, 0.7], [6, 64, 0.8], [39, 66, 0.6], [29, 14, 0.5], [18, 4, 0.5],
  ]
    .map(([x, y, s]) => `<circle cx="${x}" cy="${y}" r="${s}"/>`)
    .join("");

  // The star: five points, with a soft glow behind it.
  const star = (() => {
    const pts = [];
    for (let i = 0; i < 10; i++) {
      const a = (-90 + i * 36) * (Math.PI / 180);
      const rad = i % 2 ? 1.6 : 4;
      pts.push(`${r(cx + rad * Math.cos(a))},${r(27.5 + rad * Math.sin(a))}`);
    }
    return `<polygon points="${pts.join(" ")}" fill="#ffd970"/>`;
  })();

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 44 96" width="44" height="96">
<defs>
<radialGradient id="glow" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#ffd970" stop-opacity="0.6"/><stop offset="1" stop-color="#ffb347" stop-opacity="0"/></radialGradient>
<linearGradient id="drift" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${SNOW}"/><stop offset="1" stop-color="${SNOW_SHADE}"/></linearGradient>
</defs>
<g fill="#ffffff" opacity="0.75">${flakes}</g>
<circle cx="${cx}" cy="27.5" r="9" fill="url(#glow)">${step("1;0.55;1;1", "1.4", "0")}</circle>
<rect x="${cx - 1.6}" y="72" width="3.2" height="8" fill="#4a2e1c"/>
<path fill="${PINE}" d="${bodies}"/>
<path fill="${PINE_LIT}" opacity="0.6" d="${tiers.map((t, i) => `M${cx} ${[30, 40, 51][i]}L${cx - 2} ${[47, 59, 72][i]}L${cx} ${[46, 58, 71][i]}Z`).join("")}"/>
<path fill="${SNOW}" d="${caps}"/>
${baubles}
${star}
<path fill="url(#drift)" d="M0 82Q11 74 22 79Q33 84 44 77L44 96L0 96Z"/>
<path fill="${SNOW_SHADE}" opacity="0.5" d="M0 88Q14 84 26 88Q36 91 44 87L44 96L0 96Z"/>
</svg>`;
}

// For CSS: the SVG as a url() with only the characters that need it escaped.
export function sceneUrl(live) {
  const svg = scene(live).replace(/\n/g, "");
  const encoded = svg.replace(/[#%<>"{}|\\^`]/g, (c) => encodeURIComponent(c));
  return `url("data:image/svg+xml,${encoded}")`;
}
