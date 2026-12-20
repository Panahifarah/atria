import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import {
  BACKUP_LIMIT,
  BackupError,
  createBackup,
  parseBackup,
  restoreBackup,
  type Backup,
} from '../../backup.ts';
import { listNames, locale, t } from '../../core/i18n.ts';
import type { PluginManifest } from '../../plugin-api/types.ts';
import { localizeManifest } from '../../plugins/manifest.ts';
import { readBundled } from '../../plugins/sources.ts';
import { Section } from './fields.tsx';

const nameOf = ({ manifest }: { manifest: PluginManifest }) => localizeManifest(manifest).name;

export function BackupTab({ onRestoreFocus }: { onRestoreFocus: () => void }) {
  const [backup, setBackup] = useState<Backup | null>(null);
  const [restored, setRestored] = useState<Backup | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const wasReviewing = useRef(false);
  useLayoutEffect(() => {
    if (backup) {
      wasReviewing.current = true;
    } else if (wasReviewing.current) {
      wasReviewing.current = false;
      onRestoreFocus();
    }
  }, [backup, onRestoreFocus]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (cause) {
      if (!(cause instanceof BackupError)) console.error(cause);
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  const download = async () => {
    const url = URL.createObjectURL(await createBackup());
    const link = document.createElement('a');
    link.href = url;
    link.download = `atria-backup-${new Date().toLocaleDateString('sv')}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };

  const open = async (file: File) => {
    setRestored(null);
    if (file.size > BACKUP_LIMIT) throw new BackupError(t('backup.tooLarge'));
    setBackup(parseBackup(await file.text(), await readBundled()));
  };

  const problem = error && (
    <p class="error" role="alert">
      {error}
    </p>
  );

  return (
    <>
      {backup ? (
        <BackupReview
          backup={backup}
          busy={busy}
          onRestore={() =>
            run(async () => {
              await restoreBackup(backup);
              setRestored(backup);
              setBackup(null);
            })
          }
          onCancel={() => {
            setError('');
            setBackup(null);
          }}
        >
          {problem}
        </BackupReview>
      ) : (
        <>
          <Section title={t('backup.save')}>
            <p>{t('backup.saveHint')}</p>
            <button type="button" class="button" disabled={busy} onClick={() => run(download)}>
              {t('backup.download')}
            </button>
          </Section>
          <Section title={t('backup.restore')}>
            <p>{t('backup.restoreHint')}</p>
            <label class="button">
              {t('backup.choose')}
              <input
                type="file"
                accept=".json,application/json"
                class="visually-hidden"
                disabled={busy}
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = '';
                  if (file) void run(() => open(file));
                }}
              />
            </label>
            {problem}
          </Section>
        </>
      )}
      <div key="backup-status" role="status">
        {restored && <RestoreResult backup={restored} />}
      </div>
    </>
  );
}

function BackupReview(props: {
  backup: Backup;
  busy: boolean;
  onRestore: () => void;
  onCancel: () => void;
  children: ComponentChildren;
}) {
  const { backup, busy } = props;
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => heading.current?.focus(), []);
  const names = backup.plugins.map(nameOf);
  const unchecked = backup.plugins.filter(({ code }) => code !== null);
  return (
    <section class="section review">
      <h3 ref={heading} tabIndex={-1}>
        {t('backup.confirm')}
      </h3>
      {backup.created && (
        <p>
          {t('backup.date', {
            date: backup.created.toLocaleDateString(locale().language, { dateStyle: 'long' }),
          })}
        </p>
      )}
      <ul class="permissions">
        <li>{t('settings')}</li>
        {backup.image && <li>{t('backup.image')}</li>}
        {names.length > 0 && <li>{t('backup.plugins', { names: listNames(names) })}</li>}
      </ul>
      {unchecked.length > 0 && (
        <p class="hint">{t('backup.unchecked', { names: listNames(unchecked.map(nameOf)) })}</p>
      )}
      <Skipped names={backup.skipped} />
      <p>
        <strong>{t('backup.replaces')}</strong>
      </p>
      {props.children}
      <div class="actions">
        <button
          type="button"
          class="button button-danger"
          disabled={busy}
          onClick={props.onRestore}
        >
          {t(busy ? 'backup.restoring' : 'backup.replace')}
        </button>
        <button type="button" class="text-button" disabled={busy} onClick={props.onCancel}>
          {t('cancel')}
        </button>
      </div>
    </section>
  );
}

function RestoreResult({ backup }: { backup: Backup }) {
  const waiting = backup.plugins
    .filter(({ enabled, manifest }) => enabled && manifest.permissions.length)
    .map(nameOf);
  return (
    <>
      <p>{t('backup.restored')}</p>
      {waiting.length > 0 && <p>{t('backup.waiting', { names: listNames(waiting) })}</p>}
    </>
  );
}

function Skipped({ names }: { names: string[] }) {
  if (!names.length) return null;
  return <p class="hint">{t('backup.skipped', { names: listNames(names) })}</p>;
}
