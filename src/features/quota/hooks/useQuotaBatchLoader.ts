/**
 * 混合提供商批量额度加载（原 useQuotaLoader 的跨分区泛化）。
 *
 * 保留的三道守卫与旧实现逐一对应：
 * - loadingRef：并发批量加载去重；
 * - requestIdRef：被超越的响应直接丢弃；
 * - cacheGeneration：断线重连后过期请求不得写入新会话缓存。
 * 提交按 provider 分组进行 —— 快的提供商先落地，不等慢的。
 */

import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { captureQuotaCacheGeneration, commitIfQuotaCacheCurrent, useQuotaStore } from '@/stores';
import { getStatusFromError } from '@/utils/quota';
import { getQuotaCacheKey } from '@/utils/quota/identity';
import type { QuotaFileEntry } from '../logic';
import { QUOTA_ADAPTERS, getQuotaSetter, type QuotaCardState } from '../providers';
import { enrichQuotaInBackground } from '../quotaEnrichment';
import type { QuotaFetchOptions, QuotaProviderType } from '../providers/types';

type BatchFetchResult = {
  name: string;
  cacheKey: string;
} & ({ status: 'success'; data: unknown } | { status: 'error'; errorState: QuotaCardState });

export type QuotaBatchLoadOptions = QuotaFetchOptions & {
  /** Set to false for partial/targeted loads (e.g. Devin auto-load) so they do not postpone full refreshes. */
  recordFullRefresh?: boolean;
};

let nextBatchSeq = 0;
const latestFileBatchSeq = new Map<string, number>();

export function useQuotaBatchLoader() {
  const { t } = useTranslation();
  const [batchLoading, setBatchLoading] = useState(false);
  const lastLoadedAt = useQuotaStore((state) => state.lastLoadedAt);
  const loadingRef = useRef(false);
  const requestIdRef = useRef(0);

  const loadQuota = useCallback(
    async (targets: QuotaFileEntry[], options?: QuotaBatchLoadOptions) => {
      if (loadingRef.current) return;
      if (targets.length === 0) return;
      loadingRef.current = true;
      const requestId = ++requestIdRef.current;
      const batchSeq = ++nextBatchSeq;
      const cacheGeneration = captureQuotaCacheGeneration();
      const seqKey = (cacheKey: string) => `${cacheGeneration.cacheGeneration}:${cacheKey}`;
      targets.forEach(({ file }) => {
        latestFileBatchSeq.set(seqKey(getQuotaCacheKey(file)), batchSeq);
      });
      setBatchLoading(true);

      try {
        const groups = new Map<QuotaProviderType, QuotaFileEntry[]>();
        targets.forEach((entry) => {
          const group = groups.get(entry.type) ?? [];
          group.push(entry);
          groups.set(entry.type, group);
        });

        await Promise.all(
          Array.from(groups.entries()).map(async ([type, entries]) => {
            const adapter = QUOTA_ADAPTERS[type];
            const setQuota = getQuotaSetter(adapter);

            commitIfQuotaCacheCurrent(cacheGeneration, () => {
              setQuota((prev) => {
                const nextState = { ...prev };
                entries.forEach(({ file }) => {
                  nextState[getQuotaCacheKey(file)] = adapter.buildLoadingState();
                });
                return nextState;
              });
            });

            const results = await Promise.all(
              entries.map(async ({ file }): Promise<BatchFetchResult> => {
                const cacheKey = getQuotaCacheKey(file);
                try {
                  const data = await adapter.fetchQuota(file, t, options);
                  return { name: file.name, cacheKey, status: 'success', data };
                } catch (err: unknown) {
                  const message = err instanceof Error ? err.message : t('common.unknown_error');
                  return {
                    name: file.name,
                    cacheKey,
                    status: 'error',
                    errorState: adapter.buildErrorState(message, getStatusFromError(err), err),
                  };
                }
              })
            );

            if (requestId !== requestIdRef.current) return;

            const committedStates = new Map<string, QuotaCardState>();
            setQuota((prev) => {
              const nextState = { ...prev };
              results.forEach((result) => {
                if (latestFileBatchSeq.get(seqKey(result.cacheKey)) !== batchSeq) return;
                commitIfQuotaCacheCurrent(
                  cacheGeneration,
                  () => {
                    nextState[result.cacheKey] =
                      result.status === 'success'
                        ? adapter.buildSuccessState(result.data)
                        : result.errorState;
                    committedStates.set(result.cacheKey, nextState[result.cacheKey]);
                  },
                  result.name
                );
              });
              return nextState;
            });
            results.forEach((result, index) => {
              const state = committedStates.get(result.cacheKey);
              if (result.status === 'success' && state) {
                void enrichQuotaInBackground(adapter, entries[index].file, result.data, state, t);
              }
            });
          })
        );
      } finally {
        if (requestId === requestIdRef.current) {
          setBatchLoading(false);
          loadingRef.current = false;
          if (
            options?.recordFullRefresh !== false &&
            cacheGeneration.cacheGeneration === useQuotaStore.getState().cacheGeneration
          ) {
            useQuotaStore.getState().setLastLoadedAt(Date.now());
          }
        }
      }
    },
    [t]
  );

  return { batchLoading, lastLoadedAt, loadQuota };
}
