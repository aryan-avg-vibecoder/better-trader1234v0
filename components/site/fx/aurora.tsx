"use client";

import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

const VERT = `
attribute vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

// Hand-written silk-aurora: domain-warped fBm in the brand palette
// (ink → moss → phosphor green, with marigold embers). No libraries.
const FRAG = `
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform vec2 uMouse;
uniform float uIntensity;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p = rot * p * 2.02;
    a *= 0.52;
  }
  return v;
}
void main() {
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  float t = uTime * 0.055;
  vec2 m = (uMouse - 0.5) * vec2(0.5, 0.32);

  vec2 q = vec2(
    fbm(p * 1.4 + vec2(0.0, t)),
    fbm(p * 1.4 - vec2(t * 0.7, 0.0) + vec2(4.7, 1.3))
  );
  vec2 r = vec2(
    fbm(p * 2.1 + q * 1.5 + m + vec2(t * 0.5, 1.2)),
    fbm(p * 2.1 + q * 1.5 - vec2(0.0, t * 0.35) + vec2(8.1, 2.8))
  );
  float f = fbm(p * 1.7 + r * 1.8);

  vec3 ink  = vec3(0.032, 0.045, 0.038);
  vec3 moss = vec3(0.050, 0.140, 0.098);
  vec3 grn  = vec3(0.180, 0.700, 0.430);
  vec3 gld  = vec3(0.870, 0.640, 0.260);

  vec3 col = ink;
  col = mix(col, moss, smoothstep(0.16, 0.82, f));
  col += grn * pow(clamp(r.x, 0.0, 1.0), 3.0) * 0.40;
  col += gld * pow(clamp(q.y, 0.0, 1.0), 4.4) * 0.27;
  col += grn * pow(clamp(f, 0.0, 1.0), 4.6) * 0.26;

  col *= 1.0 - 0.62 * dot(p, p);
  col *= uIntensity;
  col += (hash(gl_FragCoord.xy + uTime) - 0.5) / 255.0;

  gl_FragColor = vec4(col, 1.0);
}
`;

function compile(gl: WebGLRenderingContext, type: number, src: string) {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    console.error("shader:", gl.getShaderInfoLog(sh));
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

export function Aurora({
  className,
  intensity = 1,
}: {
  className?: string;
  intensity?: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const gl = canvas.getContext("webgl", {
      antialias: false,
      depth: false,
      stencil: false,
      alpha: false,
      powerPreference: "high-performance",
    });
    if (!gl) return; // CSS gradient fallback stays visible

    // React StrictMode re-runs this effect on the same canvas after cleanup
    // has called loseContext(); getContext() then hands back the lost context.
    // Restore it and defer setup to the restored event instead of compiling
    // into a dead context.
    let disposed = false;
    let cleanupGL: (() => void) | null = null;
    const onRestored = () => init();

    function init() {
      if (disposed || !canvas || !gl || gl.isContextLost()) return;

      const vs = compile(gl, gl.VERTEX_SHADER, VERT);
      const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
      if (!vs || !fs) return;
      const prog = gl.createProgram()!;
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        console.error("link:", gl.getProgramInfoLog(prog));
        return;
      }
      gl.useProgram(prog);

      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(prog, "aPos");
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

      const uRes = gl.getUniformLocation(prog, "uRes");
      const uTime = gl.getUniformLocation(prog, "uTime");
      const uMouse = gl.getUniformLocation(prog, "uMouse");
      const uIntensity = gl.getUniformLocation(prog, "uIntensity");

      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      let raf = 0;
      let visible = true;
      let inView = true;
      const mouse = { x: 0.5, y: 0.5, tx: 0.5, ty: 0.5 };
      const t0 = performance.now();

      function resize() {
        if (!canvas) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
        const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
        const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
          gl!.viewport(0, 0, w, h);
        }
      }

      function frame(now: number) {
        resize();
        mouse.x += (mouse.tx - mouse.x) * 0.045;
        mouse.y += (mouse.ty - mouse.y) * 0.045;
        gl!.uniform2f(uRes, canvas!.width, canvas!.height);
        gl!.uniform1f(uTime, reduced ? 20 : (now - t0) / 1000);
        gl!.uniform2f(uMouse, mouse.x, mouse.y);
        gl!.uniform1f(uIntensity, intensity);
        gl!.drawArrays(gl!.TRIANGLES, 0, 3);
      }

      function loop(now: number) {
        frame(now);
        if (!reduced && visible && inView) raf = requestAnimationFrame(loop);
      }
      function start() {
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(loop);
      }

      const onMove = (e: PointerEvent) => {
        mouse.tx = e.clientX / window.innerWidth;
        mouse.ty = 1 - e.clientY / window.innerHeight;
      };
      const onVis = () => {
        visible = document.visibilityState === "visible";
        if (visible) start();
      };
      const io = new IntersectionObserver(
        ([entry]) => {
          inView = entry.isIntersecting;
          if (inView) start();
        },
        { rootMargin: "20%" }
      );
      io.observe(canvas);

      const ro = new ResizeObserver(() => {
        resize();
        if (reduced) frame(performance.now());
      });
      ro.observe(canvas);

      window.addEventListener("pointermove", onMove, { passive: true });
      document.addEventListener("visibilitychange", onVis);
      start();

      cleanupGL = () => {
        cancelAnimationFrame(raf);
        io.disconnect();
        ro.disconnect();
        window.removeEventListener("pointermove", onMove);
        document.removeEventListener("visibilitychange", onVis);
      };
    }

    if (gl.isContextLost()) {
      canvas.addEventListener("webglcontextrestored", onRestored, { once: true });
      gl.getExtension("WEBGL_lose_context")?.restoreContext();
    } else {
      init();
    }

    return () => {
      disposed = true;
      canvas.removeEventListener("webglcontextrestored", onRestored);
      cleanupGL?.();
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    };
  }, [intensity]);

  return (
    <canvas
      ref={ref}
      aria-hidden
      className={cn(
        "absolute inset-0 h-full w-full",
        // graceful fallback if WebGL is unavailable
        "bg-[radial-gradient(120%_90%_at_70%_10%,oklch(0.20_0.03_160)_0%,oklch(0.14_0.013_165)_60%)]",
        className
      )}
    />
  );
}
