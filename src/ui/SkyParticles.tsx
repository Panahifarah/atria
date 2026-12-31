import { useEffect, useRef } from 'preact/hooks';
import { particlesFor, positionAt, SLANT, type Precipitation } from '../core/particles.ts';

interface Props {
  kind: Precipitation;
  near: boolean;
  heavy: boolean;
  moving: boolean;
}

/** One layer of rain or snow. It takes its color from the layer it is in, see page.css. */
export function SkyParticles({ kind, near, heavy, moving }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let particles = particlesFor(kind, near, 0);
    let width = 0;
    let height = 0;
    let frame = 0;
    let color = '';

    const draw = (seconds: number) => {
      context.clearRect(0, 0, width, height);
      context.fillStyle = context.strokeStyle = color;
      context.lineCap = 'round';
      context.lineWidth = near ? 1.3 : 0.8;
      for (const particle of particles) {
        const { x, y } = positionAt(particle, kind, seconds, width, height);
        context.globalAlpha = particle.alpha;
        context.beginPath();
        if (kind === 'rain') {
          context.moveTo(x, y);
          context.lineTo(x - particle.size * SLANT, y + particle.size);
          context.stroke();
        } else {
          context.arc(x, y, particle.size, 0, Math.PI * 2);
          context.fill();
        }
      }
    };
    // The browser asks for no frames while the tab is hidden.
    const step = (now: number) => {
      draw(now / 1000);
      frame = requestAnimationFrame(step);
    };
    const start = () => {
      cancelAnimationFrame(frame);
      color = getComputedStyle(canvas).color;
      if (moving && !reduced.matches) frame = requestAnimationFrame(step);
      else draw(0);
    };
    const resize = () => {
      const ratio = devicePixelRatio;
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = width * ratio;
      canvas.height = height * ratio;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      particles = particlesFor(kind, near, width * height, heavy);
      start();
    };

    const size = new ResizeObserver(resize);
    size.observe(canvas);
    // A change of theme changes the color, which a still picture has to be drawn again for.
    const theme = new MutationObserver(start);
    theme.observe(document.documentElement, { attributes: true });
    reduced.addEventListener('change', start);
    return () => {
      cancelAnimationFrame(frame);
      size.disconnect();
      theme.disconnect();
      reduced.removeEventListener('change', start);
    };
  }, [kind, near, heavy, moving]);
  return <canvas ref={ref} />;
}
