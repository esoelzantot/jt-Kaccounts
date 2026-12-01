'use client';

import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useData } from '@/components/providers/DataProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { Button, Field, IconButton, ui } from '@/components/ui';
import { formatMinutes } from '@/components/sla/SlaChip';
import { TAG_SLOTS, tagVar } from '@/lib/tags';
import type { ExtraField, ProblemType } from '@/types';
import { useSave } from './useSave';
import styles from './settings.module.css';

type Draft = Omit<ProblemType, 'id'> & { id?: string };

const EMPTY: Draft = { nameAr: '', nameEn: '', resolutionSlaMinutes: 1440, extraFields: [], isUrgent: false, active: true, order: 100, colorSlot: 1 };

function Editor({ initial, onDone }: { initial: Draft; onDone: () => void }) {
  const { t } = useI18n();
  const data = useData();
  const { busy, save } = useSave();
  const [d, setD] = useState<Draft>(initial);
  const setField = (i: number, patch: Partial<ExtraField>) =>
    setD({ ...d, extraFields: d.extraFields.map((f, j) => (j === i ? { ...f, ...patch } : f)) });

  return (
    <form
      className={`${styles.form} ${styles.editor}`}
      onSubmit={async (e) => {
        e.preventDefault();
        const res = await save('/api/admin/problem-types', d);
        if (res) {
          data.reload();
          onDone();
        }
      }}
    >
      <div className={styles.grid}>
        <Field label={t('settings.nameAr')}>
          <input className={ui.input} required value={d.nameAr} onChange={(e) => setD({ ...d, nameAr: e.target.value })} />
        </Field>
        <Field label={t('settings.nameEn')}>
          <input className={ui.input} required dir="ltr" value={d.nameEn} onChange={(e) => setD({ ...d, nameEn: e.target.value })} />
        </Field>
        <Field label={t('settings.resolutionSla')} hint={formatMinutes(d.resolutionSlaMinutes, t)}>
          <input className={ui.input} type="number" min={1} value={d.resolutionSlaMinutes} onChange={(e) => setD({ ...d, resolutionSlaMinutes: Number(e.target.value) })} />
        </Field>
        <Field label={t('settings.order')}>
          <input className={ui.input} type="number" min={0} value={d.order} onChange={(e) => setD({ ...d, order: Number(e.target.value) })} />
        </Field>
      </div>
      <Field label={t('settings.tagColor')}>
        <div className={styles.days} role="radiogroup">
          {TAG_SLOTS.map((slot) => (
            <button
              key={slot}
              type="button"
              role="radio"
              aria-checked={d.colorSlot === slot}
              aria-label={`${t('settings.tagColor')} ${slot}`}
              className={styles.swatch}
              style={{ background: tagVar(slot) }}
              onClick={() => setD({ ...d, colorSlot: slot })}
            />
          ))}
        </div>
      </Field>
      <div className={styles.rowActions} style={{ justifyContent: 'flex-start' }}>
        <label className={ui.checkbox}>
          <input type="checkbox" checked={d.isUrgent} onChange={(e) => setD({ ...d, isUrgent: e.target.checked })} /> {t('settings.urgent')}
        </label>
        <label className={ui.checkbox}>
          <input type="checkbox" checked={d.active} onChange={(e) => setD({ ...d, active: e.target.checked })} /> {t('settings.active')}
        </label>
      </div>
      <div className={styles.form}>
        <span className={ui.label}>{t('settings.extraFields')}</span>
        {d.extraFields.map((f, i) => (
          <div key={i} className={styles.fieldRow}>
            <input className={ui.input} dir="ltr" placeholder={t('settings.fieldKey')} aria-label={t('settings.fieldKey')} pattern="[a-zA-Z][a-zA-Z0-9_]*" required value={f.key} onChange={(e) => setField(i, { key: e.target.value })} />
            <input className={ui.input} placeholder={t('settings.labelAr')} aria-label={t('settings.labelAr')} required value={f.labelAr} onChange={(e) => setField(i, { labelAr: e.target.value })} />
            <input className={ui.input} dir="ltr" placeholder={t('settings.labelEn')} aria-label={t('settings.labelEn')} required value={f.labelEn} onChange={(e) => setField(i, { labelEn: e.target.value })} />
            <select className={ui.select} aria-label={t('settings.type')} value={f.type} onChange={(e) => setField(i, { type: e.target.value as ExtraField['type'] })}>
              <option value="text">{t('settings.text')}</option>
              <option value="number">{t('settings.number')}</option>
            </select>
            <label className={ui.checkbox}>
              <input type="checkbox" checked={f.required} onChange={(e) => setField(i, { required: e.target.checked })} /> {t('settings.required')}
            </label>
            <IconButton label={t('form.remove')} onClick={() => setD({ ...d, extraFields: d.extraFields.filter((_, j) => j !== i) })}>
              <Trash2 size={17} />
            </IconButton>
          </div>
        ))}
        {d.extraFields.length < 5 ? (
          <Button size="small" onClick={() => setD({ ...d, extraFields: [...d.extraFields, { key: '', labelAr: '', labelEn: '', type: 'text', required: false }] })} style={{ justifySelf: 'start' }}>
            <Plus size={16} aria-hidden /> {t('settings.addField')}
          </Button>
        ) : null}
      </div>
      <div className={styles.actions}>
        <Button variant="ghost" onClick={onDone}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" variant="primary" disabled={busy}>
          {t('settings.save')}
        </Button>
      </div>
    </form>
  );
}

export function ProblemTypesSettings() {
  const { t, locale } = useI18n();
  const data = useData();
  const [editing, setEditing] = useState<string | null>(null);

  return (
    <section className={`${ui.card} ${ui.cardPad} ${styles.form}`}>
      <div className={styles.actions} style={{ justifyContent: 'space-between' }}>
        <h2>{t('settings.problemTypes')}</h2>
        <Button size="small" variant="primary" onClick={() => setEditing('new')}>
          <Plus size={16} aria-hidden /> {t('settings.add')}
        </Button>
      </div>
      {editing === 'new' ? <Editor initial={EMPTY} onDone={() => setEditing(null)} /> : null}
      <ul className={styles.list}>
        {data.problemTypes.map((p) => (
          <li key={p.id} className={styles.row}>
            <div className={styles.rowMain}>
              <strong className={styles.tagTitle}>
                <span className={styles.dot} style={{ background: tagVar(p.colorSlot) }} aria-hidden />
                {locale === 'ar' ? p.nameAr : p.nameEn}
              </strong>
              <span className={styles.rowMeta}>
                <span>{t('settings.resolutionSla')}: {formatMinutes(p.resolutionSlaMinutes, t)}</span>
                {p.isUrgent ? <span className={`${ui.badge} ${ui.urgent}`}>{t('settings.urgent')}</span> : null}
                {!p.active ? <span className={styles.pill}>{t('settings.inactive')}</span> : null}
                {p.extraFields.map((f) => (
                  <span key={f.key} className={styles.pill}>
                    {locale === 'ar' ? f.labelAr : f.labelEn}
                    {f.required ? ' *' : ''}
                  </span>
                ))}
              </span>
            </div>
            <div className={styles.rowActions}>
              <Button size="small" onClick={() => setEditing(editing === p.id ? null : p.id)}>
                {t('settings.edit')}
              </Button>
            </div>
            {editing === p.id ? <Editor initial={p} onDone={() => setEditing(null)} /> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
