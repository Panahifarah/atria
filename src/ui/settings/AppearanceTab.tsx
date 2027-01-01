import { useEffect, useRef, useState } from 'preact/hooks';
import { LANGUAGE_SETTINGS, nativeName, t } from '../../core/i18n.ts';
import { pruneImages, removeImage, saveImage } from '../../core/image.ts';
import { imagesOf, withImages } from '../../core/backgrounds.ts';
import {
  ACCENTS,
  MAX_IMAGES,
  MAX_VEIL,
  PARALLAX_STRENGTHS,
  type BackgroundImage,
  type BackgroundSettings,
  type Settings,
} from '../../core/settings.ts';
import { localizeManifest } from '../../plugins/manifest.ts';
import type { InstalledPlugin } from '../../plugins/registry.ts';
import { onSkyChange, skyOwner } from '../../plugins/sky.ts';
import { TONES, tintOf, toneSample } from '../../core/tone.ts';
import { useBackgroundImage, type ChangeSettings } from '../hooks.ts';
import { Choice, Section, Select, Toggle } from './fields.tsx';
import { useListMotion } from '../motion.ts';

const SWATCHES = ['#e8e4ee', '#a9c3d9', '#2e4a66', '#2a5448', '#7a3b4a', '#2a2540', '#000000'];
const STOPS = [0, 50, 100] as const;
const COLUMNS = { 0: 'left', 50: 'center', 100: 'right' } as const;
const ROWS = { 0: 'top', 50: 'middle', 100: 'bottom' } as const;

interface Props {
  settings: Settings;
  onChange: ChangeSettings;
  plugins: InstalledPlugin[];
  onOpenPlugin: (id: string) => void;
}

/** Says which plugin is drawing in the open sky, since any of them may. */
function SkyOwner({ plugins, onOpenPlugin }: Pick<Props, 'plugins' | 'onOpenPlugin'>) {
  const [owner, setOwner] = useState(skyOwner);
  useEffect(() => {
    const stop = onSkyChange(() => setOwner(skyOwner()));
    setOwner(skyOwner());
    return stop;
  }, []);
  const plugin = plugins.find(({ manifest }) => manifest.id === owner);
  if (!plugin) return null;
  const { name } = localizeManifest(plugin.manifest);
  // The name is a link, so the sentence is split where each language puts it.
  const [before, after] = t('background.skyFrom', { name: '\n' }).split('\n');
  return (
    <p class="hint">
      {before}
      <button type="button" class="text-link" onClick={() => onOpenPlugin(owner!)}>
        {name}
      </button>
      {after}
    </p>
  );
}

export function AppearanceTab({ settings, onChange, plugins, onOpenPlugin }: Props) {
  const { background } = settings;
  // "Image" only takes effect once there is one, so that choice is kept as a draft until then.
  // A kind stored by another tab clears the draft.
  const [imageDraft, setImageDraft] = useState(false);
  const kind = imageDraft ? 'image' : background.kind;
  // Only a kind stored after mount clears the draft; replaying the initial kind would do it too.
  const syncedKind = useRef(background.kind);
  useEffect(() => {
    if (syncedKind.current === background.kind) return;
    syncedKind.current = background.kind;
    setImageDraft(false);
  }, [background.kind]);
  const setBackground = (values: Partial<BackgroundSettings>) =>
    onChange((current) => ({ ...current, background: { ...current.background, ...values } }));
  // From the stored list, so that what another tab changed meanwhile is kept.
  const setImages: ChangeImages = (change) =>
    onChange((current) => {
      const images = change(imagesOf(current.background));
      return {
        ...current,
        background: {
          ...current.background,
          ...withImages(images),
          // Without images, the page goes back to the sky.
          kind: images.length ? 'image' : 'default',
        },
      };
    });

  return (
    <>
      <Section title={t('theme')}>
        <Choice
          label={t('theme')}
          hideLabel
          value={settings.theme}
          options={[
            { value: 'system', label: t('theme.system') },
            { value: 'light', label: t('theme.light') },
            { value: 'dark', label: t('theme.dark') },
          ]}
          onChange={(theme) => onChange((current) => ({ ...current, theme }))}
        />
        <fieldset class="field">
          <legend>{t('accent')}</legend>
          <div class="accents">
            {ACCENTS.map((accent) => (
              <button
                key={accent}
                type="button"
                class="accent"
                // Each accent as it looks in the current theme.
                style={{ background: `var(--accent-${accent})` }}
                aria-label={t(`accent.${accent}`)}
                title={t(`accent.${accent}`)}
                aria-pressed={accent === settings.accent}
                onClick={() => onChange((current) => ({ ...current, accent }))}
              />
            ))}
          </div>
        </fieldset>
      </Section>

      <Section title={t('background')}>
        <Choice
          label={t('background')}
          hideLabel
          value={kind}
          options={[
            { value: 'default', label: t('background.openSky') },
            { value: 'color', label: t('background.color') },
            { value: 'image', label: t('background.image') },
          ]}
          onChange={(next) => {
            setImageDraft(next === 'image' && !background.imageId);
            if (next !== 'image' || background.imageId) setBackground({ kind: next });
          }}
        />
        {kind === 'default' && <SkyOwner plugins={plugins} onOpenPlugin={onOpenPlugin} />}
        {kind === 'default' && (
          <Toggle
            label={t('background.animateSky')}
            hint={t('background.animateSky.hint')}
            checked={background.animateSky}
            onChange={(animateSky) =>
              onChange((current) => ({
                ...current,
                background: { ...current.background, animateSky },
              }))
            }
          />
        )}
        {kind === 'default' && (
          <ParallaxFields
            parallax={background.parallax}
            onChange={(values) =>
              onChange((current) => ({
                ...current,
                background: {
                  ...current.background,
                  parallax: { ...current.background.parallax, ...values },
                },
              }))
            }
          />
        )}
        {kind === 'color' && (
          <ColorField color={background.color} onChange={(color) => setBackground({ color })} />
        )}
        {kind === 'image' && (
          <ImageFields background={background} onChange={setBackground} onImages={setImages} />
        )}
        {kind !== 'default' && <ToneField background={background} onChange={setBackground} />}
      </Section>

      <Section title={t('page')}>
        <Select
          label={t('page.language')}
          value={settings.language}
          options={LANGUAGE_SETTINGS.map((value) => ({
            value,
            label: value === 'auto' ? t('page.languageAuto') : nativeName(value),
          }))}
          onChange={(language) => onChange((current) => ({ ...current, language }))}
        />
        <Toggle
          label={t('page.hideButton')}
          hint={t('page.hideButtonHint')}
          checked={settings.interface.quietSettingsButton}
          onChange={(quietSettingsButton) =>
            onChange((current) => ({
              ...current,
              interface: { ...current.interface, quietSettingsButton },
            }))
          }
        />
      </Section>
    </>
  );
}

/** One hue for the violet of panels and widgets: a few to pick from, or any from the slider. */
function ToneField(props: {
  background: BackgroundSettings;
  onChange: (values: Partial<BackgroundSettings>) => void;
}) {
  const { background, onChange } = props;
  const hues = Array.from({ length: 13 }, (_, i) => toneSample(i * 30)).join(', ');
  return (
    <>
      <fieldset class="field">
        <legend>{t('tone')}</legend>
        <div class="accents">
          {TONES.map((tone) => (
            <button
              key={tone}
              type="button"
              class="accent"
              style={{
                background:
                  tone === 'custom'
                    ? `conic-gradient(${hues})`
                    : toneSample(tintOf(tone, background.toneHue)),
              }}
              aria-label={t(`tone.${tone}`)}
              title={t(`tone.${tone}`)}
              aria-pressed={tone === background.tone}
              onClick={() => onChange({ tone })}
            />
          ))}
        </div>
        <small>{t('tone.hint')}</small>
      </fieldset>
      {background.tone === 'custom' && (
        <label class="field">
          <span>{t('tone.hue')}</span>
          <input
            type="range"
            class="hue"
            min="0"
            max="359"
            step="1"
            style={{ '--hues': `linear-gradient(to right, ${hues})` }}
            value={background.toneHue}
            onInput={(event) => onChange({ toneHue: event.currentTarget.valueAsNumber })}
          />
        </label>
      )}
    </>
  );
}

function ParallaxFields(props: {
  parallax: BackgroundSettings['parallax'];
  onChange: (values: Partial<BackgroundSettings['parallax']>) => void;
}) {
  const { parallax, onChange } = props;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const [still, setStill] = useState(reduced.matches);
  useEffect(() => {
    const update = () => setStill(reduced.matches);
    reduced.addEventListener('change', update);
    return () => reduced.removeEventListener('change', update);
  }, []);
  return (
    <>
      <Toggle
        label={t('parallax')}
        hint={t(still ? 'parallax.reduced' : 'parallax.hint')}
        checked={parallax.enabled && !still}
        disabled={still}
        onChange={(enabled) => onChange({ enabled })}
      />
      {parallax.enabled && !still && (
        <>
          <Choice
            label={t('parallax.strength')}
            value={parallax.strength}
            options={PARALLAX_STRENGTHS.map((value) => ({
              value,
              label: t(`parallax.${value}`),
            }))}
            onChange={(strength) => onChange({ strength })}
          />
          <Toggle
            label={t('parallax.follow')}
            checked={parallax.follow}
            onChange={(follow) => onChange({ follow })}
          />
        </>
      )}
    </>
  );
}

function ColorField({ color, onChange }: { color: string; onChange: (color: string) => void }) {
  return (
    <div class="swatches" role="group" aria-label={t('background.colors')}>
      {SWATCHES.map((swatch) => (
        <button
          key={swatch}
          type="button"
          class="swatch"
          style={{ background: swatch }}
          aria-label={swatch}
          aria-pressed={swatch === color}
          onClick={() => onChange(swatch)}
        />
      ))}
      <label class="text-button">
        {t('background.customColor')}
        <input
          type="color"
          value={color}
          onInput={(event) => onChange(event.currentTarget.value)}
        />
      </label>
    </div>
  );
}

type ChangeImages = (change: (images: BackgroundImage[]) => BackgroundImage[]) => Promise<boolean>;

function ImageFields(props: {
  background: BackgroundSettings;
  onChange: (values: Partial<BackgroundSettings>) => Promise<boolean>;
  onImages: ChangeImages;
}) {
  const { background, onChange, onImages } = props;
  const images = imagesOf(background);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const thumbnails = useRef<HTMLDivElement>(null);
  useListMotion(
    thumbnails,
    images.map(({ id }) => id),
  );
  // Another tab may remove the selected image; then the first one is selected.
  const selected = images.find(({ id }) => id === selectedId) ?? images[0];
  const index = selected ? images.indexOf(selected) : -1;
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const request = useRef(0);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      // An upload still in flight belongs to a closed panel or another background now.
      request.current += 1;
    };
  }, []);

  const upload = async (file: File | undefined) => {
    if (!file) return;
    const token = ++request.current;
    const current = () => alive.current && token === request.current;
    setBusy(true);
    setError('');
    try {
      const { id, luminance, opacity } = await saveImage(file);
      if (!current()) {
        await removeImage(id).catch((cause: unknown) => console.error(cause));
        return;
      }
      const image: BackgroundImage = {
        id,
        luminance,
        opacity,
        fit: 'cover',
        position: { x: 50, y: 50 },
      };
      let kept: string[] = [];
      const saved = await onImages((list) => {
        // Another tab may have added images meanwhile; the limit still holds.
        const next = list.length < MAX_IMAGES ? [...list, image] : list;
        kept = next.map((item) => item.id);
        return next;
      });
      if (saved && kept.includes(id)) {
        if (current()) setSelectedId(id);
        // The setting is committed; remove any upload left behind by a tab.
        await pruneImages(kept).catch((cause: unknown) => console.error(cause));
      } else {
        await removeImage(id).catch((cause: unknown) => console.error(cause));
        if (current()) setError(t('image.notSaved'));
      }
    } catch (cause) {
      if (current()) setError(cause instanceof Error ? cause.message : t('image.notSaved'));
    } finally {
      if (current()) setBusy(false);
    }
  };

  const remove = async (id: string) => {
    setError('');
    setSelectedId(images[index + 1]?.id ?? images[index - 1]?.id ?? null);
    if (await onImages((list) => list.filter((item) => item.id !== id))) {
      await removeImage(id).catch((cause: unknown) => console.error(cause));
    } else {
      setError(t('image.notSaved'));
    }
  };

  const edit = (id: string, values: Partial<BackgroundImage>) =>
    onImages((list) => list.map((item) => (item.id === id ? { ...item, ...values } : item)));

  return (
    <>
      {images.length > 0 && (
        <div ref={thumbnails} class="thumbnails" role="group" aria-label={t('image.list')}>
          {images.map((image, n) => (
            <Thumbnail
              key={image.id}
              id={image.id}
              label={t('image.number', { n: n + 1, count: images.length })}
              pressed={image === selected}
              onClick={() => setSelectedId(image.id)}
            />
          ))}
        </div>
      )}
      <div class="field-row image-actions">
        {images.length < MAX_IMAGES && (
          <label class="button">
            {t(busy ? 'image.saving' : images.length ? 'image.add' : 'image.choose')}
            <input
              type="file"
              accept="image/*"
              class="visually-hidden"
              disabled={busy}
              onChange={(event) => {
                void upload(event.currentTarget.files?.[0]);
                event.currentTarget.value = '';
              }}
            />
          </label>
        )}
        {selected && (
          <button type="button" class="text-button" onClick={() => void remove(selected.id)}>
            {t('image.remove', { n: index + 1 })}
          </button>
        )}
      </div>
      {images.length >= MAX_IMAGES && <p class="hint">{t('image.limit', { count: MAX_IMAGES })}</p>}
      {error && (
        <p class="error" role="alert">
          {error}
        </p>
      )}
      {images.length > 1 && (
        <Choice
          label={t('image.rotate')}
          value={background.rotate}
          options={[
            { value: 'off', label: t('image.rotateOff') },
            { value: 'daily', label: t('image.rotateDaily') },
            { value: 'tab', label: t('image.rotateTab') },
          ]}
          onChange={(rotate) => onChange({ rotate })}
        />
      )}
      {selected && (
        <>
          <Choice
            label={images.length > 1 ? t('image.sizeOf', { n: index + 1 }) : t('image.size')}
            value={selected.fit}
            options={[
              { value: 'cover', label: t('image.fill') },
              { value: 'contain', label: t('image.fit') },
              { value: 'tile', label: t('image.tile') },
            ]}
            onChange={(fit) => edit(selected.id, { fit })}
          />
          {selected.fit === 'contain' && (
            <ColorField color={background.color} onChange={(color) => onChange({ color })} />
          )}
          <PositionField
            position={selected.position}
            onChange={({ position }) => edit(selected.id, { position })}
          />
          <label class="field field-row">
            <span>
              {t('image.overlay')}
              <small>{t('image.overlayHint')}</small>
            </span>
            <input
              type="range"
              min="0"
              max={MAX_VEIL}
              step="5"
              value={background.veil}
              onInput={(event) => onChange({ veil: event.currentTarget.valueAsNumber })}
            />
          </label>
        </>
      )}
    </>
  );
}

function Thumbnail(props: { id: string; label: string; pressed: boolean; onClick: () => void }) {
  const url = useBackgroundImage(props.id);
  return (
    <button
      type="button"
      class="thumbnail"
      data-key={props.id}
      aria-label={props.label}
      aria-pressed={props.pressed}
      style={url ? { backgroundImage: `url("${url}")` } : undefined}
      onClick={props.onClick}
    />
  );
}

function PositionField(props: {
  position: BackgroundSettings['position'];
  onChange: (values: Pick<BackgroundSettings, 'position'>) => void;
}) {
  return (
    <fieldset class="field field-row">
      <legend>{t('image.focus')}</legend>
      <div class="position-grid">
        {STOPS.flatMap((y) =>
          STOPS.map((x) => (
            <input
              key={`${x}-${y}`}
              type="radio"
              name="position"
              aria-label={t(`place.${ROWS[y]}-${COLUMNS[x]}`)}
              checked={props.position.x === x && props.position.y === y}
              onChange={() => props.onChange({ position: { x, y } })}
            />
          )),
        )}
      </div>
    </fieldset>
  );
}
