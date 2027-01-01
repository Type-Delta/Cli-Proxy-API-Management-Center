import { useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { apiClient, authFilesApi } from '@/services/api';
import { useAuthStore, useNotificationStore, useQuotaStore } from '@/stores';
import type { AuthFileItem } from '@/types';
import { copyToClipboard } from '@/utils/clipboard';
import { AuthFileDetailsSheet } from '../components/AuthFileDetailsSheet';
import { useAuthFilesPrefixProxyEditor } from './useAuthFilesPrefixProxyEditor';

/**
 * The credential sheet of the Auth Files page for pages that know a credential only by its file
 * name. Render `sheet` once and open it with that name.
 */
export function useCredentialSheet(onSaved: () => Promise<unknown>): {
  sheet: ReactNode;
  openCredential: (name: string) => Promise<void>;
} {
  const { t } = useTranslation();
  const connected = useAuthStore((state) => state.connectionStatus === 'connected');
  const showNotification = useNotificationStore((state) => state.showNotification);
  const [files, setFiles] = useState<AuthFileItem[]>([]);
  const requestRef = useRef(0);
  const editor = useAuthFilesPrefixProxyEditor({
    disableControls: !connected,
    loadFiles: async () => {
      await onSaved();
    },
    onFilesMutated: (names) => useQuotaStore.getState().clearQuotaCache(names),
  });

  const openCredential = async (name: string) => {
    const request = ++requestRef.current;
    const revision = apiClient.getConnectionRevision();
    try {
      const { files: loaded } = await authFilesApi.list();
      if (request !== requestRef.current || revision !== apiClient.getConnectionRevision()) return;
      setFiles(loaded);
      const file = loaded.find((item) => item.name === name);
      if (file) await editor.openPrefixProxyEditor(file);
      else showNotification(t('models.credential_gone', { name }), 'error');
    } catch (error) {
      if (request !== requestRef.current) return;
      showNotification(error instanceof Error ? error.message : String(error), 'error');
    }
  };

  return {
    openCredential,
    sheet: (
      <AuthFileDetailsSheet
        disableControls={!connected}
        editor={editor.prefixProxyEditor}
        loadPoolMembers={files}
        updatedText={editor.prefixProxyUpdatedText}
        dirty={editor.prefixProxyDirty}
        onClose={editor.closePrefixProxyEditor}
        onCopyText={async (text) => {
          const copied = await copyToClipboard(text);
          showNotification(
            t(copied ? 'notification.link_copied' : 'notification.copy_failed'),
            copied ? 'success' : 'error'
          );
        }}
        onSave={() => void editor.handlePrefixProxySave()}
        onChange={editor.handlePrefixProxyChange}
      />
    ),
  };
}
