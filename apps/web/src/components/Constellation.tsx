import { useEffect, useRef } from "react";

/**
 * Hero visual: a slow constellation of source points. Each point is a document;
 * lines join near neighbours, showing how a corpus links together.
 * Rendered with Three.js only on the landing hero. Paused for reduced motion.
 */
export default function Constellation() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let disposed = false;
    let cleanup = () => undefined as void;

    void (async () => {
      const THREE = await import("three");
      if (disposed) return;
      let renderer: any;
      try {
        renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "low-power" });
      } catch {
        canvas.style.display = "none";
        return;
      }
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
      camera.position.set(0, 0, 14);

      const group = new THREE.Group();
      scene.add(group);

      // Deterministic pseudo-random generator so the constellation is stable.
      let seed = 20261219;
      const rand = () => {
        seed = (seed * 1664525 + 1013904223) % 4294967296;
        return seed / 4294967296;
      };

      const N = 150;
      const positions: Array<[number, number, number]> = [];
      const radius = 5.2;
      for (let i = 0; i < N; i++) {
        // Fibonacci sphere with slight radial noise → a loose globe of sources.
        const y = 1 - (i / (N - 1)) * 2;
        const r = Math.sqrt(Math.max(0, 1 - y * y));
        const theta = i * 2.399963 + rand() * 0.5;
        const k = radius * (0.82 + rand() * 0.3);
        positions.push([Math.cos(theta) * r * k, y * k * 0.86, Math.sin(theta) * r * k]);
      }

      const pointGeo = new THREE.BufferGeometry();
      pointGeo.setAttribute("position", new THREE.Float32BufferAttribute(positions.flat(), 3));
      const pointMat = new THREE.PointsMaterial({
        color: 0xf2a649,
        size: 0.11,
        sizeAttenuation: true,
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
      });
      group.add(new THREE.Points(pointGeo, pointMat));

      // Connect near neighbours with faint lines.
      const lineVerts: number[] = [];
      const threshold = 1.55;
      for (let i = 0; i < positions.length; i++) {
        let connected = 0;
        for (let j = i + 1; j < positions.length && connected < 3; j++) {
          const a = positions[i]!;
          const b = positions[j]!;
          const dx = a[0] - b[0];
          const dy = a[1] - b[1];
          const dz = a[2] - b[2];
          const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (d < threshold) {
            lineVerts.push(...a, ...b);
            connected += 1;
          }
        }
      }
      const lineGeo = new THREE.BufferGeometry();
      lineGeo.setAttribute("position", new THREE.Float32BufferAttribute(lineVerts, 3));
      const lineMat = new THREE.LineBasicMaterial({ color: 0x8b93c9, transparent: true, opacity: 0.22 });
      group.add(new THREE.LineSegments(lineGeo, lineMat));

      // A warm core sphere (the lantern glow), very subtle.
      const glow = new THREE.Mesh(
        new THREE.SphereGeometry(0.55, 24, 24),
        new THREE.MeshBasicMaterial({ color: 0xf2a649, transparent: true, opacity: 0.85 }),
      );
      group.add(glow);

      const resize = () => {
        const parent = canvas.parentElement;
        const w = parent?.clientWidth ?? 600;
        const h = parent?.clientHeight ?? 600;
        renderer.setSize(w, h, false);
        camera.aspect = w / Math.max(1, h);
        camera.updateProjectionMatrix();
      };
      resize();
      const ro = new ResizeObserver(resize);
      if (canvas.parentElement) ro.observe(canvas.parentElement);

      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      let targetX = 0;
      let targetY = 0;
      let curX = 0;
      let curY = 0;
      let visible = true;
      const onPointer = (e: PointerEvent) => {
        const rect = canvas.getBoundingClientRect();
        const nx = (e.clientX - rect.left) / rect.width - 0.5;
        const ny = (e.clientY - rect.top) / rect.height - 0.5;
        targetY = nx * 0.55;
        targetX = ny * 0.35;
      };
      window.addEventListener("pointermove", onPointer, { passive: true });
      const io = new IntersectionObserver((entries) => {
        visible = entries[0]?.isIntersecting ?? true;
      });
      io.observe(canvas);

      let raf = 0;
      const clock = new THREE.Clock();
      const draw = () => {
        if (disposed) return;
        const t = clock.getElapsedTime();
        if (!reduce && visible) {
          curX += (targetX - curX) * 0.035;
          curY += (targetY - curY) * 0.035;
          group.rotation.y = t * 0.055 + curY;
          group.rotation.x = curX - 0.12;
          glow.scale.setScalar(1 + Math.sin(t * 1.4) * 0.06);
        }
        renderer.render(scene, camera);
        if (!reduce) raf = requestAnimationFrame(draw);
      };
      draw();

      cleanup = () => {
        cancelAnimationFrame(raf);
        ro.disconnect();
        io.disconnect();
        window.removeEventListener("pointermove", onPointer);
        pointGeo.dispose();
        lineGeo.dispose();
        pointMat.dispose();
        lineMat.dispose();
        renderer.dispose();
      };
    })();

    return () => {
      disposed = true;
      cleanup();
    };
  }, []);

  return <canvas ref={canvasRef} className="constellation" aria-hidden="true" />;
}
