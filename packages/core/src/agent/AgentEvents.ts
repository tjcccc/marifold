import type { JSONValue } from '@priest-ai/core';
import type { TaskPlanItem, TaskStatus, TaskStepStatus } from '../tasks/TaskStore';
import type { ApprovalRequest } from './ApprovalPolicy';
import type { AgentToolKind } from './ToolRegistry';
import type { UserInputRequest, UserInputResponse } from './UserInput';
import type { RunArtifact } from './RunArtifacts';

/** Token usage accumulated over an agent run's model calls (optional planning
 * and loop turns), as reported by the provider. Fields are undefined when the
 * provider does not report usage (e.g. some local models). */
export interface AgentUsage {
  /** Summed over every model call in the run (billing). */
  inputTokens?: number;
  /** Largest single call's input: how full the context got (the gauge). */
  contextTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  /** Portion of inputTokens served from the provider's prompt cache, when reported. */
  cachedInputTokens?: number;
  /** Portion of outputTokens used for provider reasoning, when reported. */
  reasoningTokens?: number;
  estimatedCostUSD?: number;
}

/**
 * Renderer-agnostic agent run events. This union is the contract the CLI, TUI,
 * Web UI, service API, and future clients consume,
 * so keep payloads self-describing and free of terminal formatting.
 */
export type AgentEvent =
  | { type: 'status'; taskId: string; status: TaskStatus }
  | { type: 'plan'; taskId: string; plan: TaskPlanItem[] }
  | { type: 'step'; taskId: string; stepId: string; text: string; status: TaskStepStatus }
  | {
      type: 'text';
      text: string;
      /** `progress` is model commentary before a tool call; `final` is the
       * completed answer. Omitted events from older clients are final. */
      phase?: 'progress' | 'final';
    }
  /** Provider-supplied safe reasoning summary. Opaque/private reasoning state
   * never crosses the renderer contract. */
  | { type: 'reasoning'; summary: string }
  /** User guidance queued mid-run (`/btw` or a service steer call), emitted
   * when the runner drains it — so every attached client sees it in context. */
  | { type: 'steering'; taskId: string; text: string }
  | {
      type: 'tool_request';
      call: {
        id: string;
        tool: string;
        kind: AgentToolKind;
        input: Record<string, JSONValue>;
        summary: string;
      };
    }
  | { type: 'approval_request'; request: ApprovalRequest }
  | { type: 'approval_decision'; requestId: string; approved: boolean; source: 'policy' | 'user'; reason?: string }
  | { type: 'user_input_request'; request: UserInputRequest }
  | { type: 'user_input_response'; response: UserInputResponse }
  /** What a running tool call is waiting on, when that is not the call itself. */
  | { type: 'tool_progress'; callId: string; text: string }
  | { type: 'tool_result'; callId: string; tool: string; summary: string; isError: boolean }
  /** A regular file generated under the isolated run output directory. The
   * opaque id is resolved by the hosting transport; host paths never cross. */
  | { type: 'artifact'; artifact: RunArtifact }
  /** A profile saved a bundle to the artifact library (docs/artifacts.md),
   * not a run output; clients load the rest from the library. */
  | { type: 'artifact_saved'; artifact: { id: string; title: string; kind: 'html' | 'markdown'; version: number } }
  /** @deprecated Kept for wire/source compatibility with pre-v0.24.2 runners.
   * Current runners verify observable behavior through normal tool calls and
   * never emit a separate model-authored self-grade. */
  | { type: 'verification'; passed: boolean; notes: string }
  | { type: 'error'; code: string; message: string }
  /** The session's older turns are being folded into its summary, after the
   * turn was saved and before `done`; `summarizedTurns` counts covered turns.
   * `skipped`: every turn is already summarized or still in the kept tail. */
  | { type: 'compaction'; status: 'running' | 'completed' | 'skipped' | 'failed'; summarizedTurns?: number; message?: string }
  /** Emitted by the run registry just before `done` when the next profile of a
   * project turn answers the same message: follow run `runId` for its events. */
  | { type: 'handoff'; runId: string; profile: string }
  | { type: 'done'; taskId: string; status: TaskStatus; summary?: string; usage?: AgentUsage };
