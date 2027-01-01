import { useEffect, useRef, useState } from 'preact/hooks';
import { imagesOf, shownIndex, tabSeed } from '../core/backgrounds.ts';
import {
  AWAY_EASE,
  easeToward,
  FOLLOW_EASE,
  PARALLAX_DEPTH,
  parallaxTarget,
  type Offset,
} from '../core/parallax.ts';
import { FRAME_POINTER, wantFramePointer, type FramePointer } from '../core/pointer.ts';
import type { BackgroundSettings } from '../core/settings.ts';
import type { SkyCondition } from '../plugin-api/types.ts';
import { currentSky, onSkyChange, skyOwner } from '../plugins/sky.ts';
import { useBackgroundImage } from './hooks.ts';
import { SkyClouds } from './SkyClouds.tsx';
import { SkyParticles } from './SkyParticles.tsx';

/** How much sky stays open between the clouds. Fog and a clear sky have none. */
const CLOUDS: Partial<Record<SkyCondition, number>> = {
  partly: 0.52,
  cloudy: 0.4,
  rain: 0.38,
  snow: 0.38,
  storm: 0.34,
};

const SIZES = { cover: 'cover', contain: 'contain', tile: 'auto' } as const;

export function Background({ settings }: { settings: BackgroundSettings }) {
  const { kind, rotate } = settings;
  // One image for each day changes at midnight, also in a tab that stays open.
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (rotate !== 'daily') return;
    const clock = setInterval(() => setNow(Date.now()), 5 * 60_000);
    return () => clearInterval(clock);
  }, [rotate]);
  const images = imagesOf(settings);
  const shown = images[shownIndex(rotate, images.length, now, tabSeed())];
  const image = useBackgroundImage(kind === 'image' ? (shown?.id ?? null) : null);

  if (kind === 'default')
    return <OpenSky parallax={settings.parallax} animate={settings.animateSky} />;
  return (
    <div class="background" aria-hidden="true">
      {kind === 'image' && image && shown && (
        <div
          class="background-image"
          style={{
            backgroundImage: `url("${image}")`,
            backgroundSize: SIZES[shown.fit],
            backgroundRepeat: shown.fit === 'tile' ? 'repeat' : 'no-repeat',
            backgroundPosition: `${shown.position.x}% ${shown.position.y}%`,
          }}
        />
      )}
      {/* As strong as applyPaint decided: the one chosen, or more where the image needs it. */}
      {kind === 'image' && <div class="background-veil" />}
    </div>
  );
}

/** The view looking up through an atrium: four walls around an opening to the sky. */
function OpenSky({
  parallax,
  animate,
}: {
  parallax: BackgroundSettings['parallax'];
  animate: boolean;
}) {
  const sky = useRef<HTMLDivElement>(null);
  useParallax(sky, parallax);
  const [weather, setWeather] = useState(currentSky);
  useEffect(() => {
    const stop = onSkyChange(() => setWeather(currentSky()));
    // A plugin may have spoken between the first render and now.
    setWeather(currentSky());
    return stop;
  }, []);
  const falls =
    weather?.condition === 'snow'
      ? 'snow'
      : weather?.condition === 'rain' || weather?.condition === 'storm'
        ? 'rain'
        : null;
  // A plugin's sky moves only once the user lets it. Debug mode, which owns no plugin, has its own.
  const moving = weather?.moving === true && (animate || skyOwner() === null);
  return (
    <div
      ref={sky}
      class="background open-sky"
      aria-hidden="true"
      style={{ '--depth': `${PARALLAX_DEPTH[parallax.strength]}px` }}
    >
      <div class="wall wall-top" />
      <div class="wall wall-right" />
      <div class="wall wall-bottom" />
      <div class="wall wall-left" />
      <div class="sky">
        {/* Far and near, so that parallax can tell them apart. */}
        <div class="sky-weather" data-sky={weather?.condition}>
          {[false, true].map((near) => (
            <div class={near ? 'sky-near' : 'sky-far'} key={near}>
              {!near && weather && CLOUDS[weather.condition] && (
                <SkyClouds cover={CLOUDS[weather.condition]!} moving={moving} />
              )}
              {falls && (
                <SkyParticles
                  kind={falls}
                  near={near}
                  intensity={
                    weather!.intensity ?? (weather?.condition === 'storm' ? 'heavy' : 'moderate')
                  }
                  moving={moving}
                />
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * Moves the opening with the mouse by setting --px and --py, see page.css. Frames are only asked
 * for while it is on its way, and nothing moves when the system asks for reduced motion.
 */
function useParallax(
  ref: { current: HTMLElement | null },
  { enabled, follow }: BackgroundSettings['parallax'],
) {
  useEffect(() => {
    const element = ref.current;
    if (!enabled || !element) return;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let at: Offset = { x: 0, y: 0 };
    let target = at;
    let frame = 0;
    let last = 0;
    let ease = FOLLOW_EASE;
    let away = false;

    const show = () => {
      element.style.setProperty('--px', at.x.toFixed(4));
      element.style.setProperty('--py', at.y.toFixed(4));
    };
    const step = (now: number) => {
      // The first frame counts as one of 60 a second.
      const passed = last ? now - last : 16;
      // After the mouse is back, the pace picks up again little by little.
      if (!away) ease = FOLLOW_EASE + (ease - FOLLOW_EASE) * Math.exp(-passed / 600);
      at = easeToward(at, target, passed, ease);
      last = at === target ? 0 : now;
      frame = at === target ? 0 : requestAnimationFrame(step);
      show();
    };
    const moveTo = (next: Offset) => {
      target = next;
      frame ||= requestAnimationFrame(step);
    };
    // When the mouse was last seen, and the wait before taking it as gone.
    let seen = 0;
    let gone = 0;
    // Waits a moment first, so that a quick trip out and back hardly moves anything.
    const slow = () => {
      away = true;
      ease = AWAY_EASE;
    };
    const leave = (wait: number) => {
      clearTimeout(gone);
      gone = window.setTimeout(() => {
        slow();
        if (!reduced.matches) moveTo({ x: 0, y: 0 });
      }, wait);
    };
    // The page knows for sure that the mouse or the focus left the window.
    const center = () => {
      slow();
      leave(500);
    };
    const point = (at: { x: number; y: number }, when: number) => {
      clearTimeout(gone);
      seen = when;
      away = false;
      if (reduced.matches) return;
      moveTo(parallaxTarget(at, { width: innerWidth, height: innerHeight }, follow));
    };
    const move = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return;
      point({ x: event.clientX, y: event.clientY }, performance.timeOrigin + event.timeStamp);
    };
    const framed = (event: Event) => {
      const { point: at, at: when } = (event as CustomEvent<FramePointer>).detail;
      // A message can arrive after the page has seen the mouse again.
      if (when < seen) return;
      if (at) return point(at, when);
      // Out of a frame is either back onto the page, which says so at once, or out of the window.
      leave(650);
    };
    // Focus moving into a plugin frame blurs the window too, but the page keeps the focus.
    const blur = () => {
      if (!document.hasFocus()) center();
    };
    const reset = () => {
      clearTimeout(gone);
      cancelAnimationFrame(frame);
      frame = last = 0;
      at = target = { x: 0, y: 0 };
      away = false;
      ease = FOLLOW_EASE;
      element.style.removeProperty('--px');
      element.style.removeProperty('--py');
    };
    // Frames only report the mouse while the sky can move.
    const ask = () => wantFramePointer(!reduced.matches);
    const motionChanged = () => {
      reset();
      ask();
    };

    // While it is captured, so that nothing on the page can keep a move from reaching here.
    const options = { capture: true, passive: true };
    addEventListener('pointermove', move, options);
    addEventListener(FRAME_POINTER, framed);
    addEventListener('blur', blur);
    // A tab that comes back starts from the middle, not from where the mouse was.
    document.addEventListener('visibilitychange', reset);
    document.documentElement.addEventListener('mouseleave', center);
    reduced.addEventListener('change', motionChanged);
    ask();
    return () => {
      removeEventListener('pointermove', move, options);
      removeEventListener(FRAME_POINTER, framed);
      removeEventListener('blur', blur);
      document.removeEventListener('visibilitychange', reset);
      document.documentElement.removeEventListener('mouseleave', center);
      reduced.removeEventListener('change', motionChanged);
      wantFramePointer(false);
      reset();
    };
  }, [enabled, follow]);
}
