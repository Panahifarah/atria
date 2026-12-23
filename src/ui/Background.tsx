import { useEffect, useState } from 'preact/hooks';
import { imagesOf, shownIndex, tabSeed } from '../core/backgrounds.ts';
import type { BackgroundSettings } from '../core/settings.ts';
import { useBackgroundImage } from './hooks.ts';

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

  if (kind === 'default') return <OpenSky />;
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
function OpenSky() {
  return (
    <div class="background open-sky" aria-hidden="true">
      <div class="wall wall-top" />
      <div class="wall wall-right" />
      <div class="wall wall-bottom" />
      <div class="wall wall-left" />
      <div class="sky" />
    </div>
  );
}
