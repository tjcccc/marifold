// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../../src/api/client';
import { usePromptQueue } from '../../src/screens/agent/usePromptQueue';
import { createThreadState } from '../../src/state/thread';

afterEach(cleanup);

describe('usePromptQueue', () => {
  it('sends a queued prompt with its picked artifacts once the reply ends', async () => {
    const send = vi.fn(async () => true);
    const thread = createThreadState();
    const { result, rerender } = renderHook(({ busy }) => usePromptQueue({} as ApiClient, thread, busy, send, vi.fn()), { initialProps: { busy: true } });
    await act(async () => { await result.current.enqueue('update @[Report]', undefined, ['artifact1']); });
    expect(send).not.toHaveBeenCalled();
    await act(async () => { rerender({ busy: false }); });
    expect(send).toHaveBeenCalledWith('update @[Report]', ['artifact1']);
  });
});
