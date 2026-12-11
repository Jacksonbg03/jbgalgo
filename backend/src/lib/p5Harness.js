// Runs p5.js sketches without a screen, for grading "p5 sketch" problems.
//
// runSketch() gives a sketch a stand-in for the p5 global API that records what is drawn every frame
// (shapes, colours, text) while simulated key and mouse events are fed in. The same function is used
// - inside the code runner (Piston/Wandbox), to run the student's and the reference sketch and evaluate the checks, and
// - locally when seeding, to record the reference sketch as the "target" animation shown to students.
// It must stay self-contained (no outside references): its source is copied into the runner harness.
import vm from "vm";

export const RESULTS_MARKER = "__JBG_P5__";

/**
 * @param {string} code sketch source (global-mode p5: setup(), draw(), keyPressed(), ...)
 * @param {{frames?: number, seed?: number, events?: Array<object>}} scenario
 *   events: { frame, keyDown: keyCode, key? } | { frame, keyUp: keyCode } | { frame, mouse: [x, y], pressed?: boolean }
 * @param vmApi Node's vm module (passed in so the function stays self-contained)
 * @returns {{ width: number, height: number, trace: Array<{bg: any, shapes: Array<object>}>, error: string|null }}
 */
export function runSketch(code, scenario, vmApi) {
  const frames = scenario.frames || 180;
  const round = (n) => (typeof n === "number" ? Math.round(n * 10) / 10 : n);

  // colours become [r, g, b, a]; a colour name or hex string is kept as text
  const toColor = (args) => {
    if (args.length === 1 && Array.isArray(args[0])) return args[0];
    if (args.length === 1 && typeof args[0] === "string") return args[0];
    const [a, b, c, d] = args.map(Number);
    if (args.length === 1) return [a, a, a, 255];
    if (args.length === 2) return [a, a, a, b];
    if (args.length === 3) return [a, b, c, 255];
    return [a, b, c, d];
  };

  // seeded random, so a run is repeatable
  let seed = (scenario.seed || 1) >>> 0;
  const rand = () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const style = { fill: [255, 255, 255, 255], stroke: [0, 0, 0, 255], noFill: false, noStroke: false, textSize: 12, rectMode: "corner", ellipseMode: "center" };
  const keysDown = new Set();
  let frame = { bg: null, shapes: [] };
  let stopped = false;

  const add = (type, props) => {
    const shape = { type, fill: style.noFill ? null : style.fill, stroke: style.noStroke ? null : style.stroke };
    for (const [k, v] of Object.entries(props)) shape[k] = round(v);
    frame.shapes.push(shape);
  };
  // shapes are stored with x, y = top-left corner for rect/square and the centre for circle/ellipse,
  // whatever rectMode/ellipseMode the sketch uses, so sketches can be compared
  const addRect = (type, x, y, w, h) => {
    if (style.rectMode === "center") [x, y] = [x - w / 2, y - h / 2];
    else if (style.rectMode === "radius") [x, y, w, h] = [x - w, y - h, w * 2, h * 2];
    else if (style.rectMode === "corners") [w, h] = [w - x, h - y];
    add(type, { x, y, w, h });
  };
  const addEllipse = (type, x, y, w, h) => {
    if (style.ellipseMode === "corner") [x, y] = [x + w / 2, y + h / 2];
    else if (style.ellipseMode === "radius") [w, h] = [w * 2, h * 2];
    else if (style.ellipseMode === "corners") [x, y, w, h] = [(x + w) / 2, (y + h) / 2, w - x, h - y];
    add(type, { x, y, w, h, d: w });
  };

  const g = {
    width: 100,
    height: 100,
    frameCount: 0,
    mouseX: 0,
    mouseY: 0,
    pmouseX: 0,
    pmouseY: 0,
    mouseIsPressed: false,
    key: "",
    keyCode: 0,
    keyIsPressed: false,
    LEFT_ARROW: 37,
    UP_ARROW: 38,
    RIGHT_ARROW: 39,
    DOWN_ARROW: 40,
    ENTER: 13,
    RETURN: 13,
    ESCAPE: 27,
    BACKSPACE: 8,
    SHIFT: 16,
    CENTER: "center",
    LEFT: "left",
    RIGHT: "right",
    TOP: "top",
    BOTTOM: "bottom",
    BASELINE: "alphabetic",
    CORNER: "corner",
    CORNERS: "corners",
    RADIUS: "radius",
    BOLD: "bold",
    NORMAL: "normal",
    PI: Math.PI,
    TWO_PI: Math.PI * 2,
    HALF_PI: Math.PI / 2,
    QUARTER_PI: Math.PI / 4,
    // the sketch's console output is ignored: it would only flood the runner's output
    console: { log() {}, info() {}, warn() {}, error() {}, debug() {}, table() {} },
    Math,
    JSON,
    Number,
    String,
    Array,
    Object,
    Boolean,
    parseInt,
    parseFloat,
    isNaN,
    createCanvas(w, h) {
      g.width = w;
      g.height = h;
    },
    resizeCanvas(w, h) {
      g.width = w;
      g.height = h;
    },
    frameRate() {},
    noLoop() {
      stopped = true;
    },
    loop() {
      stopped = false;
    },
    redraw() {},
    background(...a) {
      // clearing the canvas: everything drawn earlier in this frame is gone
      frame.bg = toColor(a);
      frame.shapes = [];
    },
    clear() {
      frame.bg = [0, 0, 0, 0];
      frame.shapes = [];
    },
    fill(...a) {
      style.fill = toColor(a);
      style.noFill = false;
    },
    noFill() {
      style.noFill = true;
    },
    stroke(...a) {
      style.stroke = toColor(a);
      style.noStroke = false;
    },
    noStroke() {
      style.noStroke = true;
    },
    strokeWeight() {},
    color: (...a) => toColor(a),
    rectMode(m) {
      style.rectMode = m;
    },
    ellipseMode(m) {
      style.ellipseMode = m;
    },
    circle: (x, y, d) => addEllipse("circle", x, y, d, d),
    ellipse: (x, y, w, h = w) => addEllipse("ellipse", x, y, w, h),
    rect: (x, y, w, h = w) => addRect("rect", x, y, w, h),
    square: (x, y, s) => addRect("square", x, y, s, s),
    line: (x1, y1, x2, y2) => add("line", { x: x1, y: y1, x2, y2 }),
    point: (x, y) => add("point", { x, y }),
    triangle: (x1, y1, x2, y2, x3, y3) => add("triangle", { x: x1, y: y1, x2, y2, x3, y3 }),
    arc: (x, y, w, h) => add("arc", { x, y, w, h }),
    text: (s, x, y) => add("text", { text: String(s), x, y, size: style.textSize }),
    textSize(s) {
      style.textSize = s;
    },
    textAlign() {},
    textFont() {},
    textStyle() {},
    push() {},
    pop() {},
    translate() {},
    rotate() {},
    scale() {},
    angleMode() {},
    image() {},
    loadImage: () => ({}),
    random(a, b) {
      if (a === undefined) return rand();
      if (Array.isArray(a)) return a[Math.floor(rand() * a.length)];
      if (b === undefined) return rand() * a;
      return a + rand() * (b - a);
    },
    randomSeed(s) {
      seed = s >>> 0;
    },
    floor: Math.floor,
    ceil: Math.ceil,
    round: (n, d = 0) => Math.round(n * 10 ** d) / 10 ** d,
    abs: Math.abs,
    sqrt: Math.sqrt,
    sq: (n) => n * n,
    pow: Math.pow,
    min: (...a) => Math.min(...(Array.isArray(a[0]) ? a[0] : a)),
    max: (...a) => Math.max(...(Array.isArray(a[0]) ? a[0] : a)),
    sin: Math.sin,
    cos: Math.cos,
    tan: Math.tan,
    atan2: Math.atan2,
    radians: (d) => (d * Math.PI) / 180,
    degrees: (r) => (r * 180) / Math.PI,
    dist: (x1, y1, x2, y2) => Math.hypot(x2 - x1, y2 - y1),
    map: (v, a, b, c, d) => c + ((v - a) * (d - c)) / (b - a),
    constrain: (v, lo, hi) => Math.min(Math.max(v, lo), hi),
    lerp: (a, b, t) => a + (b - a) * t,
    int: (v) => parseInt(v, 10),
    float: (v) => parseFloat(v),
    str: (v) => String(v),
    millis: () => Math.round((g.frameCount * 1000) / 60),
    second: () => Math.floor(g.frameCount / 60) % 60,
    keyIsDown: (code) => keysDown.has(code),
  };

  const context = vmApi.createContext(g);
  const run = (src, timeout = 1000) => vmApi.runInContext(src, context, { filename: "sketch.js", timeout });
  // the student's line number, without the runner's own frames
  const describe = (e) => {
    const where = String(e && e.stack ? e.stack : "").match(/sketch\.js:(\d+)/);
    const msg = e && e.message ? `${e.name || "Error"}: ${e.message}` : String(e);
    return where ? `${msg} (line ${where[1]})` : msg;
  };

  const trace = [];
  let error = null;
  try {
    run(code, 2000);
    if (typeof g.setup === "function") run("setup()", 2000);
    trace.push(frame); // what setup() drew is frame 0
    const events = (scenario.events || []).slice().sort((a, b) => a.frame - b.frame);
    let next = 0;
    for (let f = 1; f <= frames && !stopped; f++) {
      g.frameCount = f;
      frame = { bg: null, shapes: [] };
      while (next < events.length && events[next].frame <= f) {
        const ev = events[next++];
        if (ev.keyDown !== undefined) {
          keysDown.add(ev.keyDown);
          g.keyCode = ev.keyDown;
          g.key = ev.key !== undefined ? ev.key : ev.keyDown === 32 ? " " : String.fromCharCode(ev.keyDown).toLowerCase();
          g.keyIsPressed = true;
          if (typeof g.keyPressed === "function") run("keyPressed()");
        } else if (ev.keyUp !== undefined) {
          keysDown.delete(ev.keyUp);
          g.keyIsPressed = keysDown.size > 0;
          if (typeof g.keyReleased === "function") run("keyReleased()");
        } else if (ev.mouse) {
          [g.pmouseX, g.pmouseY] = [g.mouseX, g.mouseY];
          [g.mouseX, g.mouseY] = ev.mouse;
          if (ev.pressed === true) {
            g.mouseIsPressed = true;
            if (typeof g.mousePressed === "function") run("mousePressed()");
          } else if (ev.pressed === false) {
            g.mouseIsPressed = false;
            if (typeof g.mouseReleased === "function") run("mouseReleased()");
          }
        }
      }
      if (typeof g.draw === "function") run("draw()");
      trace.push(frame);
    }
  } catch (e) {
    error = /Script execution timed out/.test(String(e && e.message))
      ? "Your sketch took too long in one frame (an endless loop?)."
      : describe(e);
  }
  return { width: g.width, height: g.height, trace, error };
}

// Helpers the checks get as their third argument. Also self-contained: copied into the harness.
export function checkHelpers() {
  const OF = (frame, type) => (frame ? frame.shapes.filter((s) => !type || s.type === type || (type === "round" && (s.type === "circle" || s.type === "ellipse")) || (type === "box" && (s.type === "rect" || s.type === "square"))) : []);
  return {
    // shapes of a type in a frame ("round" = circle or ellipse, "box" = rect or square)
    shapes: (run, f, type) => OF(run.trace[f], type),
    first: (run, f, type) => OF(run.trace[f], type)[0] || null,
    // a property of the index-th shape of a type in every frame (null where missing)
    series: (run, type, prop, index = 0) => run.trace.map((fr) => (OF(fr, type)[index] || {})[prop] ?? null),
    texts: (run, f) => OF(run.trace[f], "text").map((t) => t.text).join(" "),
    near: (a, b, tol = 2) => typeof a === "number" && typeof b === "number" && Math.abs(a - b) <= tol,
    frames: (run) => run.trace.length - 1,
  };
}

/** Runner source: runs the student's and the reference sketch per scenario, then the checks; prints one JSON line. */
export function buildHarness({ studentCode, referenceCode, scenarios, checks }) {
  return `const vm = require("vm");
const runSketch = ${runSketch.toString()};
const checkHelpers = ${checkHelpers.toString()};
const STUDENT = ${JSON.stringify(studentCode)};
const REFERENCE = ${JSON.stringify(referenceCode)};
const SCENARIOS = ${JSON.stringify(scenarios)};
const CHECKS = ${JSON.stringify(checks)};
const h = checkHelpers();
const runs = {};
const get = (who, name) => {
  const key = who + ":" + name;
  if (!runs[key]) runs[key] = runSketch(who === "student" ? STUDENT : REFERENCE, SCENARIOS[name] || {}, vm);
  return runs[key];
};
const results = [];
let error = null;
for (const c of CHECKS) {
  const scenario = c.scenario || "default";
  const student = get("student", scenario);
  if (student.error) { error = student.error; results.push({ name: c.name, passed: false, message: "Your sketch stopped with an error." }); continue; }
  let passed = false, message = "";
  try {
    const out = (0, eval)("(" + c.fn + ")")(student, get("reference", scenario), h);
    passed = out === true;
    message = typeof out === "string" ? out : "";
  } catch (e) {
    message = "Could not check this: " + (e && e.message ? e.message : e);
  }
  results.push({ name: c.name, passed, message });
}
process.stdout.write("\\n${RESULTS_MARKER}" + JSON.stringify({ error, checks: results }) + "\\n");
`;
}

/** Records the reference sketch for the target animation students see (compact: what to draw per frame). */
export function recordDemo(referenceCode, scenario) {
  const run = runSketch(referenceCode, scenario, vm);
  if (run.error) throw new Error(`reference sketch failed: ${run.error}`);
  return { width: run.width, height: run.height, fps: 60, frames: run.trace };
}
