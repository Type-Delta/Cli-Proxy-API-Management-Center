/**
 * Config-file API for /config.yaml.
 */

import { apiClient } from './client';

/** The transport that owns a config read and its matching conditional write. */
export type ConfigFileTransport = Pick<typeof apiClient, 'getRaw' | 'put'>;

async function fetchConfigYamlSnapshot(client: ConfigFileTransport = apiClient) {
  const response = await client.getRaw('/config.yaml', {
    responseType: 'arraybuffer',
    headers: { Accept: 'application/yaml, text/yaml, text/plain' },
  });
  const data: unknown = response.data;
  const etag: unknown = response.headers?.etag;
  const tag = typeof etag === 'string' ? etag : null;
  if (!(data instanceof ArrayBuffer)) throw new Error('Invalid config YAML response');
  const bytes = new Uint8Array(data);
  const encoding =
    bytes[0] === 0xff && bytes[1] === 0xfe
      ? 'utf-16le'
      : bytes[0] === 0xfe && bytes[1] === 0xff
        ? 'utf-16be'
        : 'utf-8';
  const yaml = new TextDecoder(encoding, { fatal: true, ignoreBOM: true }).decode(bytes);
  return { yaml, etag: tag, encoding } as const;
}

type ConfigEncoding = 'utf-16le' | 'utf-16be' | 'utf-8';

const strongEtag = (value: string | null): boolean => value !== null && /^"[^"\s]*"$/.test(value);

async function putConfigYaml(
  content: string,
  etag: string | null,
  encoding: ConfigEncoding,
  client: ConfigFileTransport
): Promise<void> {
  let body: string | ArrayBuffer = content;
  if (encoding !== 'utf-8') {
    // UTF-16 config files are identified by their BOM on the backend.
    const text = content.startsWith('\uFEFF') ? content : '\uFEFF' + content;
    body = new ArrayBuffer(2 * text.length);
    const view = new DataView(body);
    for (let i = 0; i < text.length; i++) {
      view.setUint16(2 * i, text.charCodeAt(i), encoding === 'utf-16le');
    }
  }
  await client.put('/config.yaml', body, {
    headers: {
      ...(etag ? { 'If-Match': etag } : {}),
      'Content-Type': 'application/yaml',
      Accept: 'application/json, text/plain, */*',
    },
  });
}

export const configFileApi = {
  fetchConfigYamlSnapshot,

  async fetchConfigYaml(client: ConfigFileTransport = apiClient): Promise<string> {
    return (await fetchConfigYamlSnapshot(client)).yaml;
  },

  /** Replaces the whole document, fenced by the reviewed strong ETag; never an unconditional write. */
  async saveConfigYaml(
    content: string,
    etag: string | null,
    encoding: ConfigEncoding = 'utf-8',
    client: ConfigFileTransport = apiClient
  ): Promise<void> {
    if (!strongEtag(etag)) throw new Error('Missing or invalid config ETag');
    await putConfigYaml(content, etag, encoding, client);
  },

  /**
   * Compatibility write for older servers that return no ETag: a fresh read must still match the
   * reviewed YAML baseline before writing. Interactive saves use saveConfigYaml instead.
   */
  async saveConfigYamlAgainstBaseline(
    content: string,
    baseline: string,
    client: ConfigFileTransport = apiClient
  ): Promise<void> {
    const current = await fetchConfigYamlSnapshot(client);
    if (current.yaml !== baseline) {
      throw Object.assign(new Error('precondition_failed'), {
        name: 'ApiError',
        apiCode: 'precondition_failed',
      });
    }
    if (current.etag !== null && !strongEtag(current.etag)) {
      throw new Error('Missing or invalid config ETag');
    }
    await putConfigYaml(content, current.etag, current.encoding, client);
  },
};
