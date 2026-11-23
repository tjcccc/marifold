import { useCallback, useEffect, useState } from 'react';
import type { ApiClient } from '../../api/client';
import { getDeviceExecution, turnOffFullAccess, type DeviceExecutionView } from '../../api/misc';
import { CopyButton } from '../../components/CopyButton';
import styles from './SystemPages.module.css';

const enableCommand = (profile: string) => `marifold execution mode full --profile ${profile}`;

export interface DevicePageProps {
  /** The service serving this page, never a workspace host: the setting is this device's own. */
  client: ApiClient;
}

/** Per-profile full access on the device serving the page. It shows each mode
 * and turns a profile off; turning one on stays a local command
 * (docs/device-execution.md). */
export function DevicePage({ client }: DevicePageProps) {
  const [view, setView] = useState<DeviceExecutionView>();
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState<string>();

  const refresh = useCallback(async () => {
    try {
      setView(await getDeviceExecution(client));
      setProblem(undefined);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    }
  }, [client]);

  useEffect(() => { void refresh(); }, [refresh]);

  async function turnOff(profile: string): Promise<void> {
    setBusy(profile);
    try {
      setView(await turnOffFullAccess(client, profile));
      setProblem(undefined);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(undefined);
    }
  }

  const device = view?.device ?? 'this device';

  return (
    <div className={styles.page}>
      <header className={styles.pageHeader}>
        <div>
          <div className={styles.pageTitle}>This device</div>
          <div className={styles.pageSub}>
            {view ? `${view.device} · ` : ''}Settings that stay on this device. Other workspace devices never see or change them.
          </div>
        </div>
      </header>

      {problem ? <div className={styles.problem} role="alert">{problem}</div> : null}

      <section className={styles.card} aria-label="Full access">
        <div className={styles.cardTitle}>Full access</div>
        {view ? view.profiles.map(({ name, mode }) => (
          <div className={styles.fieldRow} key={name}>
            <span className={styles.fieldLabel}>{name}</span>
            <div className={styles.fieldEdit}>
              {mode === 'full' ? (
                <>
                  <span className={styles.fieldStatic}>On</span>
                  <button className={styles.saveAction} disabled={busy !== undefined} onClick={() => void turnOff(name)}>
                    {busy === name ? 'Turning off…' : 'Turn off'}
                  </button>
                </>
              ) : (
                <>
                  <span className={styles.optionName}>{enableCommand(name)}</span>
                  <CopyButton text={enableCommand(name)} label="Copy" variant="text" className={styles.saveAction} />
                </>
              )}
            </div>
          </div>
        )) : (
          <div className={styles.fieldRow}>
            <span className={styles.fieldStatic}>Checking…</span>
          </div>
        )}
        <div className={styles.cardNote}>
          {`Profiles without full access run commands in a sandbox: no network, no control of other apps, and writes only to their own folders. With full access, a profile may ask to run a command on ${device} as your account, with its files, network and apps; you approve each command. The default profile has it unless turned off. To turn a profile on, run its command above in Terminal on ${device}; it cannot be turned on from a browser, so nothing that reaches this page can grant itself that access. Other workspace devices never get full access here. Turning a profile off stops its new full-access commands; ones already running finish.`}
        </div>
      </section>
    </div>
  );
}
