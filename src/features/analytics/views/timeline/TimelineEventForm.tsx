import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Select } from '@/components/ui/Select';
import { timelineApi } from '@/services/api/timeline';
import { TIMELINE_CLASSES, type TimelineEvent, type TimelineKind } from '@/types/timeline';
import { TIMELINE_CLASS_META } from '../../timeline/eventClasses';
import { kindLabel } from '../../timeline/eventText';
import {
  DETAILS_LIMIT,
  TITLE_LIMIT,
  emptyTimelineForm,
  readTimelineForm,
  timelineFormFrom,
  type TimelineForm,
  type TimelineFormErrors,
  type TimelineFormField,
} from './timelineForm';
import styles from './Timeline.module.scss';

/** Adds an event by hand, or edits one that was. */
export function TimelineEventForm({
  open,
  event,
  kinds,
  onClose,
  onSaved,
}: {
  open: boolean;
  event: TimelineEvent | null;
  kinds: TimelineKind[];
  onClose: () => void;
  onSaved: (event: TimelineEvent) => void;
}) {
  const { t } = useTranslation();
  const [saving, setSaving] = useState(false);
  const formId = useId();
  return (
    <Modal
      open={open}
      onClose={onClose}
      closeDisabled={saving}
      width={600}
      title={t(event ? 'analytics.timeline.form.edit_title' : 'analytics.timeline.form.add_title')}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={formId} loading={saving}>
            {t(event ? 'common.save' : 'analytics.timeline.add_event')}
          </Button>
        </>
      }
    >
      <Fields
        key={event?.id ?? 'new'}
        id={formId}
        event={event}
        kinds={kinds}
        saving={saving}
        setSaving={setSaving}
        onSaved={onSaved}
      />
    </Modal>
  );
}

function Fields({
  id,
  event,
  kinds,
  saving,
  setSaving,
  onSaved,
}: {
  id: string;
  event: TimelineEvent | null;
  kinds: TimelineKind[];
  saving: boolean;
  setSaving: (saving: boolean) => void;
  onSaved: (event: TimelineEvent) => void;
}) {
  const { t } = useTranslation();
  const manual = TIMELINE_CLASSES.flatMap((name) =>
    kinds.filter((item) => item.class === name && item.manual)
  );
  const [form, setForm] = useState<TimelineForm>(() =>
    event
      ? timelineFormFrom(event)
      : emptyTimelineForm(
          (manual.find((item) => item.kind === 'other.note') ?? manual[0])?.kind ?? ''
        )
  );
  const [errors, setErrors] = useState<TimelineFormErrors>({});
  const [failure, setFailure] = useState('');
  const detailsId = useId();

  const set = (name: TimelineFormField, value: string) => {
    setForm((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: undefined }));
  };
  const error = (name: TimelineFormField) =>
    errors[name] &&
    t(`analytics.timeline.form.errors.${errors[name]}`, {
      count: name === 'details' ? DETAILS_LIMIT : TITLE_LIMIT,
    });
  const field = (name: TimelineFormField) => ({
    label: t(`analytics.timeline.form.${name}`),
    value: form[name],
    error: error(name),
    onChange: (change: { target: { value: string } }) => set(name, change.target.value),
  });

  const save = async () => {
    const result = readTimelineForm(form, event ?? undefined);
    if ('errors' in result) {
      setErrors(result.errors);
      return;
    }
    setSaving(true);
    setFailure('');
    try {
      onSaved(
        event
          ? await timelineApi.update(event.id, result.input)
          : await timelineApi.create(result.input)
      );
    } catch (caught) {
      setFailure(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      id={id}
      className={styles.form}
      noValidate
      onSubmit={(submit) => {
        submit.preventDefault();
        if (!saving) void save();
      }}
    >
      <Input {...field('title')} placeholder={t('analytics.timeline.form.title_example')} />
      <div className={styles.formPair}>
        <div className="form-group">
          <label id={`${id}-kind`}>{t('analytics.timeline.form.kind')}</label>
          <Select
            value={form.kind}
            onChange={(value) => set('kind', value)}
            ariaLabelledBy={`${id}-kind`}
            dropdownMinWidth={280}
            options={manual.map(({ kind, class: name }) => {
              const { Icon, token } = TIMELINE_CLASS_META[name];
              return {
                value: kind,
                label: kindLabel(t, kind),
                badge: t(`analytics.timeline.classes.${name}`),
                icon: <Icon size={15} style={{ color: `var(${token})` }} />,
              };
            })}
          />
          {errors.kind && <div className="error-box">{error('kind')}</div>}
        </div>
        <div className="form-group">
          <label>{t('analytics.timeline.severity')}</label>
          <SegmentedControl
            value={form.severity}
            onChange={(value) => set('severity', value)}
            ariaLabel={t('analytics.timeline.severity')}
            options={(['info', 'warning', 'critical'] as const).map((value) => ({
              value,
              label: t(`analytics.timeline.severities.${value}`),
            }))}
          />
        </div>
      </div>
      <div className={styles.formPair}>
        <Input {...field('date')} type="date" />
        <Input
          {...field('time')}
          type="time"
          keepHintVisible
          hint={t('analytics.timeline.form.time_hint')}
        />
      </div>
      <div className="form-group">
        <label>{t('analytics.timeline.form.ending')}</label>
        <SegmentedControl
          value={form.ending}
          onChange={(value) => {
            set('ending', value);
            if (value === 'end' && !form.endDate) set('endDate', form.date);
          }}
          ariaLabel={t('analytics.timeline.form.ending')}
          options={(['point', 'end', 'ongoing'] as const).map((value) => ({
            value,
            label: t(`analytics.timeline.form.endings.${value}`),
          }))}
        />
      </div>
      {form.ending === 'end' && (
        <div className={styles.formPair}>
          <Input {...field('endDate')} type="date" min={form.date} />
          <Input {...field('endTime')} type="time" />
        </div>
      )}
      <div className={styles.formPair}>
        <Input {...field('models')} placeholder="gpt-6, claude-opus-5" />
        <Input {...field('providers')} placeholder="codex, claude" />
      </div>
      <div className={styles.formPair}>
        <Input {...field('linkUrl')} type="url" inputMode="url" placeholder="https://" />
        <Input {...field('linkLabel')} />
      </div>
      <div className="form-group">
        <label htmlFor={detailsId}>{t('analytics.timeline.form.details')}</label>
        <textarea
          id={detailsId}
          rows={4}
          value={form.details}
          aria-invalid={Boolean(errors.details)}
          onChange={(change) => set('details', change.target.value)}
        />
        {errors.details && <div className="error-box">{error('details')}</div>}
      </div>
      {failure && (
        <div className="error-box" role="alert">
          {t('analytics.timeline.form.save_failed', { message: failure })}
        </div>
      )}
    </form>
  );
}
