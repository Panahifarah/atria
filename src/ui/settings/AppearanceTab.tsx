import { useEffect, useId, useRef, useState } from 'preact/hooks';
import { LANGUAGE_SETTINGS, nativeName, t } from '../../core/i18n.ts';
import { pruneImages, removeImage, saveImage } from '../../core/image.ts';
import { imagesOf, withImages } from '../../core/backgrounds.ts';
import {
  createPaletteFile,
  MAX_CUSTOM_PALETTES,
  PALETTE_FILE_LIMIT,
  PaletteError,
  parsePaletteFile,
  type BuiltinPalette,
  type CustomPalette,
  type PaletteColors,
} from '../../core/palettes.ts';
import {
  ACCENTS,
  FONT_MODES,
  isFontFamily,
  MAX_IMAGES,
  MAX_VEIL,
  PALETTES,
  type BackgroundImage,
  type BackgroundSettings,
  type FontSettings,
  type Settings,
} from '../../core/settings.ts';
import { useBackgroundImage, type ChangeSettings } from '../hooks.ts';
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
        <PaletteField settings={settings} onChange={onChange} />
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
        {kind === 'color' && (
          <ColorField color={background.color} onChange={(color) => setBackground({ color })} />
        )}
        {kind === 'image' && (
          <ImageFields background={background} onChange={setBackground} onImages={setImages} />
        )}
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
        <FontField
          font={settings.font}
          onChange={(font) => onChange((current) => ({ ...current, font }))}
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

interface LocalFontData {
  family: string;
}

const queryLocalFonts = (): (() => Promise<LocalFontData[]>) | undefined =>
  (window as Window & { queryLocalFonts?: () => Promise<LocalFontData[]> }).queryLocalFonts;

function FontField(props: {
  font: FontSettings;
  onChange: (font: FontSettings) => Promise<boolean>;
}) {
  const { font, onChange } = props;
  const listId = useId();
  const [localDraft, setLocalDraft] = useState(false);
  const [family, setFamily] = useState(font.family);
  const [installed, setInstalled] = useState<string[] | null>(null);
  const [error, setError] = useState('');
  const mode = localDraft ? 'local' : font.mode;
  const syncedMode = useRef(font.mode);
  useEffect(() => {
    setFamily(font.family);
  }, [font.family]);
  useEffect(() => {
    if (syncedMode.current === font.mode) return;
    syncedMode.current = font.mode;
    setLocalDraft(false);
  }, [font.mode]);

  const applyFamily = (raw: string) => {
    setFamily(raw);
    setError('');
    const trimmed = raw.trim();
    if (!trimmed) return;
    if (!isFontFamily(trimmed)) {
      setError(t('font.invalid'));
      return;
    }
    setLocalDraft(false);
    void onChange({ mode: 'local', family: trimmed });
  };

  const loadLocalFonts = async () => {
    const query = queryLocalFonts();
    if (!query) return;
    setError('');
    try {
      const fonts = await query();
      const families = [...new Set(fonts.map((item) => item.family).filter(isFontFamily))].sort(
        (a, b) => a.localeCompare(b),
      );
      setInstalled(families);
    } catch {
      setError(t('font.declined'));
    }
  };

  return (
    <>
      <Choice
        label={t('font')}
        value={mode}
        options={FONT_MODES.map((value) => ({ value, label: t(`font.${value}`) }))}
        onChange={(next) => {
          setError('');
          if (next === 'local') {
            if (isFontFamily(family)) {
              setLocalDraft(false);
              void onChange({ mode: 'local', family: family.trim() });
            } else {
              setLocalDraft(true);
            }
          } else {
            setLocalDraft(false);
            void onChange({ mode: next, family: font.family });
          }
        }}
      />
      {mode === 'local' && (
        <>
          <label class="field">
            <span>{t('font.family')}</span>
            <input
              type="text"
              list={installed?.length ? listId : undefined}
              placeholder={t('font.placeholder')}
              value={family}
              aria-invalid={error ? 'true' : undefined}
              onInput={(event) => applyFamily(event.currentTarget.value)}
            />
            <small>{t('font.hint')}</small>
          </label>
          {installed && installed.length > 0 && (
            <>
              <datalist id={listId}>
                {installed.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
              <Select
                label={t('font.installed')}
                value={installed.includes(family.trim()) ? family.trim() : ''}
                options={[
                  { value: '', label: t('font.choose') },
                  ...installed.map((name) => ({ value: name, label: name })),
                ]}
                onChange={(selected) => {
                  if (selected) applyFamily(selected);
                }}
              />
            </>
          )}
          {queryLocalFonts() && !installed && (
            <button type="button" class="button" onClick={() => void loadLocalFonts()}>
              {t('font.loadLocal')}
            </button>
          )}
          {error && (
            <p class="error" role="alert">
              {error}
            </p>
          )}
        </>
      )}
    </>
  );
}

function PaletteField({ settings, onChange }: Props) {
  const [error, setError] = useState('');
  const activeCustom = settings.customPalettes.find(({ id }) => id === settings.palette);
  const options = [
    ...PALETTES.map((value) => ({ value, label: t(`palette.${value}`) })),
    ...settings.customPalettes.map(({ id, name }) => ({ value: id, label: name })),
  ];

  const importFile = async (file: File) => {
    setError('');
    try {
      if (file.size > PALETTE_FILE_LIMIT) throw new PaletteError(t('palette.tooLarge'));
      const imported = parsePaletteFile(await file.text());
      const exists = settings.customPalettes.some(({ id }) => id === imported.id);
      if (!exists && settings.customPalettes.length >= MAX_CUSTOM_PALETTES) {
        throw new PaletteError(t('palette.limit', { max: MAX_CUSTOM_PALETTES }));
      }
      await onChange((current) => {
        const already = current.customPalettes.some(({ id }) => id === imported.id);
        const customPalettes = already
          ? current.customPalettes.map((item) => (item.id === imported.id ? imported : item))
          : [...current.customPalettes, imported];
        return { ...current, customPalettes, palette: imported.id };
      });
    } catch (cause) {
      if (!(cause instanceof PaletteError)) console.error(cause);
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const exportActive = () => {
    setError('');
    const palette =
      activeCustom ??
      readBuiltinPalette(
        settings.palette as BuiltinPalette,
        t(`palette.${settings.palette as BuiltinPalette}`),
      );
    if (!palette) {
      setError(t('palette.exportFailed'));
      return;
    }
    const url = URL.createObjectURL(createPaletteFile(palette));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${palette.id}.atria-palette.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };

  const removeActive = () => {
    if (!activeCustom) return;
    setError('');
    void onChange((current) => ({
      ...current,
      palette: 'default',
      customPalettes: current.customPalettes.filter(({ id }) => id !== activeCustom.id),
    }));
  };

  return (
    <>
      <Select
        label={t('palette')}
        value={settings.palette}
        options={options}
        onChange={(palette) => {
          setError('');
          void onChange((current) => ({ ...current, palette }));
        }}
      />
      <div class="actions">
        <label class="button">
          {t('palette.import')}
          <input
            type="file"
            accept=".json,application/json"
            class="visually-hidden"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (file) void importFile(file);
            }}
          />
        </label>
        <button type="button" class="button" onClick={exportActive}>
          {t('palette.export')}
        </button>
        {activeCustom && (
          <button type="button" class="button button-danger" onClick={removeActive}>
            {t('palette.remove')}
          </button>
        )}
      </div>
      {error && (
        <p class="error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}

/** Reads a built-in palette's tokens from the loaded stylesheet so Export has no duplicate colors. */
function readBuiltinPalette(id: BuiltinPalette, name: string): CustomPalette | null {
  type Rule = {
    palette: string | null;
    scheme: string | null;
    ground: string | null;
    phase: string | null;
    vars: Record<string, string>;
  };
  const rules: Rule[] = [];
  const attr = (selector: string, key: string) =>
    new RegExp(`\\[data-${key}=['"]?([\\w-]+)['"]?\\]`).exec(selector)?.[1] ?? null;
  for (const sheet of document.styleSheets) {
    let list: CSSRuleList;
    try {
      list = sheet.cssRules;
    } catch {
      continue;
    }
    for (const rule of list) {
      if (!(rule instanceof CSSStyleRule) || !rule.selectorText.startsWith(':root')) continue;
      const vars: Record<string, string> = {};
      for (const prop of rule.style) {
        if (!prop.startsWith('--')) continue;
        const val = rule.style.getPropertyValue(prop).trim().toLowerCase();
        if (/^#[0-9a-f]{6}$/.test(val)) vars[prop] = val;
      }
      if (!Object.keys(vars).length) continue;
      rules.push({
        palette: attr(rule.selectorText, 'palette'),
        scheme: attr(rule.selectorText, 'scheme'),
        ground: attr(rule.selectorText, 'ground'),
        phase: attr(rule.selectorText, 'phase'),
        vars,
      });
    }
  }
  const collect = (scheme: 'light' | 'dark'): PaletteColors | null => {
    const merge = (phase: string | null, forGround = false) => {
      const out: Record<string, string> = {};
      const palettes = id === 'default' ? [null] : [null, id];
      for (const targetPalette of palettes) {
        for (const rule of rules) {
          if (rule.palette !== targetPalette) continue;
          if (forGround) {
            if (rule.scheme || rule.phase) continue;
            if (scheme === 'light' && rule.ground) continue;
            if (scheme === 'dark' && rule.ground !== null && rule.ground !== 'dark') continue;
          } else {
            if (rule.ground) continue;
            if (scheme === 'light' && rule.scheme) continue;
            if (scheme === 'dark' && rule.scheme !== null && rule.scheme !== 'dark') continue;
            if (rule.phase !== null && rule.phase !== phase) continue;
          }
          Object.assign(out, rule.vars);
        }
      }
      return out;
    };
    const base = merge(null);
    const ground = merge(null, true);
    const sky = (phase: 'day' | 'dawn' | 'dusk' | 'night'): [string, string] | null => {
      const m = merge(phase === 'day' ? null : phase);
      return m['--sky-high'] && m['--sky-low'] ? [m['--sky-high'], m['--sky-low']] : null;
    };
    const day = sky('day');
    const dawn = sky('dawn');
    const dusk = sky('dusk');
    const night = sky('night');
    if (
      !base['--ink'] ||
      !base['--ink-soft'] ||
      !base['--surface'] ||
      !base['--surface-sunk'] ||
      !base['--line'] ||
      !base['--on-accent'] ||
      !ground['--ground-ink'] ||
      !ground['--ground-ink-soft'] ||
      !ground['--ground-on-accent'] ||
      !base['--wall-top'] ||
      !base['--wall-right'] ||
      !base['--wall-bottom'] ||
      !base['--wall-left'] ||
      !day ||
      !dawn ||
      !dusk ||
      !night
    ) {
      return null;
    }
    return {
      ink: base['--ink'],
      inkSoft: base['--ink-soft'],
      surface: base['--surface'],
      surfaceSunk: base['--surface-sunk'],
      line: base['--line'],
      onAccent: base['--on-accent'],
      groundInk: ground['--ground-ink'],
      groundInkSoft: ground['--ground-ink-soft'],
      groundOnAccent: ground['--ground-on-accent'],
      walls: {
        top: base['--wall-top'],
        right: base['--wall-right'],
        bottom: base['--wall-bottom'],
        left: base['--wall-left'],
      },
      sky: { day, dawn, dusk, night },
    };
  };
  const light = collect('light');
  const dark = collect('dark');
  return light && dark ? { id: `${id}-custom`, name, light, dark } : null;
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
        <div class="thumbnails" role="group" aria-label={t('image.list')}>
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
