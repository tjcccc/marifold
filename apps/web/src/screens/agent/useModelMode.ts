import { useCallback, useMemo, useState } from 'react';
import type { ModelsView } from '../../api/misc';
import type { ProfileSettings } from '../../api/types';

interface Selection {
  work?: boolean;
  model?: string;
  deep?: boolean;
}

function readSelection(key: string): Selection {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
    return {
      work: typeof saved.work === 'boolean' ? saved.work : undefined,
      model: typeof saved.model === 'string' && saved.model ? saved.model : undefined,
      deep: typeof saved.deep === 'boolean' ? saved.deep : undefined,
    };
  } catch { return {}; }
}

function storeSelection(key: string, value: Selection): void {
  try { localStorage.setItem(key, JSON.stringify(value)); }
  catch { /* Storage can be unavailable in private browsing. */ }
}

/** Saved presets belong to the host. Individual conversation choices stay in this browser. */
export function useModelMode(baseUrl: string, scope: string | undefined, session: string | undefined,
  settings: ProfileSettings | undefined, project: boolean) {
  const [models, setModels] = useState<ModelsView>({ default: {}, options: [] });
  const keyFor = useCallback((id?: string) => `marifold.model.${JSON.stringify([baseUrl, scope, id])}`, [baseUrl, scope]);
  const key = keyFor(session);
  const [current, setCurrent] = useState<{ key: string; value: Selection }>();
  const selection = useMemo(() => current?.key === key ? current.value : session ? readSelection(key) : {},
    [key, current, session]);
  const update = useCallback((value: Selection) => {
    setCurrent({ key, value });
    if (session) { storeSelection(key, value); }
  }, [key, session]);
  const work = selection.work ?? models.modes?.startInWork ?? false;
  const deep = selection.deep ?? (work ? models.modes?.workDeep ?? true : models.modes?.dailyDeep ?? false);
  const pinned = settings?.provider || settings?.model;
  const provider = settings?.provider ?? models.default.provider;
  const modelId = settings?.model ?? models.default.model;
  const fallback = !project && provider && modelId ? `${provider}/${modelId}` : undefined;
  // Let the runtime resolve profile pins, including each speaker in a project.
  const preset = work && !pinned && !project && settings ? models.modes?.workModel : undefined;
  const modelChoice = selection.model ?? preset;
  const effective = modelChoice ?? fallback;
  const control = effective ? models.controls?.[effective] : undefined;

  const setDeep = useCallback((next: boolean) => update({ ...selection, work, deep: next }), [selection, work, update]);
  const setModelChoice = useCallback((model?: string) => update(model ? { ...selection, work, model } : { work }),
    [selection, work, update]);
  const rememberSession = useCallback((id: string) => {
    const value = { ...selection, work };
    setCurrent({ key: keyFor(id), value });
    storeSelection(keyFor(id), value);
  }, [keyFor, selection, work]);

  return {
    setModels, rememberSession, deep, setDeep, modelChoice, setModelChoice, modelOptions: models.options,
    mode: {
      work, effective, control, custom: selection.deep !== undefined || !!selection.model,
      select: (next: boolean) => update({ work: next }),
    },
  };
}
