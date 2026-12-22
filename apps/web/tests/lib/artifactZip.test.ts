import { unzipSync, strFromU8 } from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../../src/api/client';
import { zipArtifact, zipName } from '../../src/lib/artifactZip';

afterEach(() => { vi.unstubAllGlobals(); });

describe('artifact zip', () => {
  const client = { serverUrl: 'http://host' } as unknown as ApiClient;

  it('keeps every file at its bundle path, encoded in the request', async () => {
    const fetched: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => { fetched.push(url); return new Response(`body of ${url.split('/t/')[1]}`); });
    const zip = unzipSync(await zipArtifact(client, { path: '/t/' }, ['index.html', 'img/a b#1.svg']));
    expect(Object.keys(zip)).toEqual(['index.html', 'img/a b#1.svg']);
    expect(strFromU8(zip['img/a b#1.svg']!)).toBe('body of img/a%20b%231.svg');
    expect(fetched[0]).toBe('http://host/t/index.html');
  });

  it('gives no partial zip when a file fails', async () => {
    vi.stubGlobal('fetch', async () => new Response('', { status: 410 }));
    await expect(zipArtifact(client, { path: '/t/' }, ['index.html'])).rejects.toThrow('index.html');
  });

  it('turns a title into a file name', () => {
    expect(zipName('AI News: 10/12')).toBe('AI News- 10-12.zip');
    expect(zipName('  ')).toBe('artifact.zip');
  });
});
