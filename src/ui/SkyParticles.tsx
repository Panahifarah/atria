import { useEffect, useRef } from 'preact/hooks';
import type { SkyIntensity } from '../plugin-api/types.ts';
import { particlesFor, positionAt, SLANT, type Precipitation } from '../core/particles.ts';

interface Props {
  kind: Precipitation;
  near: boolean;
  intensity: SkyIntensity;
  moving: boolean;
}

/** One layer of rain or snow. It takes its color from the layer it is in, see page.css. */
export function SkyParticles({ kind, near, intensity, moving }: Props) {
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
    let shown = 0;
    let movedX = 0;
    let movedY = 0;
    // How far parallax has moved the window. Measured only when it moves, not on every frame.
    const measure = () => {
      const box = canvas.getBoundingClientRect();
      movedX = box.left + box.width / 2 - document.documentElement.clientWidth / 2;
      movedY = box.top + box.height / 2 - document.documentElement.clientHeight / 2;
    };

    const draw = (seconds: number) => {
      shown = seconds;
      context.clearRect(0, 0, width, height);
      context.fillStyle = context.strokeStyle = color;
      context.lineCap = 'round';
      context.lineWidth = near ? 1.3 : 0.8;
      // One path for each strength, which is far cheaper than one for each particle.
      let alpha = -1;
      const paint = () => (kind === 'rain' ? context.stroke() : context.fill());
      for (const particle of particles) {
        if (particle.alpha !== alpha) {
          if (alpha >= 0) paint();
          alpha = context.globalAlpha = particle.alpha;
          context.beginPath();
        }
        const at = positionAt(particle, kind, seconds, width, height);
        // The farther beyond the window, the less it goes along when the window moves.
        const behind = 1 - 1 / particle.depth;
        const x = at.x - movedX * behind;
        const y = at.y - movedY * behind;
        if (kind === 'rain') {
          context.moveTo(x, y);
          context.lineTo(x - particle.size * SLANT, y + particle.size);
        } else {
          context.moveTo(x + particle.size, y);
          context.arc(x, y, particle.size, 0, Math.PI * 2);
        }
      }
      if (alpha >= 0) paint();
    };
    // The browser asks for no frames while the tab is hidden.
    const step = (now: number) => {
      draw(now / 1000);
      frame = requestAnimationFrame(step);
    };
    const start = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      color = getComputedStyle(canvas).color;
      if (moving && !reduced.matches) frame = requestAnimationFrame(step);
      else draw(0);
    };
    const resize = () => {
      // Sharper than this cannot be told apart in things that move.
      const ratio = Math.min(devicePixelRatio, 2);
      measure();
      // Parallax can round the size a pixel up or down, and starting over for that flickers.
      const changed =
        Math.abs(canvas.clientWidth - width) > 1 || Math.abs(canvas.clientHeight - height) > 1;
      if (!changed) return;
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = width * ratio;
      canvas.height = height * ratio;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      particles = particlesFor(kind, near, width * height, intensity);
      start();
      // Setting the size cleared the canvas, so it is filled again before it shows.
      draw(shown);
    };

    const size = new ResizeObserver(resize);
    size.observe(canvas);
    // A change of theme changes the color, which a still picture has to be drawn again for.
    const theme = new MutationObserver(start);
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-scheme'] });
    reduced.addEventListener('change', start);
    // Drawn again as soon as parallax moves the window, so that no frame shows the old offset.
    const moved = new MutationObserver(() => {
      measure();
      draw(shown);
    });
    const opening = canvas.closest('.open-sky');
    if (opening) moved.observe(opening, { attributes: true, attributeFilter: ['style'] });
    return () => {
      cancelAnimationFrame(frame);
      size.disconnect();
      theme.disconnect();
      moved.disconnect();
      reduced.removeEventListener('change', start);
    };
  }, [kind, near, intensity, moving]);
  return <canvas ref={ref} />;
}
