import { zipSync } from 'fflate';
import type { ApiClient } from '../api/client';
import { type ArtifactView, artifactViewUrl } from '../api/artifacts';

/** One version's files as a zip, read through its view ticket: that path works
 * the same for this device's library and a workspace host's. */
export async function zipArtifact(client: ApiClient, view: Pick<ArtifactView, 'path'>, files: readonly string[]): Promise<Uint8Array> {
  const bundle: Record<string, Uint8Array> = {};
  // One at a time: through a workspace each file is a bridge request.
  for (const file of files) {
    const response = await fetch(artifactViewUrl(client, `${view.path}${file.split('/').map(encodeURIComponent).join('/')}`));
    if (!response.ok) { throw new Error(`Could not download ${file}. Open the artifact again and retry.`); }
    bundle[file] = new Uint8Array(await response.arrayBuffer());
  }
  return zipSync(bundle);
}

/** The artifact's title as a file name. */
export function zipName(title: string): string {
  return `${title.replace(/[\\/:*?"<>|\p{Cc}]+/gu, '-').trim() || 'artifact'}.zip`;
}

export function saveFile(data: Uint8Array, name: string, type: string): void {
  const url = URL.createObjectURL(new Blob([new Uint8Array(data)], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  // The click only starts the download; revoke once the browser has read it.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
