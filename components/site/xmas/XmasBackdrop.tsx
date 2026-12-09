'use client';

import { useEffect, useRef } from 'react';

/**
 * The Christmas raffle's night sky, fixed behind the page.
 *
 * Three layers, back to front: a winter-night wash with slow aurora ribbons in
 * pine green, berry red and candle gold (CSS, so the compositor moves them);
 * a canvas of snow in three depths, the near flakes bigger, faster and swaying
 * more; and a pine ridge along the bottom edge.
 *
 * Asked to stop moving, one still frame of snow is drawn and the ribbons hold.
 * The loop also stops in a hidden tab.
 */
export function XmasBackdrop() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    type Flake = { x: number; y: number; r: number; depth: number; phase: number; sway: number; speed: number };
    let flakes: Flake[] = [];
    let width = 0;
    let height = 0;
    let raf = 0;
    let last = 0;
    let clock = 0;
    let wind = 0;

    function spawn(atTop: boolean): Flake {
      // 0 = far, 1 = near. Most snow is far away.
      const depth = Math.pow(Math.random(), 1.8);
      return {
        x: Math.random() * width,
        y: atTop ? -10 - Math.random() * 40 : Math.random() * height,
        r: 0.6 + depth * 2.6,
        depth,
        phase: Math.random() * Math.PI * 2,
        sway: 6 + depth * 26,
        speed: 14 + depth * 58,
      };
    }

    function size() {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas!.width = width * dpr;
      canvas!.height = height * dpr;
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
      const target = Math.round(Math.min(260, (width * height) / 7200));
      while (flakes.length < target) flakes.push(spawn(false));
      flakes.length = target;
    }

    function paint(dt: number) {
      ctx!.clearRect(0, 0, width, height);
      // A slow gust that comes and goes.
      wind = Math.sin(clock * 0.13) * 10 + Math.sin(clock * 0.37) * 4;
      for (let i = 0; i < flakes.length; i++) {
        const f = flakes[i];
        f.y += f.speed * dt;
        f.x += wind * (0.3 + f.depth) * dt;
        const x = f.x + Math.sin(clock * (0.5 + f.depth * 0.6) + f.phase) * f.sway;
        if (f.y > height + 8) flakes[i] = spawn(true);
        else if (x < -30) f.x += width + 60;
        else if (x > width + 30) f.x -= width + 60;

        const alpha = 0.25 + f.depth * 0.6;
        if (f.r > 2) {
          // Near flakes get a soft halo, which is what reads as depth.
          const glow = ctx!.createRadialGradient(x, f.y, 0, x, f.y, f.r * 2.4);
          glow.addColorStop(0, `rgba(255,255,255,${alpha})`);
          glow.addColorStop(0.45, `rgba(235,244,255,${alpha * 0.55})`);
          glow.addColorStop(1, 'rgba(235,244,255,0)');
          ctx!.fillStyle = glow;
          ctx!.beginPath();
          ctx!.arc(x, f.y, f.r * 2.4, 0, Math.PI * 2);
          ctx!.fill();
        } else {
          ctx!.fillStyle = `rgba(236,243,255,${alpha})`;
          ctx!.beginPath();
          ctx!.arc(x, f.y, f.r, 0, Math.PI * 2);
          ctx!.fill();
        }
      }
    }

    function frame(now: number) {
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
      last = now;
      clock += dt;
      paint(dt);
      raf = requestAnimationFrame(frame);
    }

    function onVisibility() {
      cancelAnimationFrame(raf);
      last = 0;
      if (!document.hidden) raf = requestAnimationFrame(frame);
    }

    function onResize() {
      size();
      if (reduced) paint(0);
    }

    size();
    window.addEventListener('resize', onResize);
    if (reduced) {
      paint(0);
      return () => window.removeEventListener('resize', onResize);
    }

    document.addEventListener('visibilitychange', onVisibility);
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  return (
    <div className="xmas-sky" aria-hidden>
      <div className="xmas-aurora">
        <i />
        <i />
        <i />
      </div>
      <canvas ref={canvasRef} className="xmas-snow" />
      <svg className="xmas-ridge" viewBox="0 0 1440 160" preserveAspectRatio="none">
        <path
          className="far"
          d="M0 118 L40 96 L62 108 L96 70 L128 104 L170 82 L206 110 L248 64 L290 102 L330 88 L372 112 L410 74 L452 104 L498 86 L540 116 L584 66 L626 100 L668 84 L712 110 L756 72 L800 104 L842 90 L886 114 L930 68 L972 100 L1016 82 L1060 112 L1104 76 L1146 104 L1190 88 L1232 116 L1276 70 L1318 102 L1362 86 L1406 108 L1440 92 L1440 160 L0 160 Z"
        />
        <path
          className="near"
          d="M0 140 L28 112 L46 126 L74 92 L102 124 L130 104 L158 132 L196 88 L232 126 L262 112 L300 138 L338 96 L372 128 L404 114 L440 140 L482 92 L520 130 L556 108 L590 138 L632 98 L668 128 L704 116 L742 142 L786 94 L822 130 L858 110 L896 140 L936 100 L972 128 L1010 114 L1046 142 L1090 96 L1128 128 L1164 112 L1200 140 L1242 98 L1280 130 L1316 116 L1352 142 L1394 104 L1440 132 L1440 160 L0 160 Z"
        />
      </svg>
    </div>
  );
}
