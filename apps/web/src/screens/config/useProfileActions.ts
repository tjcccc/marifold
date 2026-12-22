import { useCallback } from 'react';
import type { ApiClient } from '../../api/client';
import { getConfig } from '../../api/misc';
import { deleteProfile, listProfiles, renameProfile } from '../../api/profiles';
import type { ProfileSummary, PublicConfig } from '../../api/types';

export interface ProfileActionsOptions {
  client: ApiClient;
  /** The selected profile. */
  item: string | undefined;
  setBusy: (busy: boolean) => void;
  setProfiles: (profiles: ProfileSummary[]) => void;
  setConfig: (config: PublicConfig) => void;
  /** The selection is gone: drop its detail and clear the last problem. */
  onGone: () => void;
  /** Where to go next: the renamed profile, or the list after a removal. */
  onDone: (name?: string) => void;
  onError: (error: unknown) => void;
}

/** Renaming and removing the selected profile: both change which profiles exist. */
export function useProfileActions({ client, item, setBusy, setProfiles, setConfig, onGone, onDone, onError }: ProfileActionsOptions) {
  const run = useCallback(async (action: (name: string) => Promise<string | undefined>) => {
    if (!item) { return; }
    setBusy(true);
    try {
      const next = await action(item);
      onGone();
      onDone(next);
    } catch (error) {
      onError(error);
    } finally {
      setBusy(false);
    }
  }, [item, setBusy, onGone, onDone, onError]);

  const rename = useCallback((to: string) => run(async name => {
    await renameProfile(client, name, to);
    // The default profile setting follows a rename too.
    const [profiles, config] = await Promise.all([listProfiles(client), getConfig(client)]);
    setProfiles(profiles);
    setConfig(config);
    return to;
  }), [client, run, setProfiles, setConfig]);

  const remove = useCallback(() => run(async name => {
    await deleteProfile(client, name);
    setProfiles(await listProfiles(client));
    return undefined;
  }), [client, run, setProfiles]);

  return { rename, remove };
}
