import { useEffect, useRef, useState } from 'preact/hooks';
import { LANGUAGE_SETTINGS, nativeName, t } from '../../core/i18n.ts';
import { pruneImages, removeImage, saveImage } from '../../core/image.ts';
import { MAX_VEIL, type BackgroundSettings, type Settings } from '../../core/settings.ts';
import type { ChangeSettings } from '../hooks.ts';
import { Choice, Section, Select, Toggle } from './fields.tsx';

const SWATCHES = ['#e8e4ee', '#a9c3d9', '#2e4a66', '#2a5448', '#7a3b4a', '#2a2540', '#000000'];
const STOPS = [0, 50, 100] as const;
const COLUMNS = { 0: 'left', 50: 'center', 100: 'right' } as const;
const ROWS = { 0: 'top', 50: 'middle', 100: 'bottom' } as const;

interface Props {
  settings: Settings;
  onChange: ChangeSettings;
}

export function AppearanceTab({ settings, onChange }: Props) {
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
        {kind === 'color' && (
          <ColorField color={background.color} onChange={(color) => setBackground({ color })} />
        )}
        {kind === 'image' && <ImageFields background={background} onChange={setBackground} />}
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

function ImageFields(props: {
  background: BackgroundSettings;
  onChange: (values: Partial<BackgroundSettings>) => Promise<boolean>;
}) {
  const { background, onChange } = props;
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
      const saved = await onChange({
        kind: 'image',
        imageId: id,
        imageLuminance: luminance,
        imageOpacity: opacity,
      });
      if (saved) {
        // The setting is committed; remove the old image and any upload left behind by a tab.
        await pruneImages(id).catch((cause: unknown) => console.error(cause));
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

  return (
    <>
      <label class="button">
        {t(busy ? 'image.saving' : background.imageId ? 'image.replace' : 'image.choose')}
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
      {error && (
        <p class="error" role="alert">
          {error}
        </p>
      )}
      {background.imageId && (
        <>
          <Choice
            label={t('image.size')}
            value={background.fit}
            options={[
              { value: 'cover', label: t('image.fill') },
              { value: 'contain', label: t('image.fit') },
              { value: 'tile', label: t('image.tile') },
            ]}
            onChange={(fit) => onChange({ fit })}
          />
          {background.fit === 'contain' && (
            <ColorField color={background.color} onChange={(color) => onChange({ color })} />
          )}
          <PositionField position={background.position} onChange={onChange} />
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
