import { useCallback, useEffect, useRef, useState } from 'react';
import type { ApiClient } from '../../api/client';
import { MarifoldApiError } from '../../api/client';
import type { ModelsView, ProviderStatusEntry } from '../../api/misc';
import {
  addProvider,
  addModel,
  getConfig,
  getModels,
  getProviderCatalog,
  getProviderStatus,
  removeModel,
  removeProvider,
  setConfigValue,
  setDefaultModel,
} from '../../api/misc';
import type { AddProviderInput, ProviderCatalogEntry } from '../../api/misc';
import {
  addTrustedFolder,
  createProfileWithSetup,
  deleteAvatar,
  deleteMemory,
  getProfile,
  listHomeFolders,
  listMemories,
  restoreMemory,
  listProfiles,
  putAvatar,
  putProfileFile,
  removeTrustedFolder,
  revokeSensitiveRead,
  updateProfile,
} from '../../api/profiles';
import type { CreateProfileInput, ProfileFileKind, ProfilePatchInput } from '../../api/profiles';
import type { MemoryEntry, ProfileDetail, ProfileSummary, PublicConfig } from '../../api/types';
import { Avatar } from '../../components/Avatar';
import { AddProviderSheet } from '../../components/AddProviderSheet';
import { CreateProfileSheet } from '../../components/CreateProfileSheet';
import { MobileNavigationBar } from '../../components/MobileNavigationBar';
import { MobileWorkspaceNavigation } from '../../components/MobileWorkspaceNavigation';
import { ResizableSidebar } from '../../components/ResizableSidebar';
import { SidebarBrand, SidebarSystemFooter } from '../../components/SidebarChrome';
import { fileToBase64 } from '../../lib/attachments';
import type { ConfigSection, Route } from '../../lib/route';
import { MOBILE_QUERY, useMediaQuery } from '../../lib/useMediaQuery';
import type { ThemePreference } from '../../theme/theme';
import { ModelsPage } from './ModelsPage';
import { useProfileActions } from './useProfileActions';
import { AgentDefaultsPage } from './AgentDefaultsPage';
import { AppearancePage } from './AppearancePage';
import { ProfileSettingsPage } from './ProfileSettingsPage';
import { ProvidersPage } from './ProvidersPage';
import { ServicePage } from './ServicePage';
import { AgentComputerPage } from './AgentComputerPage';
import { DevicePage } from './DevicePage';
import { TelegramPage } from './TelegramPage';
import { WebSearchPage } from './WebSearchPage';
import styles from './ConfigScreen.module.css';

const SECTIONS: Array<{ id: ConfigSection; label: string }> = [
  { id: 'profiles', label: 'Profiles' },
  { id: 'agent', label: 'Agent defaults' },
  { id: 'models', label: 'Models' },
  { id: 'web-search', label: 'Web search' },
  { id: 'channels', label: 'Channels' },
  { id: 'appearance', label: 'Appearance' },
  { id: 'service', label: 'Service' },
  { id: 'device', label: 'This device' },
  { id: 'agent-computer', label: 'Agent computer' },
];

type MobileConfigLevel = 'sections' | 'items' | 'detail';

export interface ConfigScreenProps {
  client: ApiClient;
  /** The service serving this page, for settings of this device only. */
  localClient: ApiClient;
  route: Extract<Route, { view: 'config' }>;
  navigate: (route: Route) => void;
  onUnauthorized: () => void;
  theme: ThemePreference;
  onThemeChange: (theme: ThemePreference) => void;
  onOpenConnection: () => void;
  onOpenSettings: () => void;
  connectionName: string;
  onDone: () => void;
  onOpenAgent: () => void;
  onOpenProjects: () => void;
  onOpenApps: () => void;
  onOpenArtifacts: () => void;
}

/** Config — Mail-style columns: sections → the section's items (profiles,
 * providers) → detail. Writes go through the service routes; each response's
 * fresh state replaces local state (no optimistic writes). */
export function ConfigScreen({
  client,
  localClient,
  route,
  navigate,
  onUnauthorized,
  theme,
  onThemeChange,
  onOpenConnection,
  onOpenSettings,
  connectionName,
  onDone,
  onOpenAgent,
  onOpenProjects,
  onOpenApps,
  onOpenArtifacts,
}: ConfigScreenProps) {
  const { section, item } = route;
  const mobile = useMediaQuery(MOBILE_QUERY);

  const [profiles, setProfiles] = useState<ProfileSummary[]>([]);
  const [config, setConfig] = useState<PublicConfig | undefined>();
  const [models, setModels] = useState<ModelsView | undefined>();
  const [providerStatus, setProviderStatus] = useState<ProviderStatusEntry[] | undefined>();
  const [providerCatalog, setProviderCatalog] = useState<ProviderCatalogEntry[] | undefined>();
  const [detail, setDetail] = useState<ProfileDetail | undefined>();
  const [memories, setMemories] = useState<MemoryEntry[]>([]);
  const [problem, setProblem] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [avatarVersion, setAvatarVersion] = useState(0);
  const [createOpen, setCreateOpen] = useState(false);
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState<string | undefined>();
  const [modelSource, setModelSource] = useState('');
  const [providerAddOpen, setProviderAddOpen] = useState(false);
  const [providerAddBusy, setProviderAddBusy] = useState(false);
  const [providerAddError, setProviderAddError] = useState<string | undefined>();
  const [mobileLevel, setMobileLevel] = useState<MobileConfigLevel>(() => item ? 'detail' : 'sections');
  const previousItem = useRef(item);

  const browseFolders = useCallback((folder: string) => listHomeFolders(client, folder), [client]);

  const go = useCallback(
    (nextSection: ConfigSection, nextItem?: string) =>
      navigate({ view: 'config', section: nextSection, ...(nextItem ? { item: nextItem } : {}) }),
    [navigate],
  );

  const openSection = useCallback((nextSection: ConfigSection) => {
    setMobileLevel(nextSection === 'profiles' || nextSection === 'providers' ? 'items' : 'detail');
    go(nextSection);
  }, [go]);

  const openItem = useCallback((nextSection: 'profiles' | 'providers', nextItem: string) => {
    setMobileLevel('detail');
    go(nextSection, nextItem);
  }, [go]);

  const leaveDetail = useCallback(() => {
    if (section === 'profiles' || section === 'providers') {
      setMobileLevel('items');
      go(section);
      return;
    }
    setMobileLevel('sections');
  }, [go, section]);

  useEffect(() => {
    const priorItem = previousItem.current;
    previousItem.current = item;
    if (!mobile) { return; }
    if (item) { setMobileLevel('detail'); }
    else if (priorItem && (section === 'profiles' || section === 'providers')) { setMobileLevel('items'); }
  }, [item, mobile, section]);

  const handleError = useCallback(
    (error: unknown) => {
      if (error instanceof MarifoldApiError && error.code === 'UNAUTHORIZED') { onUnauthorized(); }
      else { setProblem(error instanceof Error ? error.message : String(error)); }
    },
    [onUnauthorized],
  );

  // Bootstrap: profiles, config, models.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [profileList, publicConfig, modelsView] = await Promise.all([
          listProfiles(client),
          getConfig(client),
          getModels(client),
        ]);
        if (cancelled) { return; }
        setProfiles(profileList);
        setConfig(publicConfig);
        setModels(modelsView);
      } catch (error) {
        if (!cancelled) { handleError(error); }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [client, handleError]);

  // Landing on a list section without an item selects a sensible default.
  useEffect(() => {
    if (mobile || item || !config) { return; }
    if (section === 'profiles') { go('profiles', config.default.profile); }
    else if (section === 'providers') {
      const first = Object.keys(config.providers).sort()[0];
      if (first) { go('providers', first); }
    }
    else if (section === 'channels') { go('channels', 'telegram'); } // the only channel so far
  }, [section, item, config, go, mobile]);

  // Profile detail for the selected profile.
  useEffect(() => {
    if (section !== 'profiles' || !item) { return; }
    let cancelled = false;
    (async () => {
      try {
        const [profileDetail, memoryEntries] = await Promise.all([
          getProfile(client, item),
          listMemories(client, item, { all: true }),
        ]);
        if (cancelled) { return; }
        setDetail(profileDetail);
        setMemories(memoryEntries);
        setProblem(undefined);
      } catch (error) {
        if (!cancelled) { handleError(error); }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [client, section, item, handleError]);

  // Provider reachability, fetched when the section first opens (it probes).
  const refreshProviderStatus = useCallback(async () => {
    try {
      setProviderStatus(await getProviderStatus(client));
    } catch (error) {
      handleError(error);
    }
  }, [client, handleError]);

  useEffect(() => {
    if (section === 'providers' && providerStatus === undefined) { void refreshProviderStatus(); }
  }, [section, providerStatus, refreshProviderStatus]);

  const refreshProviderCatalog = useCallback(async () => {
    try {
      setProviderCatalog(await getProviderCatalog(client));
      setProviderAddError(undefined);
    } catch (error) {
      if (error instanceof MarifoldApiError && error.code === 'UNAUTHORIZED') { onUnauthorized(); }
      else { setProviderAddError(error instanceof Error ? error.message : String(error)); }
    }
  }, [client, onUnauthorized]);

  useEffect(() => {
    if ((section === 'providers' || section === 'models') && providerCatalog === undefined) { void refreshProviderCatalog(); }
  }, [section, providerCatalog, refreshProviderCatalog]);

  /** Run one profile write; the fresh ProfileDetail replaces local state. */
  const mutate = useCallback(
    async (write: () => Promise<ProfileDetail>) => {
      setBusy(true);
      try {
        setDetail(await write());
        setProblem(undefined);
      } catch (error) {
        handleError(error);
      } finally {
        setBusy(false);
      }
    },
    [handleError],
  );

  const refreshProfiles = useCallback(async () => {
    try {
      setProfiles(await listProfiles(client));
    } catch {
      // Cosmetic list refresh.
    }
  }, [client]);

  const onAvatarPick = useCallback(
    async (file: File) => {
      if (!item) { return; }
      const data = await fileToBase64(file);
      await mutate(() => putAvatar(client, item, data, file.type));
      setAvatarVersion(version => version + 1);
      void refreshProfiles();
    },
    [client, item, mutate, refreshProfiles],
  );

  async function submitCreateProfile(input: CreateProfileInput): Promise<void> {
    setCreateBusy(true);
    setCreateError(undefined);
    try {
      await createProfileWithSetup(client, input);
      await refreshProfiles();
      setCreateOpen(false);
      go('profiles', input.name);
    } catch (error) {
      await refreshProfiles();
      setCreateError(error instanceof Error ? error.message : String(error));
    } finally {
      setCreateBusy(false);
    }
  }

  async function submitAddProvider(input: AddProviderInput): Promise<void> {
    setProviderAddBusy(true);
    setProviderAddError(undefined);
    try {
      setConfig(await addProvider(client, input));
      setProviderStatus(undefined);
      setProviderAddOpen(false);
      if (section === 'providers') { go('providers', input.name); }
    } catch (error) {
      if (error instanceof MarifoldApiError && error.code === 'UNAUTHORIZED') { onUnauthorized(); }
      else { setProviderAddError(error instanceof Error ? error.message : String(error)); }
    } finally {
      setProviderAddBusy(false);
    }
  }

  const profileActions = useProfileActions({
    client,
    item,
    setBusy,
    setProfiles,
    setConfig,
    onError: handleError,
    onGone: useCallback(() => { setDetail(undefined); setMemories([]); setProblem(undefined); }, []),
    onDone: useCallback((name?: string) => {
      if (!name) { setMobileLevel('items'); }
      go('profiles', name);
    }, [go]),
  });

  const removeSelectedProvider = useCallback(async () => {
    if (!item) { return; }
    setBusy(true);
    try {
      const result = await removeProvider(client, item);
      setConfig(result.config);
      setModels(result.models);
      setProviderStatus(undefined);
      setProblem(undefined);
      setMobileLevel('items');
      go('providers');
    } catch (error) {
      handleError(error);
    } finally {
      setBusy(false);
    }
  }, [client, go, handleError, item]);

  /** setConfigValue with the shared busy/problem handling; refreshes config. */
  const writeConfig = useCallback(
    async (key: string, value: string) => {
      setBusy(true);
      try {
        setConfig(await setConfigValue(client, key, value));
        setProblem(undefined);
      } catch (error) {
        handleError(error);
      } finally {
        setBusy(false);
      }
    },
    [client, handleError],
  );

  async function updateModels(write: () => Promise<ModelsView>): Promise<void> {
    setBusy(true);
    try {
      setModels(await write());
      setProblem(undefined);
    } catch (error) {
      handleError(error);
    } finally {
      setBusy(false);
    }
  }

  const providerEntries = config ? Object.keys(config.providers).sort() : [];
  const sectionLabel = section === 'providers' ? 'Providers' : SECTIONS.find(entry => entry.id === section)?.label ?? 'Settings';
  const detailTitle = section === 'profiles'
    ? detail?.displayName ?? item ?? 'Profile'
    : section === 'providers'
      ? item ?? 'Provider'
      : sectionLabel;

  const sectionsNavigation = (
    <nav className={styles.sections} aria-label="Config sections">
      {mobile ? (
        <MobileNavigationBar title="Settings" />
      ) : (
        <>
          <SidebarBrand />
          <div className={styles.settingsHeader}>
            <button className={styles.doneButton} onClick={onDone}>‹ Agent</button>
            <span>Settings</span>
          </div>
        </>
      )}
      <div className={styles.sectionRows}>
        {SECTIONS.map(entry => (
          <button
            key={entry.id}
            className={entry.id === section ? styles.rowSelected : styles.row}
            onClick={() => mobile ? openSection(entry.id) : go(entry.id)}
          >
            <span>{entry.label}</span>
            {mobile ? <ForwardGlyph /> : null}
          </button>
        ))}
      </div>
      {mobile ? (
        <MobileWorkspaceNavigation
          active="config"
          theme={theme}
          connectionName={connectionName}
          onAgent={onOpenAgent}
          onProjects={onOpenProjects}
          onApps={onOpenApps}
          onArtifacts={onOpenArtifacts}
          onOpenConnection={onOpenConnection}
          onThemeChange={onThemeChange}
          onOpenSettings={onOpenSettings}
        />
      ) : (
        <SidebarSystemFooter
          theme={theme}
          onThemeChange={onThemeChange}
          onOpenConnection={onOpenConnection}
          onOpenSettings={onOpenSettings}
          connectionName={connectionName}
          settingsActive
        />
      )}
    </nav>
  );

  return (
    <div className={styles.layout}>
      {mobile ? (
        mobileLevel === 'sections' ? <div className={styles.mobileLevel}>{sectionsNavigation}</div> : null
      ) : (
        <ResizableSidebar>{sectionsNavigation}</ResizableSidebar>
      )}

      {section === 'profiles' && (!mobile || mobileLevel === 'items') ? (
        <nav className={styles.items} aria-label="Profiles">
          {mobile ? (
            <MobileNavigationBar
              title="Profiles"
              backLabel="Settings"
              onBack={() => setMobileLevel('sections')}
              trailing={(
                <button
                  className={styles.mobileAddButton}
                  type="button"
                  aria-label="New profile"
                  onClick={() => {
                    setCreateError(undefined);
                    setCreateOpen(true);
                  }}
                >
                  +
                </button>
              )}
            />
          ) : <div className={styles.itemsHeader}>
            <span>Profiles</span>
            <button
              className={styles.newButton}
              title="New profile"
              onClick={() => {
                setCreateError(undefined);
                setCreateOpen(true);
              }}
            >
              +
            </button>
          </div>}
          {profiles.map(profile => (
            <button
              key={profile.name}
              className={profile.name === item ? styles.itemRowSelected : styles.itemRow}
              onClick={() => mobile ? openItem('profiles', profile.name) : go('profiles', profile.name)}
            >
              <Avatar
                client={client}
                name={profile.name}
                label={profile.displayName}
                hasAvatar={profile.avatar !== undefined}
                size={26}
                version={avatarVersion}
              />
              <span className={styles.itemName}>{profile.displayName}</span>
            </button>
          ))}
        </nav>
      ) : null}

      {section === 'providers' && (!mobile || mobileLevel === 'items') ? (
        <nav className={styles.items} aria-label="Providers">
          {mobile ? (
            <MobileNavigationBar
              title="Providers"
              backLabel="Settings"
              onBack={() => setMobileLevel('sections')}
              trailing={(
                <button
                  className={styles.mobileAddButton}
                  type="button"
                  aria-label="Add provider"
                  onClick={() => {
                    setProviderAddError(undefined);
                    setProviderAddOpen(true);
                    if (providerCatalog === undefined) { void refreshProviderCatalog(); }
                  }}
                >
                  +
                </button>
              )}
            />
          ) : <div className={styles.itemsHeader}>
            <span>Providers</span>
            <button
              className={styles.newButton}
              aria-label="Add provider"
              title="Add provider"
              onClick={() => {
                setProviderAddError(undefined);
                setProviderAddOpen(true);
                if (providerCatalog === undefined) { void refreshProviderCatalog(); }
              }}
            >
              +
            </button>
          </div>}
          {providerEntries.map(name => {
            const status = providerStatus?.find(entry => entry.name === name);
            return (
              <button
                key={name}
                className={name === item ? styles.itemRowSelected : styles.itemRow}
                onClick={() => mobile ? openItem('providers', name) : go('providers', name)}
              >
                <span
                  className={
                    status === undefined
                      ? styles.dotUnknown
                      : status.reachable === true
                        ? styles.dotOk
                        : status.reachable === false
                          ? styles.dotBad
                          : styles.dotUnknown
                  }
                  aria-hidden
                />
                <span className={styles.itemName}>{name}</span>
                <span className={styles.itemSub}>{config?.providers[name]?.type}</span>
              </button>
            );
          })}
        </nav>
      ) : null}

      {!mobile || mobileLevel === 'detail' ? <div className={styles.page}>
        {mobile ? (
          <MobileNavigationBar
            title={detailTitle}
            backLabel={section === 'profiles' || section === 'providers' ? sectionLabel : 'Settings'}
            onBack={leaveDetail}
          />
        ) : null}
        <div className={styles.pageBody}>
        {problem ? <div className={styles.problem}>{problem}</div> : null}

        {section === 'profiles' ? (
          detail && detail.name === item ? (
            <ProfileSettingsPage
              detail={detail}
              memories={memories}
              globalAgent={config?.agent}
              modelOptions={models?.options ?? []}
              busy={busy}
              avatar={
                <Avatar
                  client={client}
                  name={detail.name}
                  label={detail.displayName}
                  hasAvatar={detail.avatar !== undefined}
                  size={120}
                  version={avatarVersion}
                />
              }
              onAvatarPick={file => void onAvatarPick(file)}
              onAvatarDelete={() => {
                if (!item) { return; }
                void mutate(() => deleteAvatar(client, item)).then(() => {
                  setAvatarVersion(version => version + 1);
                  void refreshProfiles();
                });
              }}
              onPatch={(patch: ProfilePatchInput) => {
                if (item) {
                  void mutate(() => updateProfile(client, item, patch)).then(() => {
                    if (patch.displayName !== undefined) { void refreshProfiles(); }
                  });
                }
              }}
              onSaveFile={(file: ProfileFileKind, content: string) => {
                if (item) { void mutate(() => putProfileFile(client, item, file, content)); }
              }}
              onAddTrustedFolder={folder => {
                if (item) { void mutate(() => addTrustedFolder(client, item, folder)); }
              }}
              onBrowseFolders={browseFolders}
              onRemoveTrustedFolder={folder => {
                if (item) { void mutate(() => removeTrustedFolder(client, item, folder)); }
              }}
              onRevokeSensitiveRead={grant => {
                if (item) { void mutate(() => revokeSensitiveRead(client, item, grant)); }
              }}
              onMemoryAction={(id, mode) => {
                if (!item) { return; }
                setBusy(true);
                (mode === 'restore' ? restoreMemory(client, item, id) : deleteMemory(client, item, id, mode))
                  // Reload with forgotten entries too, so the Forgotten list stays current.
                  .then(() => listMemories(client, item, { all: true }))
                  .then(fresh => {
                    setMemories(fresh);
                    setProblem(undefined);
                  })
                  .catch(handleError)
                  .finally(() => setBusy(false));
              }}
              onRename={to => void profileActions.rename(to)}
              onDelete={() => void profileActions.remove()}
              deleteDisabledReason={
                detail.name === config?.default.profile
                  ? 'Choose another default profile before removing this one.'
                  : detail.name === 'default'
                    ? 'The built-in default profile cannot be removed.'
                    : undefined
              }
            />
          ) : (
            <div className={styles.empty}>Select a profile.</div>
          )
        ) : null}

        {section === 'providers' ? (
          <ProvidersPage
            selected={item}
            config={config}
            status={providerStatus}
            busy={busy}
            onSaveField={(name, key, value) => void writeConfig(`providers.${name}.${key}`, value)}
            onRefreshStatus={() => void refreshProviderStatus()}
            onRemoveProvider={() => void removeSelectedProvider()}
            deleteDisabledReason={
              item === config?.default.provider
                ? 'Choose another default model before removing this provider.'
                : undefined
            }
          />
        ) : null}

        {section === 'agent' ? (
          <AgentDefaultsPage
            agent={config?.agent}
            busy={busy}
            onSave={(key, value) => void writeConfig(`agent.${key}`, value)}
          />
        ) : null}

        {section === 'models' ? (
          <ModelsPage
            client={client}
            models={models}
            providers={providerEntries}
            onConnect={source => {
              setModelSource(source);
              setProviderAddError(undefined);
              setProviderAddOpen(true);
              if (!providerCatalog) { void refreshProviderCatalog(); }
            }}
            catalog={section === 'models' ? providerCatalog?.filter(entry => modelSource === 'custom'
            ? entry.name === 'custom' : entry.kind === modelSource && entry.name !== 'custom') : providerCatalog}
            onModeChange={(key, value) => updateModels(async () => {
              setConfig(await setConfigValue(client, key, value));
              return getModels(client);
            })}
            busy={busy}
            onSetDefault={(provider, model) => updateModels(async () => {
              const next = await setDefaultModel(client, provider, model);
              setConfig(current => current && { ...current, default: { ...current.default, provider, model } });
              return next;
            })}
            onRemove={(provider, model) => updateModels(() => removeModel(client, provider, model))}
            onAdd={input => updateModels(() => addModel(client, input))}
          />
        ) : null}

        {section === 'service' ? (
          <ServicePage
            service={config?.service}
            busy={busy}
            onSave={(key, value) => void writeConfig(`service.${key}`, value)}
          />
        ) : null}

        {section === 'device' ? <DevicePage client={localClient} /> : null}
        {section === 'channels' && (item ?? 'telegram') === 'telegram' ? <TelegramPage client={localClient} /> : null}

        {section === 'agent-computer' ? <AgentComputerPage client={client} /> : null}

        {section === 'web-search' ? (
          <WebSearchPage
            search={config?.webSearch}
            busy={busy}
            onSave={(key, value) => void writeConfig(`web_search.${key}`, value)}
          />
        ) : null}

        {section === 'appearance' ? (
          <AppearancePage theme={theme} onThemeChange={onThemeChange} />
        ) : null}
        </div>
      </div> : null}

      {createOpen ? (
        <CreateProfileSheet
          existingNames={profiles.map(profile => profile.name)}
          modelOptions={models?.options ?? []}
          busy={createBusy}
          error={createError}
          onSubmit={input => void submitCreateProfile(input)}
          onClose={() => setCreateOpen(false)}
        />
      ) : null}

      {providerAddOpen ? (
        <AddProviderSheet
          catalog={section === 'models' ? providerCatalog?.filter(entry => modelSource === 'custom'
            ? entry.name === 'custom' : entry.kind === modelSource && entry.name !== 'custom') : providerCatalog}
          existingNames={providerEntries}
          busy={providerAddBusy}
          error={providerAddError}
          onSubmit={input => void submitAddProvider(input)}
          onClose={() => {
            if (providerAddBusy) { return; }
            setProviderAddOpen(false);
            setProviderAddError(undefined);
          }}
        />
      ) : null}
    </div>
  );
}

function ForwardGlyph() {
  return (
    <svg width="8" height="14" viewBox="0 0 8 14" aria-hidden focusable="false">
      <path d="m1 1 6 6-6 6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
