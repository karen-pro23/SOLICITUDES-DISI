import { useEffect, useRef } from 'react';
import { useTheme } from '../context/ThemeContext';

const LIGHT_PARTICLE_COLORS = [
  { hex: '#4E7E32', rgb: '78, 126, 50', weight: 24 },
  { hex: '#6FA14B', rgb: '111, 161, 75', weight: 22 },
  { hex: '#8CC45B', rgb: '140, 196, 91', weight: 20 },
  { hex: '#B5DC82', rgb: '181, 220, 130', weight: 14 },
  { hex: '#3F6827', rgb: '63, 104, 39', weight: 10 },
  { hex: '#A3D474', rgb: '163, 212, 116', weight: 10 },
];

const DARK_PARTICLE_COLORS = [
  { hex: '#B5DC82', rgb: '181, 220, 130', weight: 28 },
  { hex: '#8CC45B', rgb: '140, 196, 91', weight: 24 },
  { hex: '#6FA14B', rgb: '111, 161, 75', weight: 20 },
  { hex: '#D4EBB4', rgb: '212, 235, 180', weight: 16 },
  { hex: '#A3D474', rgb: '163, 212, 116', weight: 12 },
];

function pickColor(palette) {
  const totalWeight = palette.reduce((sum, item) => sum + item.weight, 0);
  let r = Math.random() * totalWeight;
  for (let i = 0; i < palette.length; i += 1) {
    r -= palette[i].weight;
    if (r <= 0) return palette[i];
  }
  return palette[0];
}

function createParticles(count, width, height) {
  const particles = [];
  for (let i = 0; i < count; i += 1) {
    const lightColor = pickColor(LIGHT_PARTICLE_COLORS);
    const darkColor = pickColor(DARK_PARTICLE_COLORS);
    const angle = Math.random() * Math.PI * 2;
    const driftSpeed = 0.14 + Math.random() * 0.24;
    particles.push({
      bx: Math.random() * width,
      by: Math.random() * height,
      dx: 0,
      dy: 0,
      vx: 0,
      vy: 0,
      driftX: Math.cos(angle) * driftSpeed,
      driftY: Math.sin(angle) * driftSpeed,
      wobblePhase: Math.random() * Math.PI * 2,
      wobbleSpeed: 0.008 + Math.random() * 0.012,
      wobbleAmp: 4 + Math.random() * 7,
      radius: 1.8 + Math.random() * 2.4,
      baseAlpha: 0.42 + Math.random() * 0.42,
      lightColor,
      darkColor,
      energy: 0,
      swirlSign: Math.random() > 0.5 ? 1 : -1,
    });
  }
  return particles;
}

export default function ParticleBackground({ particleCount = 120, className = '' }) {
  const canvasRef = useRef(null);
  const { isDark } = useTheme();
  const isDarkRef = useRef(isDark);
  isDarkRef.current = isDark;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    const reducedMotionQuery =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    const prefersReducedMotion = Boolean(reducedMotionQuery?.matches);

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resizeCanvas = () => {
      const prevWidth = width || window.innerWidth;
      const prevHeight = height || window.innerHeight;
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);

      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      if (particles && prevWidth > 0 && prevHeight > 0) {
        const scaleX = width / prevWidth;
        const scaleY = height / prevHeight;
        for (let i = 0; i < particles.length; i += 1) {
          particles[i].bx *= scaleX;
          particles[i].by *= scaleY;
        }
      }
    };

    let particles = createParticles(particleCount, width, height);
    resizeCanvas();

    const drawStaticFrame = () => {
      const dark = isDarkRef.current;
      ctx.clearRect(0, 0, width, height);
      for (let i = 0; i < particles.length; i += 1) {
        const p = particles[i];
        const color = dark ? p.darkColor : p.lightColor;
        if (dark) {
          ctx.beginPath();
          ctx.arc(p.bx, p.by, p.radius * 2.2, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(${color.rgb}, 0.10)`;
          ctx.fill();
        }
        ctx.beginPath();
        ctx.arc(p.bx, p.by, p.radius, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${color.rgb}, ${p.baseAlpha.toFixed(3)})`;
        ctx.fill();
      }
    };

    if (prefersReducedMotion) {
      drawStaticFrame();
      const handleStaticResize = () => {
        resizeCanvas();
        drawStaticFrame();
      };
      const themeObserver = new MutationObserver(drawStaticFrame);
      themeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-theme'],
      });
      window.addEventListener('resize', handleStaticResize);
      return () => {
        themeObserver.disconnect();
        window.removeEventListener('resize', handleStaticResize);
      };
    }

    const mouse = {
      x: -9999,
      y: -9999,
      active: false,
    };

    const handleMouseMove = (event) => {
      mouse.x = event.clientX;
      mouse.y = event.clientY;
      mouse.active = true;
    };

    const handleMouseLeave = () => {
      mouse.active = false;
    };

    window.addEventListener('resize', resizeCanvas);
    window.addEventListener('mousemove', handleMouseMove, { passive: true });
    window.addEventListener('mouseleave', handleMouseLeave);
    window.addEventListener('blur', handleMouseLeave);

    const INTERACTION_RADIUS = 155;
    const LINK_DISTANCE = 112;
    const SPRING_STIFFNESS = 0.036;
    const DAMPING = 0.87;
    const EDGE_MARGIN = 24;

    let rafId = 0;

    const animate = () => {
      ctx.clearRect(0, 0, width, height);

      const energized = [];

      for (let i = 0; i < particles.length; i += 1) {
        const p = particles[i];

        // Gentle ambient drift with soft edge wrap
        p.bx += p.driftX;
        p.by += p.driftY;
        p.wobblePhase += p.wobbleSpeed;

        if (p.bx < -EDGE_MARGIN) p.bx = width + EDGE_MARGIN;
        if (p.bx > width + EDGE_MARGIN) p.bx = -EDGE_MARGIN;
        if (p.by < -EDGE_MARGIN) p.by = height + EDGE_MARGIN;
        if (p.by > height + EDGE_MARGIN) p.by = -EDGE_MARGIN;

        const homeX = p.bx + Math.cos(p.wobblePhase) * p.wobbleAmp;
        const homeY = p.by + Math.sin(p.wobblePhase * 0.85) * p.wobbleAmp;

        const curX = homeX + p.dx;
        const curY = homeY + p.dy;

        let targetEnergy = 0;

        if (mouse.active) {
          const rx = curX - mouse.x;
          const ry = curY - mouse.y;
          const distSq = rx * rx + ry * ry;

          if (distSq < INTERACTION_RADIUS * INTERACTION_RADIUS && distSq > 0.01) {
            const dist = Math.sqrt(distSq);
            const norm = 1 - dist / INTERACTION_RADIUS;
            const push = norm * norm * 3.1;
            const nx = rx / dist;
            const ny = ry / dist;

            // Antigravity radial dispersal + graceful orbital swirl
            const swirl = norm * 0.85 * p.swirlSign;
            p.vx += nx * push - ny * swirl;
            p.vy += ny * push + nx * swirl;
            targetEnergy = norm;
          }
        }

        // Smooth spring return to drifting equilibrium
        p.vx += -p.dx * SPRING_STIFFNESS;
        p.vy += -p.dy * SPRING_STIFFNESS;
        p.vx *= DAMPING;
        p.vy *= DAMPING;

        p.dx += p.vx;
        p.dy += p.vy;

        p.energy += (targetEnergy - p.energy) * 0.14;

        p.renderX = homeX + p.dx;
        p.renderY = homeY + p.dy;

        if (p.energy > 0.12) {
          energized.push(p);
        }
      }

      const dark = isDarkRef.current;
      const lineRgb = dark ? '181, 220, 130' : '78, 126, 50';
      const lineStrength = dark ? 0.42 : 0.32;

      // Delicate connecting lines between nearby energized dots
      if (energized.length > 1) {
        ctx.lineWidth = 1;
        for (let i = 0; i < energized.length; i += 1) {
          const a = energized[i];
          for (let j = i + 1; j < energized.length; j += 1) {
            const b = energized[j];
            const lx = a.renderX - b.renderX;
            const ly = a.renderY - b.renderY;
            const dSq = lx * lx + ly * ly;
            if (dSq < LINK_DISTANCE * LINK_DISTANCE) {
              const dist = Math.sqrt(dSq);
              const proximity = 1 - dist / LINK_DISTANCE;
              const energyFactor = (a.energy + b.energy) * 0.5;
              const lineAlpha = proximity * energyFactor * lineStrength;
              if (lineAlpha > 0.015) {
                ctx.beginPath();
                ctx.moveTo(a.renderX, a.renderY);
                ctx.lineTo(b.renderX, b.renderY);
                ctx.strokeStyle = `rgba(${lineRgb}, ${lineAlpha.toFixed(3)})`;
                ctx.stroke();
              }
            }
          }
        }
      }

      // Render particles + subtle glow halo for energized dots
      for (let i = 0; i < particles.length; i += 1) {
        const p = particles[i];
        const color = dark ? p.darkColor : p.lightColor;
        const radius = p.radius + p.energy * 1.35;
        const alpha = Math.min(0.95, p.baseAlpha + p.energy * 0.35);

        if (dark) {
          const ambientGlowRadius = radius * (p.energy > 0.08 ? 3.2 : 2.15);
          const ambientGlowAlpha = p.energy > 0.08 ? 0.09 + p.energy * 0.24 : 0.085;
          ctx.beginPath();
          ctx.arc(p.renderX, p.renderY, ambientGlowRadius, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(${color.rgb}, ${ambientGlowAlpha.toFixed(3)})`;
          ctx.fill();
        } else if (p.energy > 0.08) {
          const glowRadius = radius * 2.8;
          ctx.beginPath();
          ctx.arc(p.renderX, p.renderY, glowRadius, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(${color.rgb}, ${(p.energy * 0.18).toFixed(3)})`;
          ctx.fill();
        }

        ctx.beginPath();
        ctx.arc(p.renderX, p.renderY, radius, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${color.rgb}, ${alpha.toFixed(3)})`;
        ctx.fill();
      }

      rafId = window.requestAnimationFrame(animate);
    };

    rafId = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resizeCanvas);
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseleave', handleMouseLeave);
      window.removeEventListener('blur', handleMouseLeave);
    };
  }, [particleCount]);

  return (
    <canvas
      ref={canvasRef}
      className={className}
      aria-hidden="true"
      style={{
        position: 'fixed',
        inset: 0,
        pointerEvents: 'none',
        zIndex: 0,
      }}
    />
  );
}
