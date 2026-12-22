import type { SudoResponse } from '../../api/types';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { RunApprovalAction, UserInputSubmission } from '../../api/types';
import { formatElapsed, formatRunDuration } from '../../lib/format';
import type { RunCardState } from '../../state/thread';
import { ApprovalSheet } from './ApprovalSheet';
import { QuestionSheet } from './QuestionSheet';
import styles from './RunCard.module.css';

export interface RunCardProps {
  children?: ReactNode;
  run: RunCardState;
  onCancel: () => void;
  onAnswer: (requestId: string, action: RunApprovalAction, sudoResponse?: SudoResponse) => void;
  onSubmitInput?: (requestId: string, submission: UserInputSubmission) => void;
  onToggle: () => void;
}

/** A live agent run inline in the thread (design "THE RUN" + 1b edge states):
 * status line with elapsed + Cancel, plan checklist, folding tool rows,
 * steering pills, the approval sheet, and the collapsed ✓ footer. */
export function RunCard({ children, run, onCancel, onAnswer, onSubmitInput, onToggle }: RunCardProps) {
  const running = run.status === 'running';
  const showDetails = running || !run.collapsed;

  return (
    <div className={running ? styles.cardRunning : styles.card}>
      {running ? (
        <div className={styles.statusLine}>
          <span className={styles.spinner} aria-hidden />
          <span className={styles.statusText}>
            {run.approval
              ? 'Waiting for your approval'
              : run.userInput
                ? 'Waiting for your answers'
                : `Working — ${activity(run)}`}
          </span>
          <Elapsed startedAt={run.startedAt} />
          <button className={styles.cancel} onClick={onCancel}>
            Cancel
          </button>
        </div>
      ) : (
        <button className={styles.footerLine} onClick={onToggle}>
          <span className={statusGlyphClass(run)}>{statusGlyph(run)}</span>
          <span className={styles.footerText}>{footerText(run)}</span>
          <span className={styles.footerToggle}>{run.collapsed ? 'Show ⌄' : 'Hide ⌃'}</span>
        </button>
      )}

      {showDetails ? (
        <div className={styles.details}>
          {children}
          {run.plan && run.plan.length > 0 ? (
            <ul className={styles.plan}>
              {run.plan.map(step => (
                <li key={step.id} className={styles.planStep}>
                  <span className={step.status === 'completed' ? styles.stepDone : styles.stepPending} aria-hidden>
                    {step.status === 'completed' ? '✓' : step.status === 'in_progress' ? '›' : '○'}
                  </span>
                  {step.text}
                </li>
              ))}
            </ul>
          ) : null}

          {run.rows.length > 0 ? (
            <div className={styles.rows}>
              {run.rows.map(row => (
                <div key={row.callId} className={styles.toolRow}>
                  <span
                    className={row.isError ? styles.rowError : row.phase === 'done' ? styles.rowDone : styles.rowRunning}
                    aria-hidden
                  >
                    {row.isError ? '✕' : row.phase === 'done' ? '✓' : '→'}
                  </span>
                  <span className={styles.rowTool}>{row.tool}</span>
                  <span className={styles.rowSummary}>{row.phase === 'running' && row.progress ? row.progress : row.summary}</span>
                </div>
              ))}
            </div>
          ) : null}

          {run.steering.map((text, index) => (
            <div key={index} className={styles.steeringPill}>
              Queued message read — “{text}”
            </div>
          ))}

          {run.denials.map((reason, index) => (
            <div key={index} className={styles.denial}>
              Denied: {reason}
            </div>
          ))}

          {run.errors.map((error, index) => (
            <div key={index} className={styles.error}>
              {error.code}: {error.message}
            </div>
          ))}

          {run.inputResponses.map(({ request, response }) => (
            <div key={response.requestId} className={styles.answers}>
              {response.answers.map(answer => (
                <div key={answer.questionId} className={styles.answerRow}>
                  <span className={styles.answerQuestion}>
                    {request.questions.find(question => question.id === answer.questionId)?.question ?? answer.questionId}
                  </span>
                  <span className={styles.answerValue}>{answer.value}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
      ) : null}

      {run.approval ? (
        <ApprovalSheet
          request={run.approval}
          busy={run.approvalBusy}
          onAnswer={(action, sudoResponse) => onAnswer(run.approval!.id, action, sudoResponse)}
        />
      ) : null}

      {run.userInput ? (
        <QuestionSheet
          key={run.userInput.id}
          request={run.userInput}
          busy={run.userInputBusy}
          onSubmit={submission => onSubmitInput?.(run.userInput!.id, submission)}
        />
      ) : null}

    </div>
  );
}

function Elapsed({ startedAt }: { startedAt: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const started = Date.parse(startedAt);
  return <span className={styles.elapsed}>{Number.isFinite(started) ? formatElapsed(now - started) : ''}</span>;
}

function activity(run: RunCardState): string {
  const runningRow = run.rows.findLast(row => row.phase === 'running');
  if (runningRow) { return runningRow.progress ?? runningRow.summary; }
  const step = run.plan?.find(item => item.status === 'in_progress');
  if (step) { return step.text.toLowerCase(); }
  const lastRow = run.rows.at(-1);
  if (lastRow) { return lastRow.summary; }
  return 'thinking…';
}

function statusGlyph(run: RunCardState): string {
  switch (run.status) {
    case 'completed':
      return '✓';
    case 'cancelled':
      return '◼';
    case 'failed':
      return '✕';
    case 'blocked':
      return '◔';
    default:
      return '·';
  }
}

function statusGlyphClass(run: RunCardState): string {
  switch (run.status) {
    case 'completed':
      return styles.glyphOk;
    case 'failed':
      return styles.glyphError;
    default:
      return styles.glyphNeutral;
  }
}

function footerText(run: RunCardState): string {
  const toolCount = run.rows.length;
  const tools = toolCount > 0 ? ` · ${toolCount} tool ${toolCount === 1 ? 'action' : 'actions'}` : '';
  const fileCount = run.artifacts.length;
  const files = fileCount > 0 ? ` · ${fileCount} generated ${fileCount === 1 ? 'file' : 'files'}` : '';
  switch (run.status) {
    case 'completed':
      return `Ran ${durationText(run)}${tools}${files}`;
    case 'cancelled':
      return `Cancelled after ${durationText(run)}${tools}${files}`;
    case 'failed':
      return `Failed after ${durationText(run)}${tools}${files}`;
    case 'blocked':
      return `Blocked${run.summary ? ` — ${run.summary}` : ''}${tools}${files}`;
    default:
      return run.status;
  }
}

function durationText(run: RunCardState): string {
  return formatRunDuration(run.startedAt, run.finishedAt);
}
