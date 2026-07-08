"use client";

import { useEffect, useRef } from "react";

/**
 * The centerpiece: ~1,500 canvas particles begin as a chaotic wall of
 * flickering market ticks and — as you scroll — assemble into one clean,
 * rising equity curve. The product's promise (noise → discipline),
 * played as motion. Scroll-scrubbed via a sticky viewport.
 */

const SEED = 7;

function mulberry(seed: number) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

interface Particle {
  cx: number; // chaos position (fractions of W/H)
  cy: number;
  len: number; // chaos candle length px
  up: boolean;
  phase: number;
  speed: number;
  jitter: number;
  stagger: number;
  t: number; // 0..1 position along the final curve
  ox: number; // small offsets around the curve
  oy: number;
}

export function NoiseToSignal() {
  const sectionRef = useRef<HTMLElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const copyARef = useRef<HTMLDivElement>(null);
  const copyBRef = useRef<HTMLDivElement>(null);
  const chipRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const section = sectionRef.current;
    const canvas = canvasRef.current;
    if (!section || !canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    // — seeded equity curve: upward drift, believable drawdowns —
    const rand = mulberry(SEED);
    const way: number[] = [];
    let v = 0.72;
    for (let k = 0; k < 40; k++) {
      v += -0.014 + (rand() - 0.5) * 0.055 + (rand() < 0.1 ? 0.035 : 0);
      v = Math.min(0.8, Math.max(0.2, v));
      way.push(v);
    }
    for (let k = 37; k < 40; k++) way[k] = lerp(way[k], 0.24, 0.6);
    const ys = new Float32Array(512);
    for (let i = 0; i < 512; i++) {
      const x = (i / 511) * (way.length - 1);
      const j = Math.min(way.length - 2, Math.floor(x));
      ys[i] = lerp(way[j], way[j + 1], x - j);
    }
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 1; i < 511; i++) ys[i] = (ys[i - 1] + ys[i] * 2 + ys[i + 1]) / 4;
    }

    // particle budget scales with viewport area (mobile stays smooth)
    const area = window.innerWidth * window.innerHeight;
    const count = Math.round(Math.min(1500, Math.max(700, area / 420)));
    const parts: Particle[] = [];
    for (let i = 0; i < count; i++) {
      parts.push({
        cx: rand(),
        cy: 0.1 + rand() * 0.8,
        len: 7 + rand() * 22,
        up: rand() > 0.45,
        phase: rand() * Math.PI * 2,
        speed: 0.5 + rand() * 1.3,
        jitter: 3 + rand() * 9,
        stagger: rand() * 0.35,
        t: i / (count - 1),
        ox: (rand() - 0.5) * 5,
        oy: (rand() - 0.5) * 5,
      });
    }

    let W = 0;
    let H = 0;
    let raf = 0;
    let active = false;
    let shown = reduced ? 1 : 0;

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas!.clientWidth;
      const h = canvas!.clientHeight;
      W = w;
      H = h;
      canvas!.width = Math.round(w * dpr);
      canvas!.height = Math.round(h * dpr);
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function curveXY(t: number): [number, number] {
      const x = lerp(W * 0.07, W * 0.93, t);
      // compress the curve into the upper band so the act-two copy below stays clear
      const y = (0.06 + ys[Math.min(511, Math.round(t * 511))] * 0.72) * H;
      return [x, y];
    }

    function draw(now: number) {
      // scroll → target progress
      const vh = window.innerHeight;
      const rect = section!.getBoundingClientRect();
      const target = reduced
        ? 1
        : clamp01(-rect.top / Math.max(1, rect.height - vh));
      shown += (target - shown) * 0.09;
      if (reduced) shown = 1;

      ctx!.clearRect(0, 0, W, H);
      const time = now / 1000;

      // faint ledger grid across the curve band, fading in with order
      const gridA = 0.028 + shown * 0.05;
      ctx!.strokeStyle = `rgba(236, 233, 214, ${gridA})`;
      ctx!.lineWidth = 1;
      for (let g = 0; g < 5; g++) {
        const gy = H * (0.1 + g * 0.135);
        ctx!.beginPath();
        ctx!.moveTo(W * 0.05, gy);
        ctx!.lineTo(W * 0.95, gy);
        ctx!.stroke();
      }

      ctx!.globalCompositeOperation = "lighter";

      for (const p of parts) {
        const lp = clamp01((shown - p.stagger) / 0.65);
        const e = easeInOut(lp);
        const wob = 1 - e;
        const chx = p.cx * W + Math.sin(time * p.speed + p.phase) * p.jitter * wob;
        const chy = p.cy * H + Math.cos(time * p.speed * 0.8 + p.phase * 1.7) * p.jitter * wob;
        const [tx, tyc] = curveXY(p.t);
        const x = lerp(chx, tx + p.ox * 0.6, e);
        const y = lerp(chy, tyc + p.oy * 0.6, e);
        const len = lerp(p.len, 2.2, e);

        // color: red/green chaos ticks → green-gold signal
        const goldiness = e * Math.max(0, (p.t - 0.7) / 0.3);
        let cr: number, cg: number, cb: number;
        if (p.up || e > 0.5) {
          cr = lerp(96, 233, goldiness);
          cg = lerp(226, 196, goldiness);
          cb = lerp(155, 106, goldiness);
        } else {
          cr = 234;
          cg = 111;
          cb = 92;
        }
        const alpha = lerp(0.42, 0.55, e) * (0.55 + 0.45 * Math.sin(time * p.speed + p.phase) * wob + 0.45 * e);
        ctx!.strokeStyle = `rgba(${cr | 0}, ${cg | 0}, ${cb | 0}, ${alpha.toFixed(3)})`;
        ctx!.lineWidth = lerp(1.6, 1.9, e);
        ctx!.beginPath();
        ctx!.moveTo(x, y - len / 2);
        ctx!.lineTo(x, y + len / 2);
        ctx!.stroke();
      }

      // the resolved equity line + soft area, strengthening at the end
      const lineA = clamp01((shown - 0.55) / 0.45);
      if (lineA > 0.01) {
        const grad = ctx!.createLinearGradient(W * 0.07, 0, W * 0.93, 0);
        grad.addColorStop(0, `rgba(96, 226, 155, ${0.55 * lineA})`);
        grad.addColorStop(0.75, `rgba(120, 228, 150, ${0.8 * lineA})`);
        grad.addColorStop(1, `rgba(233, 196, 106, ${0.9 * lineA})`);

        ctx!.beginPath();
        for (let i = 0; i <= 128; i++) {
          const [x, y] = curveXY(i / 128);
          if (i === 0) ctx!.moveTo(x, y);
          else ctx!.lineTo(x, y);
        }
        // glow pass then crisp pass
        ctx!.strokeStyle = `rgba(96, 226, 155, ${0.16 * lineA})`;
        ctx!.lineWidth = 7;
        ctx!.stroke();
        ctx!.strokeStyle = grad;
        ctx!.lineWidth = 2;
        ctx!.stroke();

        const fill = ctx!.createLinearGradient(0, H * 0.15, 0, H * 0.7);
        fill.addColorStop(0, `rgba(96, 226, 155, ${0.09 * lineA})`);
        fill.addColorStop(1, "rgba(96, 226, 155, 0)");
        ctx!.lineTo(W * 0.93, H * 0.7);
        ctx!.lineTo(W * 0.07, H * 0.7);
        ctx!.closePath();
        ctx!.fillStyle = fill;
        ctx!.fill();

        // terminal spark
        const [ex, ey] = curveXY(1);
        ctx!.fillStyle = `rgba(240, 208, 120, ${lineA})`;
        ctx!.beginPath();
        ctx!.arc(ex, ey, 3.2, 0, Math.PI * 2);
        ctx!.fill();
        ctx!.fillStyle = `rgba(240, 208, 120, ${0.25 * lineA})`;
        ctx!.beginPath();
        ctx!.arc(ex, ey, 9 + Math.sin(time * 2.4) * 2, 0, Math.PI * 2);
        ctx!.fill();
      }

      ctx!.globalCompositeOperation = "source-over";

      // overlay copy choreography (no react re-renders)
      if (copyARef.current) {
        copyARef.current.style.opacity = String(clamp01(1 - shown * 2.4));
        copyARef.current.style.transform = `translateY(${-shown * 40}px)`;
      }
      if (copyBRef.current) {
        const o = clamp01((shown - 0.55) / 0.3);
        copyBRef.current.style.opacity = String(o);
        copyBRef.current.style.transform = `translateY(${(1 - o) * 24}px)`;
      }
      if (chipRef.current) {
        const o = clamp01((shown - 0.78) / 0.22);
        chipRef.current.style.opacity = String(o);
        chipRef.current.style.transform = `translateY(${(1 - o) * 14}px)`;
      }
    }

    function loop(now: number) {
      draw(now);
      if (active) raf = requestAnimationFrame(loop);
    }

    const io = new IntersectionObserver(
      ([entry]) => {
        const wasActive = active;
        active = entry.isIntersecting && !reduced;
        if (active && !wasActive) raf = requestAnimationFrame(loop);
        if (reduced && entry.isIntersecting) draw(performance.now());
      },
      { rootMargin: "60%" }
    );
    io.observe(section);

    const ro = new ResizeObserver(() => {
      resize();
      draw(performance.now());
    });
    ro.observe(canvas);
    resize();
    draw(performance.now());

    return () => {
      active = false;
      cancelAnimationFrame(raf);
      io.disconnect();
      ro.disconnect();
    };
  }, []);

  return (
    <section ref={sectionRef} aria-label="From market noise to a clean journal" className="relative h-[260vh]">
      <div className="sticky top-0 flex h-screen flex-col items-center justify-center overflow-hidden">
        <canvas ref={canvasRef} aria-hidden className="absolute inset-0 h-full w-full" />

        {/* stage copy — act one */}
        <div
          ref={copyARef}
          className="pointer-events-none absolute inset-x-0 top-[16%] mx-auto max-w-3xl px-6 text-center"
        >
          <p className="font-mono text-[11px] font-medium tracking-[0.3em] text-gold uppercase">
            The raw tape
          </p>
          <h2 className="font-display mt-4 text-4xl text-foreground sm:text-5xl lg:text-6xl">
            A trading day is <em>noise.</em>
          </h2>
          <p className="mx-auto mt-4 max-w-md text-base text-muted-foreground sm:text-lg">
            Thirty-one fills, four reversals, two regrets — all shouting at once.
            Keep scrolling.
          </p>
        </div>

        {/* stage copy — act two */}
        <div
          ref={copyBRef}
          className="pointer-events-none absolute inset-x-0 bottom-[14%] mx-auto max-w-3xl px-6 text-center opacity-0"
        >
          <p className="font-mono text-[11px] font-medium tracking-[0.3em] text-primary uppercase">
            The journal
          </p>
          <h2 className="font-display mt-4 text-4xl text-foreground sm:text-5xl lg:text-6xl">
            Your journal makes it <em className="text-gold">signal.</em>
          </h2>
          <p className="mx-auto mt-4 max-w-md text-base text-muted-foreground sm:text-lg">
            Every text you send becomes a checked, priced, honest data point —
            and the story of your edge appears.
          </p>
        </div>

        {/* resolved P&L chip */}
        <div
          ref={chipRef}
          className="pointer-events-none absolute top-[24%] right-[8%] hidden rounded-xl border border-gold/25 bg-card/70 px-4 py-3 opacity-0 backdrop-blur-md md:block"
        >
          <p className="font-mono text-[10px] tracking-[0.25em] text-muted-foreground uppercase">30 days</p>
          <p className="font-mono text-xl font-semibold text-primary tabular-nums">+₹1,24,600</p>
          <p className="font-mono text-[11px] text-muted-foreground">win rate 61% · adherence 84%</p>
        </div>
      </div>
    </section>
  );
}
