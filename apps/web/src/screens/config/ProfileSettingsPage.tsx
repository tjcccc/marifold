import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { ProfileFileKind, ProfilePatchInput } from '../../api/profiles';
import type { ApprovalMode, HomeFolderListing, MarifoldAgentConfig, MemoryEntry, ProfileDetail } from '../../api/types';
import { FolderPickerSheet } from '../../components/FolderPickerSheet';
import { AvatarCropper } from '../../components/AvatarCropper';
import { SegmentedControl } from '../../components/SegmentedControl';
import { formatRelativeTime } from '../../lib/format';
import { resolveEffectivePermissions, TOOL_KIND_LABELS, TOOL_KINDS } from '../../lib/permissions';
import styles from './ProfileSettingsPage.module.css';

export interface ProfileSettingsPageProps {
  detail: ProfileDetail;
  memories: MemoryEntry[];
  globalAgent?: MarifoldAgentConfig;
  /** Saved provider/model options ("provider/model") for the model picker. */
  modelOptions: string[];
  onPatch: (patch: ProfilePatchInput) => void;
  onSaveFile: (file: ProfileFileKind, content: string) => void;
  onAddTrustedFolder: (folder: string) => void;
  onRemoveTrustedFolder: (folder: string) => void;
  /** Lists folders in the service device's home for the Choose… picker. */
  onBrowseFolders?: (folder: string) => Promise<HomeFolderListing>;
  onRevokeSensitiveRead: (grant: string) => void;
  onMemoryAction: (id: string, mode: 'forget' | 'delete' | 'restore') => void;
  onRename?: (to: string) => void;
  onDelete?: () => void;
  deleteDisabledReason?: string;
  /** Rendered avatar (the screen owns client wiring); falls back to initials. */
  avatar?: ReactNode;
  onAvatarPick?: (file: File) => void;
  onAvatarDelete?: () => void;
  /** Disables the controls while a write is in flight. */
  busy?: boolean;
}

const APPROVAL_OPTIONS = [
  { id: 'allow', label: 'Allow' },
  { id: 'ask', label: 'Ask' },
  { id: 'deny', label: 'Deny' },
] as const;

/** Apple-Settings-style grouped page for one profile (design 1d). Editable:
 * every control writes the PROFILE OVERRIDE (never the resolved effective
 * value), so clearing an override falls back to the global default again. */
export function ProfileSettingsPage(props: ProfileSettingsPageProps) {
  const { detail, memories, globalAgent, modelOptions, busy } = props;
  const effective = resolveEffectivePermissions(globalAgent, detail.settings.agent);
  const active = memories.filter(entry => entry.status === 'active');
  const forgotten = memories.filter(entry => entry.status !== 'active');
  const profileFolders = detail.settings.agent?.trustedFolders ?? [];
  const sensitiveGrants = detail.settings.agent?.sensitiveReadGrants ?? [];
  const modelValue = detail.settings.provider && detail.settings.model
    ? `${detail.settings.provider}/${detail.settings.model}`
    : '';
  const [newFolder, setNewFolder] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [displayName, setDisplayName] = useState(detail.settings.displayName ?? '');
  const [cropFile, setCropFile] = useState<File | undefined>();
  const [removeOpen, setRemoveOpen] = useState(false);
  const [forgottenOpen, setForgottenOpen] = useState(false);
  const [removeName, setRemoveName] = useState('');
  /** The new name while renaming; undefined when not. */
  const [renameTo, setRenameTo] = useState<string>();
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const removeTriggerRef = useRef<HTMLButtonElement>(null);
  const removeDialogRef = useRef<HTMLFormElement>(null);
  const removeInputRef = useRef<HTMLInputElement>(null);
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const canEditAvatar = props.onAvatarPick !== undefined;
  const removeConfirmed = removeName === detail.name;

  useEffect(() => {
    setRemoveOpen(false);
    setRemoveName('');
    setRenameTo(undefined);
  }, [detail.name]);

  useEffect(() => {
    setDisplayName(detail.settings.displayName ?? '');
  }, [detail.name, detail.settings.displayName]);

  useEffect(() => {
    setAdvancedOpen(false);
  }, [detail.name]);

  useEffect(() => {
    if (!removeOpen) { return; }
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    removeInputRef.current?.focus();

    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape' && !busyRef.current) {
        setRemoveOpen(false);
        setRemoveName('');
        return;
      }
      if (event.key !== 'Tab') { return; }
      const controls = [...(removeDialogRef.current?.querySelectorAll<HTMLElement>(
        'button:not(:disabled), input:not(:disabled)',
      ) ?? [])];
      if (controls.length === 0) { return; }
      const current = controls.indexOf(document.activeElement as HTMLElement);
      const next = event.shiftKey
        ? (current - 1 + controls.length) % controls.length
        : (current + 1) % controls.length;
      event.preventDefault();
      controls[next]?.focus();
    }

    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKeyDown);
      removeTriggerRef.current?.focus();
    };
  }, [removeOpen]);

  function closeRemoveDialog(): void {
    if (busy) { return; }
    setRemoveOpen(false);
    setRemoveName('');
  }

  const avatarNode = props.avatar ?? (
    <span className={styles.avatar} aria-hidden>
      {detail.displayName.slice(0, 1).toUpperCase()}
    </span>
  );

  return (
    <div className={styles.page}>
      <header className={styles.identity}>
        {canEditAvatar ? (
          <button
            type="button"
            className={styles.avatarButton}
            disabled={busy}
            title={detail.avatar ? 'Change avatar' : 'Add avatar'}
            aria-label={detail.avatar ? 'Change avatar' : 'Add avatar'}
            onClick={() => avatarInputRef.current?.click()}
          >
            {avatarNode}
            <span className={styles.avatarOverlay} aria-hidden>
              <span className={styles.avatarOverlayIcon}>⌾</span>
              {detail.avatar ? 'Change' : 'Add'}
            </span>
          </button>
        ) : (
          <div className={styles.avatarButton}>{avatarNode}</div>
        )}
        <div className={styles.identityText}>
          <div className={styles.name}>{detail.displayName}</div>
          <div className={styles.identitySub}>
            {detail.source} profile
          </div>
        </div>
        {canEditAvatar ? (
          <input
            ref={avatarInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className={styles.avatarInput}
            onChange={event => {
              const file = event.target.files?.[0];
              if (file) { setCropFile(file); }
              event.target.value = '';
            }}
          />
        ) : null}
      </header>

      {cropFile ? (
        <AvatarCropper
          file={cropFile}
          busy={busy}
          onCancel={() => setCropFile(undefined)}
          onConfirm={processed => {
            props.onAvatarPick?.(processed);
            setCropFile(undefined);
          }}
        />
      ) : null}

      <section className={styles.group} aria-label="Profile">
        <div className={styles.groupTitle}>Profile</div>
        <div className={styles.card}>
          <div className={styles.rowLine}>
            <span className={styles.rowLabel}>Profile name</span>
            {renameTo === undefined ? (
              <div className={styles.fieldEdit}>
                <code className={styles.profileName}>{detail.name}</code>
                {props.onRename && detail.name !== 'default' ? (
                  <button type="button" className={styles.saveAction} disabled={busy} onClick={() => setRenameTo(detail.name)}>
                    Rename
                  </button>
                ) : null}
              </div>
            ) : (
              <form
                className={styles.fieldEdit}
                onSubmit={event => {
                  event.preventDefault();
                  if (!busy && renameTo.trim() && renameTo.trim() !== detail.name) { props.onRename?.(renameTo.trim()); }
                }}
              >
                <input
                  className={styles.input}
                  aria-label="New profile name"
                  autoFocus
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  maxLength={32}
                  value={renameTo}
                  disabled={busy}
                  onChange={event => setRenameTo(event.target.value)}
                  onKeyDown={event => {
                    if (event.key === 'Escape') { setRenameTo(undefined); }
                  }}
                />
                <button type="submit" className={styles.saveAction} disabled={busy || !renameTo.trim() || renameTo.trim() === detail.name}>
                  Save
                </button>
                <button type="button" className={styles.saveAction} disabled={busy} onClick={() => setRenameTo(undefined)}>
                  Cancel
                </button>
              </form>
            )}
          </div>
          <div className={styles.rowLine}>
            <label className={styles.rowLabel} htmlFor="profile-display-name">Display name</label>
            <div className={styles.fieldEdit}>
              <input
                id="profile-display-name"
                className={styles.input}
                value={displayName}
                placeholder={detail.name}
                maxLength={100}
                disabled={busy}
                onChange={event => setDisplayName(event.target.value)}
                onKeyDown={event => {
                  if (event.key === 'Escape') { setDisplayName(detail.settings.displayName ?? ''); }
                }}
              />
              {displayName.trim() !== (detail.settings.displayName ?? '') ? (
                <button
                  type="button"
                  className={styles.saveAction}
                  disabled={busy}
                  onClick={() => props.onPatch({ displayName: displayName.trim() || null })}
                >
                  Save
                </button>
              ) : null}
            </div>
          </div>
          {props.onAvatarDelete && detail.avatar ? (
            <div className={styles.rowLine}>
              <span className={styles.rowLabel}>Avatar</span>
              <button
                type="button"
                className={styles.saveAction}
                aria-label="Remove avatar"
                disabled={busy}
                onClick={props.onAvatarDelete}
              >
                Remove
              </button>
            </div>
          ) : null}
        </div>
        <div className={styles.groupHint}>
          New profile names use lowercase letters, numbers, underscores, and hyphens. Display names are shown throughout the Web UI; blank uses the profile name. Renaming a profile keeps its conversations, memories, and agent computer account.
        </div>
      </section>

      <section className={styles.group} aria-label="Instructions">
        <div className={styles.groupTitle}>Instructions</div>
        <FileEditor
          key={`${detail.name}:instructions`}
          label="Instructions"
          content={detail.files.instructions.content}
          busy={busy}
          onSave={next => props.onSaveFile('instructions', next)}
        />
        {detail.instructionFormat === 'legacy' ? (
          <div className={styles.groupHint}>
            Saving creates INSTRUCTIONS.md. Run marifold doctor --fix to archive the legacy files now.
          </div>
        ) : detail.legacyInstructionFiles.length > 0 ? (
          <div className={styles.groupHint}>
            INSTRUCTIONS.md is active. Run marifold doctor --fix to back up and archive the old split files.
          </div>
        ) : null}
      </section>

      <section className={styles.group} aria-label="Model">
        <div className={styles.groupTitle}>Model</div>
        <div className={styles.card}>
          <div className={styles.rowLine}>
            <span className={styles.rowLabel}>Model</span>
            <select
              className={styles.select}
              aria-label="Model override"
              value={modelValue}
              disabled={busy}
              onChange={event => {
                const value = event.target.value;
                if (!value) {
                  props.onPatch({ provider: null, model: null });
                  return;
                }
                const slash = value.indexOf('/');
                props.onPatch({ provider: value.slice(0, slash), model: value.slice(slash + 1) });
              }}
            >
              <option value="">Default</option>
              {modelValue && !modelOptions.includes(modelValue) ? (
                // A pinned model removed from the list would otherwise display as "Default".
                <option value={modelValue}>{modelValue} (not in model list)</option>
              ) : null}
              {modelOptions.map(option => (
                <option key={option} value={option}>{option}</option>
              ))}
            </select>
          </div>
          <div className={styles.rowLine}>
            <span className={styles.rowLabel}>Memories</span>
            <SegmentedControl
              options={[{ id: 'on', label: 'On' }, { id: 'off', label: 'Off' }] as const}
              value={detail.settings.memories ? 'on' : 'off'}
              onChange={state => props.onPatch({ memories: state === 'on' })}
              aria-label="Memories"
            />
          </div>
        </div>
      </section>

      <section className={styles.group} aria-label="Trusted folders">
        <div className={styles.groupTitle}>Trusted folders</div>
        <div className={styles.card}>
          {effective.trustedFolders.length === 0 ? <div className={styles.emptyRow}>No trusted folders.</div> : null}
          {effective.trustedFolders.map(folder => (
            <div key={folder} className={styles.folderRow}>
              <span className={styles.folderLabel}>
                <code>{folder === '~' ? 'Home (~)' : folder}</code>
                {folder === '~' ? <span className={styles.inheritedTag}>scripts can't delete</span> : null}
              </span>
              {profileFolders.includes(folder) ? (
                <button
                  className={styles.smallButton}
                  disabled={busy}
                  onClick={() => props.onRemoveTrustedFolder(folder)}
                >
                  Remove
                </button>
              ) : (
                <span className={styles.inheritedTag}>global</span>
              )}
            </div>
          ))}
          <div className={styles.folderAdd}>
            {props.onBrowseFolders ? (
              <button className={styles.smallButton} disabled={busy} onClick={() => setPickerOpen(true)}>
                Choose…
              </button>
            ) : null}
            <input
              className={styles.input}
              placeholder="~/folder or /path/to/folder"
              aria-label="New trusted folder"
              value={newFolder}
              disabled={busy}
              onChange={event => setNewFolder(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Enter' && newFolder.trim()) {
                  props.onAddTrustedFolder(newFolder.trim());
                  setNewFolder('');
                }
              }}
            />
            <button
              className={styles.smallButton}
              disabled={busy || !newFolder.trim()}
              onClick={() => {
                props.onAddTrustedFolder(newFolder.trim());
                setNewFolder('');
              }}
            >
              Add
            </button>
          </div>
        </div>
        <div className={styles.groupHint}>
          Scripts the agent runs can write in trusted folders without asking. Folders inside home are saved as ~/… and apply on every workspace device. Script writes skip the Trash, so trust working folders, not your whole Documents.
        </div>
        {pickerOpen && props.onBrowseFolders ? (
          <FolderPickerSheet
            load={props.onBrowseFolders}
            onClose={() => setPickerOpen(false)}
            onChoose={folder => {
              setPickerOpen(false);
              props.onAddTrustedFolder(folder);
            }}
          />
        ) : null}
      </section>

      <button
        type="button"
        className={styles.advancedToggle}
        aria-expanded={advancedOpen}
        aria-controls="profile-advanced-settings"
        onClick={() => setAdvancedOpen(open => !open)}
      >
        <span>
          <span className={styles.advancedTitle}>Advanced settings</span>
          <span className={styles.advancedHint}>Memory and agent permissions</span>
        </span>
        <DisclosureChevron expanded={advancedOpen} />
      </button>

      {advancedOpen ? (
        <div id="profile-advanced-settings" className={styles.advancedGroups}>
          <section className={styles.group} aria-label="Memory">
            <div className={styles.groupTitle}>Memory</div>
            <div className={styles.card}>
              {active.length === 0 ? <div className={styles.emptyRow}>Nothing remembered yet.</div> : null}
              {active.map(entry => (
                <div key={entry.id} className={styles.memoryRow}>
                  <div className={styles.memoryBody}>
                    <div className={styles.memoryText}>{entry.text}</div>
                    <div className={styles.memoryMeta}>
                      {entry.kind} · p{entry.priority} · {formatRelativeTime(entry.updated_at)}
                    </div>
                  </div>
                  <div className={styles.memoryActions}>
                    <button
                      className={styles.smallButton}
                      disabled={busy}
                      onClick={() => props.onMemoryAction(entry.id, 'forget')}
                    >
                      Forget
                    </button>
                    <button
                      className={styles.smallButtonDanger}
                      disabled={busy}
                      onClick={() => {
                        if (window.confirm('Permanently delete this memory? Forget keeps it recoverable.')) {
                          props.onMemoryAction(entry.id, 'delete');
                        }
                      }}
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
            {forgotten.length > 0 ? (
              <button type="button" className={styles.linkButton} aria-expanded={forgottenOpen} onClick={() => setForgottenOpen(open => !open)}>
                {forgottenOpen ? 'Hide' : 'Show'} forgotten ({forgotten.length})
              </button>
            ) : null}
            {forgottenOpen && forgotten.length > 0 ? (
              <div className={styles.card} aria-label="Forgotten memories">
                {forgotten.map(entry => (
                  <div key={entry.id} className={styles.memoryRow}>
                    <div className={styles.memoryBody}>
                      <div className={styles.memoryTextMuted}>{entry.text}</div>
                      <div className={styles.memoryMeta}>
                        {entry.kind} · forgotten or replaced {formatRelativeTime(entry.updated_at)}
                      </div>
                    </div>
                    <div className={styles.memoryActions}>
                      <button className={styles.smallButton} disabled={busy} onClick={() => props.onMemoryAction(entry.id, 'restore')}>
                        Restore
                      </button>
                      <button
                        className={styles.smallButtonDanger}
                        disabled={busy}
                        onClick={() => {
                          if (window.confirm('Permanently delete this memory?')) {
                            props.onMemoryAction(entry.id, 'delete');
                          }
                        }}
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
            <div className={styles.groupHint}>
              Forget hides an entry (Show forgotten → Restore brings it back); Delete removes it for good. New memories come from conversations and /remember.
            </div>
          </section>

          <section className={styles.group} aria-label="Agent permissions">
            <div className={styles.groupTitle}>Agent permissions</div>
            <div className={styles.card}>
              {TOOL_KINDS.map(kind => {
                const override = detail.settings.agent?.approval?.[kind];
                return (
                  <div key={kind} className={styles.rowLine}>
                    <span className={styles.rowLabel}>
                      {TOOL_KIND_LABELS[kind]}
                      {override ? (
                        <button
                          className={styles.inheritButton}
                          disabled={busy}
                          title="Remove this profile's override; inherit the global default"
                          onClick={() => props.onPatch({ approval: { [kind]: null } })}
                        >
                          overridden — inherit
                        </button>
                      ) : (
                        <span className={styles.inheritedTag}>inherited</span>
                      )}
                    </span>
                    <SegmentedControl
                      options={APPROVAL_OPTIONS}
                      value={effective.approval[kind]}
                      onChange={mode => props.onPatch({ approval: { [kind]: mode as ApprovalMode } })}
                      aria-label={`${TOOL_KIND_LABELS[kind]} approval`}
                    />
                  </div>
                );
              })}
            </div>
            {sensitiveGrants.length > 0 ? (
              <div className={styles.card}>
                <div className={styles.rowLine}>
                  <span className={styles.rowLabel}>Sensitive folders it may read</span>
                </div>
                {sensitiveGrants.map(grant => (
                  <div key={grant} className={styles.folderRow}>
                    <code>{grant}</code>
                    <button
                      className={styles.smallButton}
                      disabled={busy}
                      onClick={() => props.onRevokeSensitiveRead(grant)}
                    >
                      Revoke
                    </button>
                  </div>
                ))}
              </div>
            ) : null}
            <div className={styles.groupHint}>
              On every device, file tools create, edit, move, and trash files inside your home without asking unless writes are set to Deny; overwritten and trashed items go to the Trash. Credential stores and browser data ask before reading, and writes outside home, to credentials, or to startup settings ask every time. Trusted folders (above) also open a folder to scripts.
            </div>
          </section>
        </div>
      ) : null}

      {props.onDelete ? (
        <section className={styles.group} aria-label="Remove profile">
          <div className={styles.groupTitle}>Danger zone</div>
          <div className={styles.dangerCard}>
            <div>
              <div className={styles.dangerTitle}>Remove this profile</div>
              <div className={styles.dangerDescription}>
                Deletes its instructions, memories, skills, and avatar. Conversation history remains stored.
              </div>
            </div>
            <button
              ref={removeTriggerRef}
              className={styles.removeProfileButton}
              aria-label="Remove profile"
              disabled={busy || Boolean(props.deleteDisabledReason)}
              title={props.deleteDisabledReason}
              onClick={() => {
                setRemoveName('');
                setRemoveOpen(true);
              }}
            >
              Remove
            </button>
          </div>
          {props.deleteDisabledReason ? (
            <div className={styles.groupHint}>{props.deleteDisabledReason}</div>
          ) : null}
        </section>
      ) : null}

      {removeOpen ? createPortal(
        <div className={styles.removeBackdrop} onClick={closeRemoveDialog}>
          <form
            ref={removeDialogRef}
            className={styles.removeDialog}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="remove-profile-title"
            aria-describedby="remove-profile-description"
            onClick={event => event.stopPropagation()}
            onSubmit={event => {
              event.preventDefault();
              if (removeConfirmed && !busy) { props.onDelete?.(); }
            }}
          >
            <div id="remove-profile-title" className={styles.removeDialogTitle}>
              Remove “{detail.name}”?
            </div>
            <div id="remove-profile-description" className={styles.removeDialogDescription}>
              Its instructions, memories, skills, and avatar will be permanently deleted.
              Conversation history will remain stored.
            </div>
            <label className={styles.removeConfirmLabel}>
              Type <strong>{detail.name}</strong> to confirm
              <input
                ref={removeInputRef}
                className={styles.removeConfirmInput}
                aria-label="Profile name confirmation"
                autoComplete="off"
                spellCheck={false}
                value={removeName}
                disabled={busy}
                onChange={event => setRemoveName(event.target.value)}
              />
            </label>
            <div className={styles.removeDialogActions}>
              <button
                type="button"
                className={styles.removeDialogCancel}
                disabled={busy}
                onClick={closeRemoveDialog}
              >
                Cancel
              </button>
              <button
                type="submit"
                className={styles.removeDialogDelete}
                disabled={busy || !removeConfirmed}
              >
                {busy ? 'Removing…' : 'Remove profile'}
              </button>
            </div>
          </form>
        </div>,
        document.body,
      ) : null}
    </div>
  );
}

function DisclosureChevron({ expanded }: { expanded: boolean }) {
  return (
    <svg
      className={styles.advancedChevron}
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden
      focusable="false"
    >
      <path
        d={expanded ? 'm5 12.5 5-5 5 5' : 'm5 7.5 5 5 5-5'}
        stroke="currentColor"
        strokeWidth="2.25"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** One instruction-file editor: textarea with Save/Revert, dirty-tracked locally. */
function FileEditor(props: { label: string; content: string; busy?: boolean; onSave: (content: string) => void }) {
  const [draft, setDraft] = useState(props.content);
  const dirty = draft !== props.content;
  return (
    <div className={styles.fileBlock}>
      <div className={styles.fileEditor}>
        <textarea
          className={styles.textarea}
          aria-label={`${props.label} content`}
          value={draft}
          disabled={props.busy}
          rows={Math.min(16, Math.max(4, draft.split('\n').length + 1))}
          onChange={event => setDraft(event.target.value)}
        />
        <div className={styles.editorActions}>
          {dirty ? <span className={styles.dirtyTag}>edited</span> : null}
          <button
            className={styles.smallButton}
            disabled={props.busy || !dirty}
            onClick={() => setDraft(props.content)}
          >
            Revert
          </button>
          <button
            className={styles.smallButtonPrimary}
            disabled={props.busy || !dirty}
            onClick={() => props.onSave(draft)}
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
