import { useEffect, useRef, useState } from 'preact/hooks';
import { ENGINE_IDS, ENGINES, isSearchTemplate, type EngineId } from '../../core/engines.ts';
import { t } from '../../core/i18n.ts';
import type { Settings } from '../../core/settings.ts';
import type { ChangeSettings } from '../hooks.ts';
import { Section, Select, Toggle } from './fields.tsx';

const labelOf = (id: EngineId) =>
  ENGINES[id].name ?? t(id === 'browser' ? 'search.engineDefault' : 'search.engineCustom');

export function SearchTab(props: { search: Settings['search']; onChange: ChangeSettings }) {
  const { search } = props;
  // "Custom" is only saved once its address works, so the choice is kept here until then.
  const [engine, setEngine] = useState<EngineId>(search.engine);
  const [customUrl, setCustomUrl] = useState(search.customUrl);
  // Follow stored values from other tabs, but only when they actually change after mount. A mount
  // effect would replay the initial props and could wipe a fast choice made before it flushed.
  const synced = useRef({ engine: search.engine, customUrl: search.customUrl });
  useEffect(() => {
    if (synced.current.engine !== search.engine) {
      synced.current.engine = search.engine;
      setEngine(search.engine);
    }
    if (synced.current.customUrl !== search.customUrl) {
      synced.current.customUrl = search.customUrl;
      setCustomUrl(search.customUrl);
    }
  }, [search.engine, search.customUrl]);
  const [showError, setShowError] = useState(false);
  const isValid = isSearchTemplate(customUrl);

  const change = (values: Partial<Settings['search']>) =>
    props.onChange((current) => ({ ...current, search: { ...current.search, ...values } }));

  return (
    <Section title={t('tab.search')}>
      {globalThis.STORE_EDITION ? (
        <p class="hint">{t('search.usesDefault')}</p>
      ) : (
        <Select
          label={t('search.engine')}
          value={engine}
          options={ENGINE_IDS.map((id) => ({ value: id, label: labelOf(id) }))}
          onChange={(next) => {
            setEngine(next);
            if (next !== 'custom' || isValid) change({ engine: next });
          }}
        />
      )}
      {!globalThis.STORE_EDITION && engine === 'custom' && (
        <label class="field">
          <span>
            {t('search.address')}
            <small>{t('search.addressHint')}</small>
          </span>
          <input
            type="url"
            dir="ltr"
            value={customUrl}
            placeholder="https://example.com/search?q=%s"
            aria-invalid={showError && !isValid}
            onInput={(event) => {
              const { value } = event.currentTarget;
              setCustomUrl(value);
              if (isSearchTemplate(value)) change({ engine: 'custom', customUrl: value });
            }}
            onBlur={() => setShowError(true)}
          />
          {showError && !isValid && (
            <p class="error" role="alert">
              {t('search.addressInvalid')}
            </p>
          )}
        </label>
      )}
      <Toggle
        label={t('search.newTab')}
        hint={t('search.newTabHint')}
        checked={search.newTab}
        onChange={(newTab) => change({ newTab })}
      />
    </Section>
  );
}
