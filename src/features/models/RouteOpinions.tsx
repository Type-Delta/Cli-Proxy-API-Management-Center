import { useTranslation } from 'react-i18next';
import { ModelStatusIcon } from './ModelStatusIcon';
import {
  groupOpinions,
  opinionLabel,
  summarizeNames,
  type ChannelRoute,
} from './modelsWorkbenchModel';
import styles from './ModelsPage.module.scss';

/** What each credential of a channel makes of a model; the same answers stand together. */
export function RouteOpinions({ route }: { route: ChannelRoute }) {
  const { t } = useTranslation();
  return (
    <div className={styles.opinions}>
      <strong className={styles.opinionsTitle}>{route.publicId}</strong>
      {route.kind === 'mixed' && <span>{t('models.credentials_disagree')}</span>}
      <ul>
        {groupOpinions(route.opinions).map(({ opinion, names }) => (
          <li key={`${opinion.credential.id}-${opinion.kind}`}>
            <ModelStatusIcon kind={opinion.kind} />
            <div>
              <strong>{opinionLabel(t, opinion)}</strong>
              <span>{summarizeNames(t, names)}</span>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
