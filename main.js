/* Runtime for the wodniack-style starter.
   Mechanisms and the numbers behind them: ../animations.md */
gsap.registerPlugin(ScrollTrigger, SplitText, DrawSVGPlugin);

const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const bus = {
  e: {},
  on(name, fn) {
    (this.e[name] ??= new Set()).add(fn);
  },
  off(name, fn) {
    this.e[name]?.delete(fn);
  },
  emit(name, ...args) {
    this.e[name]?.forEach((fn) => fn(...args));
  },
};

const lenis = new Lenis({ autoRaf: false });
lenis.on("scroll", ScrollTrigger.update);
gsap.ticker.add((time) => {
  lenis.raf(time * 1000);
  bus.emit("tick", time * 1000);
});
gsap.ticker.lagSmoothing(0);

function watch(el, fn) {
  let on = false;
  const set = (next) => {
    if (next === on) return;
    on = next;
    next ? bus.on("tick", fn) : bus.off("tick", fn);
  };
  el.addEventListener("intersect", (event) => set(event.detail.isIntersecting));
  return set;
}

/* ---------- noise (hero lines) ---------- */
function mulberry32(seed) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
class ValueNoise {
  constructor(seed) {
    const rand = mulberry32(seed);
    const perm = new Uint8Array(256);
    for (let i = 0; i < 256; i++) perm[i] = i;
    for (let i = 255; i > 0; i--) {
      const j = (rand() * (i + 1)) | 0;
      [perm[i], perm[j]] = [perm[j], perm[i]];
    }
    this.p = new Uint8Array(512);
    for (let i = 0; i < 512; i++) this.p[i] = perm[i & 255];
  }
  grad(h, x, y) {
    const s = h & 3;
    const u = s < 2 ? x : y;
    const v = s < 2 ? y : x;
    return (h & 1 ? -u : u) + (h & 2 ? -v : v);
  }
  noise(x, y) {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
    const u = fade(xf);
    const v = fade(yf);
    const p = this.p;
    const aa = p[p[xi & 255] + (yi & 255)];
    const ba = p[p[(xi + 1) & 255] + (yi & 255)];
    const ab = p[p[xi & 255] + ((yi + 1) & 255)];
    const bb = p[p[(xi + 1) & 255] + ((yi + 1) & 255)];
    const lerp = (a, b, t) => a + (b - a) * t;
    return lerp(
      lerp(this.grad(aa, xf, yf), this.grad(ba, xf - 1, yf), u),
      lerp(this.grad(ab, xf, yf - 1), this.grad(bb, xf - 1, yf - 1), u),
      v,
    );
  }
}

/* ---------- <a-separator> ---------- */
class Separator extends HTMLElement {
  connectedCallback() {
    if (this.dataset.built) return;
    this.dataset.built = "1";
    const groups = ["10000001 11101111", "11011111 01010001", "11110100 11010001", "01001000 11110001"];
    const binaries = document.createElement("span");
    binaries.className = "a__binaries";
    groups.forEach((bits, index) => {
      const code = document.createElement("span");
      code.className = "a__code";
      for (const bit of bits) {
        const char = document.createElement("span");
        const blank = bit === " ";
        char.className = "a__char" + (blank ? " a__char--blank" : bit === "1" ? " a__char--1" : " a__char--0");
        char.textContent = blank ? "\u00a0" : bit;
        code.appendChild(char);
      }
      binaries.append(code);
      if (index < groups.length - 1) {
        const stripes = document.createElement("span");
        stripes.className = "a__stripes";
        binaries.append(stripes);
      }
    });
    const triangle = () => Object.assign(document.createElement("span"), { className: "a__triangle" });
    this.append(triangle(), binaries, triangle());
    this.chars = [...this.querySelectorAll(".a__char:not(.a__char--blank)")];
    watch(this, this.tick);
  }
  tick = () => {
    for (const char of this.chars) {
      if (Math.random() > 0.08) continue;
      const one = Math.random() > 0.5;
      char.classList.toggle("a__char--1", one);
      char.classList.toggle("a__char--0", !one);
    }
  };
}
customElements.define("a-separator", Separator);

/* ---------- <a-waves> ---------- */
class Waves extends HTMLElement {
  connectedCallback() {
    this.svg = this.querySelector(".js-svg");
    this.noise = new ValueNoise((Math.random() * 1e6) | 0);
    this.mouse = { x: -400, y: 0, sx: 0, sy: 0, lx: 0, ly: 0, vs: 0, a: 0, ready: false };
    this.lines = [];
    this.paths = [];
    this.interactive = false;
    this.setLines();
    bus.on("resize", () => this.setLines());
    bus.on("mousemove", (x, y) => this.track(x, y));
    this.addEventListener("introend", () => {
      this.interactive = true;
    });
    watch(this, this.tick);
  }
  setLines() {
    const w = this.clientWidth;
    const h = this.clientHeight;
    if (!w || !h) return;
    this.paths.forEach((path) => path.remove());
    this.paths = [];
    this.lines = [];
    const stepX = 10;
    const stepY = 32;
    const cols = Math.ceil((w + 160) / stepX);
    const rows = Math.ceil((h + 20) / stepY);
    const ox = (w - stepX * cols) / 2;
    const oy = (h - stepY * rows) / 2;
    const ns = "http://www.w3.org/2000/svg";
    for (let c = 0; c <= cols; c++) {
      const points = [];
      for (let r = 0; r <= rows; r++) {
        points.push({ x: ox + stepX * c, y: oy + stepY * r, cx: 0, cy: 0, vx: 0, vy: 0 });
      }
      const path = document.createElementNS(ns, "path");
      path.setAttribute("class", "a__line js-line");
      this.svg.appendChild(path);
      this.paths.push(path);
      this.lines.push(points);
    }
  }
  track(x, y) {
    const box = this.getBoundingClientRect();
    const mouse = this.mouse;
    mouse.x = x - box.left;
    mouse.y = y - box.top;
    if (!mouse.ready) {
      mouse.sx = mouse.x;
      mouse.sy = mouse.y;
      mouse.lx = mouse.x;
      mouse.ly = mouse.y;
      mouse.ready = true;
    }
  }
  tick = (t) => {
    const mouse = this.mouse;
    mouse.sx += (mouse.x - mouse.sx) * 0.1;
    mouse.sy += (mouse.y - mouse.sy) * 0.1;
    const dx = mouse.x - mouse.lx;
    const dy = mouse.y - mouse.ly;
    const speed = Math.hypot(dx, dy);
    mouse.vs += (speed - mouse.vs) * 0.1;
    mouse.vs = Math.min(100, mouse.vs);
    mouse.a = Math.atan2(dy, dx);
    mouse.lx = mouse.x;
    mouse.ly = mouse.y;
    this.style.setProperty("--x", mouse.sx + "px");
    this.style.setProperty("--y", mouse.sy + "px");
    const radius = Math.max(175, mouse.vs);
    this.lines.forEach((points, index) => {
      let d = "";
      points.forEach((point, row) => {
        const n = this.noise.noise((point.x + t * 0.0125) * 0.002, (point.y + t * 0.005) * 0.0015) * 12;
        let x = point.x + Math.cos(n) * 32;
        let y = point.y + Math.sin(n) * 16;
        if (this.interactive) {
          const px = point.x - mouse.sx;
          const py = point.y - mouse.sy;
          const dist = Math.hypot(px, py);
          if (dist < radius) {
            const falloff = (1 - dist / radius) * Math.cos(dist * 0.001);
            const push = falloff * radius * mouse.vs * 0.00065;
            point.vx += Math.cos(mouse.a) * push;
            point.vy += Math.sin(mouse.a) * push;
          }
          point.vx += -point.cx * 0.005;
          point.vy += -point.cy * 0.005;
          point.vx *= 0.925;
          point.vy *= 0.925;
          point.cx = Math.max(-100, Math.min(100, point.cx + point.vx * 2));
          point.cy = Math.max(-100, Math.min(100, point.cy + point.vy * 2));
          if (row !== points.length - 1) {
            x += point.cx;
            y += point.cy;
          }
        }
        d += (row ? "L" : "M") + x.toFixed(1) + " " + y.toFixed(1) + " ";
      });
      this.paths[index].setAttribute("d", d);
    });
  };
}
customElements.define("a-waves", Waves);

/* ---------- intro ---------- */
function playIntro() {
  const wrapper = document.querySelector(".js-site-wrapper");
  const intro = document.querySelector(".js-intro");
  const reveal = () => {
    document.dispatchEvent(new CustomEvent("intro"));
    document.documentElement.classList.remove("is-scroll-blocked");
    intro.remove();
    ScrollTrigger.refresh();
  };
  if (reduce) {
    gsap.set(wrapper, { opacity: 1 });
    reveal();
    return;
  }
  const barsV = intro.querySelectorAll(".js-logo-line-v");
  const barsH = intro.querySelectorAll(".js-logo-line-h");
  const mark = intro.querySelector(".js-logo-mark");
  const tl = gsap.timeline();
  tl.set(wrapper, { opacity: 1 })
    .set(intro, { background: "transparent" })
    .fromTo(barsV, { scaleY: 0 }, { scaleY: 1, duration: 1, ease: "power4.inOut", stagger: 0.15 }, 0)
    .fromTo(barsH, { scaleX: 0 }, { scaleX: 1, duration: 0.4, ease: "power4.inOut" }, 1)
    .set(barsV, { transformOrigin: "50% 0" })
    .to(barsV, { scaleY: 0, duration: 1, ease: "power4.in", stagger: 0.1 }, 2)
    .to(barsH, { scaleY: 0, duration: 0.5, ease: "power4.in", stagger: 0.1 }, 2.1);
  if (mark) {
    tl.fromTo(mark, { scaleY: 0 }, { scaleY: 1, duration: 1, ease: "power4.inOut", transformOrigin: "50% 100%", transformBox: "fill-box" }, 0)
      .set(mark, { transformOrigin: "50% 0" }, 2)
      .to(mark, { scaleY: 0, duration: 1, ease: "power4.in" }, 2);
  }
  tl.from(".js-border-top", { scaleY: 0, duration: 3, ease: "power3.inOut" }, 1)
    .from([".js-border-left", ".js-border-right"], { scaleX: 0, duration: 3, ease: "power3.inOut" }, 1)
    .to(".js-border-top", { scaleY: 0, duration: 1, ease: "power3.inOut" }, 4)
    .to([".js-border-left", ".js-border-right"], { scaleX: 0, duration: 1, ease: "power3.inOut" }, 4)
    .call(() => document.dispatchEvent(new CustomEvent("intro")), null, 2.15)
    .call(() => {
      document.documentElement.classList.remove("is-scroll-blocked");
      intro.remove();
      ScrollTrigger.refresh();
    }, null, 5);
}

/* ---------- header ---------- */
function initHeader() {
  const head = document.querySelector(".site-head");
  const consoleEl = head.querySelector(".js-console");
  const messages = [
    "Compiling a useful tool… still compiling",
    "Reading the chain so the spreadsheet does not have to",
    "An agent drafted this. I edited the agent",
    "Pixels, pipelines, one more experiment",
    "On-chain in the morning, posters by accident",
    "Progress bar full of honest delays",
    "Available. Bring a strange problem",
    "Aligning type, then the database",
    "Generative, then I look at it again",
    "Everything is under control. Mostly",
  ];
  let message = "";
  let last = "";
  let wait = 0;
  let lastTime = 0;
  const type = (time) => {
    if (time - lastTime < wait) return;
    if (!message) {
      let next = messages[(Math.random() * messages.length) | 0];
      if (next === last) next = messages[(messages.indexOf(next) + 1) % messages.length];
      message = next;
      last = next;
      wait = 1600;
    } else {
      const ch = message[0];
      message = message.slice(1);
      consoleEl.textContent = (consoleEl.textContent + ch).split("\n").slice(-4).join("\n");
      wait = ch === "." || ch === "…" ? 280 : ch === " " || ch === "," ? 70 : 18;
      if (!message) consoleEl.textContent += "\n";
    }
    lastTime = time;
  };
  watch(head, type);

  document.addEventListener(
    "intro",
    () => {
      const tl = gsap.timeline();
      tl.set(head, { opacity: 1 }).from(head, { y: "-100%", duration: 1.5, ease: "expo.inOut" }, 0.15);
      tl.from(head.querySelectorAll(".js-logo, .js-menu-item"), {
        y: "-100%",
        duration: 1.4,
        ease: "expo.out",
        stagger: 0.08,
      }, 0.55);
    },
    { once: true },
  );

  head.querySelector(".js-contrast").addEventListener("click", () => {
    const root = document.documentElement;
    const on = root.classList.contains("theme-contrasted");
    const mask = document.querySelector(".js-contrast-mask");
    if (!on) root.classList.add("theme-contrasted");
    gsap.fromTo(mask, { x: on ? "-100%" : "0%" }, {
      x: on ? "0%" : "-100%",
      duration: 1,
      ease: "expo.inOut",
      onComplete: () => {
        gsap.set(mask, { clearProps: "transform" });
        root.classList.toggle("theme-contrasted", !on);
      },
    });
  });

  head.querySelectorAll(".js-menu-link").forEach((link) => {
    link.addEventListener("click", (event) => {
      const hash = link.getAttribute("href");
      if (!hash?.startsWith("#")) return;
      event.preventDefault();
      lenis.scrollTo(hash, {
        duration: 1.5,
        easing: (t) => (t < 0.5 ? 16 * t ** 5 : 1 - (-2 * t + 2) ** 5 / 2),
      });
    });
  });
}

/* ---------- hero ---------- */
function initHero() {
  const el = document.querySelector(".s-hero");
  const split = new SplitText(el.querySelectorAll(".js-word"), { type: "chars", charsClass: "char" });
  split.chars.forEach((char) => {
    const letter = (char.textContent || "").toUpperCase();
    char.textContent = "";
    const reel = document.createElement("span");
    reel.className = "reel";
    for (let i = 0; i < 3; i++) {
      const line = document.createElement("span");
      line.textContent = letter;
      reel.append(line);
    }
    char.append(reel);
  });

  document.addEventListener(
    "intro",
    () => {
      const content = el.querySelector(".js-content");
      const reels = el.querySelectorAll(".reel");
      const lines = el.querySelectorAll("a-waves .js-line");
      const waves = el.querySelector("a-waves");
      if (reduce) {
        gsap.set(el, { opacity: 1 });
        gsap.set(reels, { y: "-1em" });
        waves.dispatchEvent(new CustomEvent("introend"));
        return;
      }
      const tl = gsap.timeline();
      tl.set(el, { opacity: 1 }, 0)
        .from(waves, { y: "100%", duration: 1.35, ease: "expo.out" }, 0)
        .fromTo(lines, { drawSVG: "100% 100%" }, {
          drawSVG: "0% 100%",
          duration: 3,
          ease: "expo.out",
          stagger: { amount: 0.5, from: "edges" },
        }, 0.35)
        .fromTo(content, { clipPath: "inset(0 0 100% 0)" }, { clipPath: "inset(0 0 0% 0)", duration: 1, ease: "expo.inOut" }, 0.9)
        .fromTo(reels, { y: "-2em" }, { y: "-1em", duration: 2, ease: "expo.inOut", stagger: 0.02 }, 0.4)
        .from(el.querySelectorAll(".js-separator"), {
          y: (index) => (index % 2 ? "100%" : "-100%"),
          duration: 1.5,
          ease: "expo.inOut",
        }, 0.7)
        .from(el.querySelector(".js-star"), { rotate: 90, duration: 2, ease: "expo.out" }, 1.3)
        .call(() => waves.dispatchEvent(new CustomEvent("introend")), null, "-=1");
    },
    { once: true },
  );

  const chars = [...el.querySelectorAll(".char")];
  const roll = () => {
    if (Math.random() > 0.025) return;
    const char = chars[(Math.random() * chars.length) | 0];
    if (!char || char.dataset.busy) return;
    char.dataset.busy = "1";
    const dir = Math.random() > 0.5 ? "top" : "bottom";
    char.classList.add("to-" + dir);
    setTimeout(() => {
      char.classList.remove("to-" + dir);
      delete char.dataset.busy;
    }, 1100);
  };
  watch(el, roll);
}

/* ---------- about ---------- */
function initAbout() {
  const el = document.querySelector(".s-about");
  const inner = el.querySelector(".js-inner");
  const path = el.querySelector(".js-grid-path");
  const canvas = el.querySelector(".js-canvas");
  const ctx = canvas.getContext("2d");
  const particles = [];

  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add("is-revealed");
        io.unobserve(entry.target);
      });
    },
    { threshold: 0.45 },
  );
  el.querySelectorAll(".js-award").forEach((award) => {
    io.observe(award);
    award.addEventListener("mouseenter", () => burst(award));
    award.addEventListener("touchstart", () => burst(award), { passive: true });
  });

  function burst(award) {
    award.classList.add("is-active");
    setTimeout(() => award.classList.remove("is-active"), 120);
    const host = el.getBoundingClientRect();
    const box = award.getBoundingClientRect();
    const x = box.left + box.width / 2 - host.left;
    const y = box.top + box.height / 2 - host.top;
    const count = innerWidth > 767 ? 10 : 5;
    for (let i = 0; i < count; i++) {
      particles.push({
        x,
        y,
        vx: (Math.random() * 2 - 1) * 5,
        vy: Math.random() * -10 - 4,
        r: 0,
        vr: (Math.random() * 2 - 1) * 10,
        s: 0.35 + Math.random() * 0.65,
      });
    }
  }

  function drawFace(p) {
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate((p.r * Math.PI) / 180);
    ctx.scale(p.s, p.s);
    ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--color-secondary");
    ctx.beginPath();
    ctx.arc(0, 0, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--color-primary");
    ctx.beginPath();
    ctx.arc(-5, -3, 2.2, 0, Math.PI * 2);
    ctx.arc(5, -3, 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = ctx.fillStyle;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 2, 6, 0.2, Math.PI - 0.2);
    ctx.stroke();
    ctx.restore();
  }

  function layout() {
    canvas.width = el.clientWidth;
    canvas.height = el.clientHeight;
    drawLines();
  }
  function drawLines() {
    const w = el.clientWidth;
    const h = el.clientHeight;
    const host = el.getBoundingClientRect();
    const card = inner.getBoundingClientRect();
    const left = card.left - host.left;
    const top = card.top - host.top;
    const right = left + card.width;
    const bottom = top + card.height;
    const cols = innerWidth > 767 ? 12 : 8;
    const rows = 8;
    let d = "";
    for (let i = 0; i <= cols; i++) {
      const x1 = (w / cols) * i;
      const x2 = left + ((right - left) / cols) * i;
      d += `M ${x1} 0 L ${x2} ${top} M ${x1} ${h} L ${x2} ${bottom} `;
    }
    for (let i = 0; i <= rows; i++) {
      const y1 = (h / rows) * i;
      const y2 = top + ((bottom - top) / rows) * i;
      d += `M 0 ${y1} L ${left} ${y2} M ${w} ${y1} L ${right} ${y2} `;
    }
    path.setAttribute("d", d);
  }

  const tick = () => {
    const rect = el.getBoundingClientRect();
    const p = Math.max(0, Math.min(1, (innerHeight - rect.top) / (rect.height + innerHeight)));
    const amp = innerWidth > 767 ? 220 : 110;
    el.style.setProperty("--offset-y", (p * 2 - 1) * amp + "px");
    drawLines();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (let i = particles.length - 1; i >= 0; i--) {
      const particle = particles[i];
      particle.vy += 0.45;
      particle.x += particle.vx;
      particle.y += particle.vy;
      particle.r += particle.vr;
      if (particle.y > canvas.height + 40) particles.splice(i, 1);
      else drawFace(particle);
    }
  };
  layout();
  bus.on("resize", layout);
  watch(el, tick);
}

/* ---------- work ---------- */
function initWork() {
  const el = document.querySelector(".s-work");
  const sticky = el.querySelector(".js-sticky");
  const cards = [...el.querySelectorAll("a-work")];
  const canvas = el.querySelector(".js-canvas");
  const ctx = canvas.getContext("2d");
  el.style.setProperty("--count", cards.length);
  cards.forEach((card, index) => {
    const key = card.querySelector(".js-key");
    const code = Math.random().toString(36).slice(2, 6);
    if (key) key.textContent = `#${code}-${String(index).padStart(4, "0")}/${String(cards.length).padStart(2, "0")}`;
    card.style.setProperty("--y", ((index % 2 ? 1 : -1) * (0.35 + (index % 3) * 0.18)).toFixed(2));
    card.style.setProperty("--size", (0.72 + (index % 4) * 0.08).toFixed(2));
  });

  function layout() {
    canvas.width = sticky.clientWidth;
    canvas.height = sticky.clientHeight;
  }
  layout();
  bus.on("resize", layout);

  ScrollTrigger.create({
    trigger: el,
    start: "top top",
    end: "bottom bottom",
    scrub: 1,
    onUpdate: (self) => {
      const p = self.progress;
      const open = p < 0.12 ? p / 0.12 : p > 0.88 ? (1 - p) / 0.12 : 1;
      const y = 10 * (1 - open);
      const x = 42 * (1 - open);
      sticky.style.clipPath = `inset(${y}% ${x}% ${y}% ${x}% round ${8 * (1 - open)}vw)`;
      cards.forEach((card, index) => {
        const start = 0.1 + (index / cards.length) * 0.72;
        const local = Math.max(0, Math.min(1, (p - start) / 0.2));
        card.style.setProperty("--progress", (1 - local * 2).toFixed(3));
      });
      const ink = getComputedStyle(el).getPropertyValue("--color-primary").trim();
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = ink || "#3d5cff";
      const gap = 24;
      const drift = (p * canvas.width) % gap;
      for (let x0 = -gap; x0 < canvas.width + gap; x0 += gap) {
        for (let y0 = 0; y0 < canvas.height; y0 += gap) {
          const cx = canvas.width / 2;
          const cy = canvas.height / 2;
          const spread = (1 - open) * 0.18;
          ctx.fillRect(x0 + drift + (cx - x0) * spread, y0 + (cy - y0) * spread, 1.25, 1.25);
        }
      }
    },
  });
}

/* ---------- cta ---------- */
function initCta() {
  const el = document.querySelector(".s-cta");
  const path = el.querySelector(".js-grid-path");
  const hover = el.querySelector(".js-hover");
  const buttonText = el.querySelector(".js-button-text");
  const circle = el.querySelector(".s__cta");
  const wave = { p: 0, speed: 16, strength: 0.8, on: false };
  let points = [];
  let rows = 0;

  function layout() {
    const w = el.clientWidth;
    const h = el.clientHeight;
    const cols = w > 767 ? 12 : 8;
    const gapX = w / cols;
    const gapY = Math.min(w, h) / 8;
    rows = Math.max(1, Math.floor(h / gapY));
    const box = el.querySelector(".s__inner").getBoundingClientRect();
    const host = el.getBoundingClientRect();
    const cx = w / 2;
    const cy = box.top - host.top + box.height / 2;
    points = [];
    for (let x = 0; x <= cols; x++) {
      const col = [];
      for (let y = 0; y <= rows; y++) {
        const px = gapX * x;
        const py = gapY * y;
        const dx = px - cx;
        const dy = py - cy;
        const dist = Math.hypot(dx, dy) || 1;
        col.push({ x: px, y: py, dist, nx: dx / dist, ny: dy / dist, vx: 0, vy: 0, ox: 0, oy: 0 });
      }
      points.push(col);
    }
    circle.style.setProperty("--size", Math.max(280, Math.min(box.width, box.height) - 32) + "px");
  }

  function draw() {
    let d = "";
    for (const col of points) {
      col.forEach((pt, i) => {
        d += `${i ? "L" : "M"}${pt.x + pt.ox} ${pt.y + pt.oy} `;
      });
    }
    for (let y = 0; y <= rows; y++) {
      points.forEach((col, x) => {
        const pt = col[y];
        d += `${x ? "L" : "M"}${pt.x + pt.ox} ${pt.y + pt.oy} `;
      });
    }
    path.setAttribute("d", d);
  }

  const pulse = gsap.timeline({ repeat: -1, repeatDelay: 0.45, paused: true });
  pulse
    .fromTo(buttonText, { scale: 0.85 }, { scale: 1.05, duration: 2.6, ease: "power2.in" })
    .call(() => {
      wave.p = 0;
      wave.speed = 16;
      wave.strength = 0.85;
      wave.on = true;
    })
    .to(buttonText, { scale: 0.85, duration: 0.15, ease: "power4.out" });

  const tick = () => {
    if (wave.on) wave.p += wave.speed;
    const band = 34;
    for (const col of points) {
      for (const pt of col) {
        const delta = Math.abs(pt.dist - wave.p);
        if (wave.on && delta < band) {
          const k = (1 - delta / band) * Math.cos(delta * 0.01);
          pt.vx += pt.nx * k * band * 0.5 * wave.strength;
          pt.vy += pt.ny * k * band * 0.5 * wave.strength;
        }
        pt.vx += -pt.ox * 0.02;
        pt.vy += -pt.oy * 0.02;
        pt.vx *= 0.86;
        pt.vy *= 0.86;
        pt.ox += pt.vx;
        pt.oy += pt.vy;
      }
    }
    if (wave.p > Math.hypot(el.clientWidth, el.clientHeight)) wave.on = false;
    draw();
  };

  hover.addEventListener("mouseenter", () => {
    hover.classList.add("is-active");
    pulse.pause();
    wave.p = 0;
    wave.speed = 30;
    wave.strength = 4.5;
    wave.on = true;
  });
  hover.addEventListener("mouseleave", () => {
    hover.classList.remove("is-active");
    if (!reduce) pulse.play(0);
  });
  el.addEventListener("intersect", (event) => {
    if (event.detail.isIntersecting) {
      bus.on("tick", tick);
      if (!reduce && !hover.classList.contains("is-active")) pulse.play();
    } else {
      bus.off("tick", tick);
      pulse.pause();
    }
  });
  layout();
  bus.on("resize", layout);
}

/* ---------- scrollbar ---------- */
function initScrollbar() {
  const bar = document.querySelector(".site-scrollbar");
  const thumb = bar.querySelector(".js-thumb");
  let drag = null;
  const update = () => {
    const view = innerHeight;
    const height = document.documentElement.scrollHeight;
    const thumbH = Math.max(48, (view / height) * view);
    const top = (scrollY / Math.max(1, height - view)) * (view - thumbH);
    bar.style.setProperty("--scrollbar-height", thumbH + "px");
    bar.style.setProperty("--scrollbar-top", top + "px");
  };
  lenis.on("scroll", update);
  thumb.addEventListener("pointerdown", (event) => {
    drag = { y: event.clientY, scroll: scrollY };
    bar.classList.add("is-dragging");
    thumb.setPointerCapture(event.pointerId);
  });
  thumb.addEventListener("pointermove", (event) => {
    if (!drag) return;
    const view = innerHeight;
    const height = document.documentElement.scrollHeight;
    const thumbH = Math.max(48, (view / height) * view);
    const delta = ((event.clientY - drag.y) / (view - thumbH)) * (height - view);
    lenis.scrollTo(drag.scroll + delta, { immediate: true });
  });
  const end = () => {
    drag = null;
    bar.classList.remove("is-dragging");
  };
  thumb.addEventListener("pointerup", end);
  thumb.addEventListener("pointercancel", end);
  update();
}

/* ---------- boot ---------- */
{
  const ua = navigator.userAgent;
  const os = /Windows/.test(ua) ? "windows" : /Android/.test(ua) ? "android" : /Mac/.test(ua) ? "mac" : "linux";
  const browser = /Firefox/.test(ua) ? "firefox" : /Chrome/.test(ua) ? "chrome" : /Safari/.test(ua) ? "safari" : "unknown";
  document.documentElement.classList.add("is-" + os, "is-" + browser);
}

initHeader();
initHero();
initAbout();
initWork();
initCta();
initScrollbar();

const viewObserver = new IntersectionObserver(
  (entries) => {
    entries.forEach((entry) => {
      entry.target.classList.toggle("is-in-view", entry.isIntersecting);
      entry.target.classList.toggle("is-out-of-view", !entry.isIntersecting);
      entry.target.dispatchEvent(
        new CustomEvent("intersect", { detail: { isIntersecting: entry.isIntersecting } }),
      );
    });
  },
  { threshold: 0 },
);
document.querySelectorAll("[data-intersect]").forEach((el) => viewObserver.observe(el));

window.addEventListener("mousemove", (event) => bus.emit("mousemove", event.clientX, event.clientY), { passive: true });
let resizeTimer;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => bus.emit("resize"), 180);
});

requestAnimationFrame(() => {
  bus.emit("resize");
  playIntro();
});
