import { setTimeout as sleep } from 'node:timers/promises';
import { createPawsObserver } from './lib/paws.mjs';
import { updateReleasePhrase } from './lib/release.mjs';

function plain(message) {
  return message.source?.kind === 'user' && message.role === 'user' &&
    message.content?.length > 0 && message.content.every(part => part.type === 'text');
}

export function createGate({ quietMs = 700, maxWaitMs = 8000, paws = true, quickQuestions = false,
  commands = true, holdText = "先别回", releaseText = "可以了" } = {},
  { review, onWait, observer = createPawsObserver, log = console.error, now = () => performance.now(), pause = sleep } = {}) {
  if (!Number.isInteger(quietMs) || quietMs < 0 || !Number.isInteger(maxWaitMs) || maxWaitMs < quietMs)
    throw new Error('WAITUP requires 0 <= quietMs <= maxWaitMs (integer milliseconds)');

  return async function gate({ agent, messages, signal, step, turn }, next) {
    const inbox = agent.inbox;
    if (step !== 1 || !messages.length || !messages.every(plain) ||
        typeof inbox?.claim !== 'function') return next();

    let release = null, quick = false, count = 0, last, sample, worker;
    let request, verdict, custom = false;
    let force = false, closed = false, unregister;
    const texts = [];
    function accept(message) {
      request?.abort();
      request = verdict = null;
      const text = message.content.map(part => part.text).join('');
      texts.push(text);
      const previous = release;
      const line = text.trim();
      if (commands) {
        if (release && line === release) { release = null; custom = false; }
        else if (!release && line && line === holdText.trim() && releaseText.trim() && line !== releaseText.trim())
          { release = releaseText.trim(); custom = true; }
        else if (!custom) release = updateReleasePhrase(release, text);
      }
      quick = (previous && !release) || quickQuestions && /[？?]$/u.test(line);
      last = now();
      count++;
      sample = null;
      if (release !== previous) log(release ? '[WAITUP] waiting for release' : '[WAITUP] released');
      if ((release || quick) && worker) {
        worker.stop();
        worker = null;
      }
      if (paws && !release && !quick) {
        worker ??= observer((id, result, error) => {
          if (id === count) sample = error ? { action: 'unavailable' } : result;
        });
        worker.observe({ turn: count, confirmedCount: count, phase: 'waiting' }, { role: 'user', text });
      }
    }

    try {
      signal.throwIfAborted();
      messages.forEach(accept);
      unregister = onWait?.(() => {
        if (closed || signal.aborted || force) return false;
        force = true;
        request?.abort();
        return true;
      });
      for (;;) {
        signal.throwIfAborted();
        // DSH claims all steering messages before one queued prompt. Never
        // dequeue an attachment, tool event or retry as a text continuation.
        const pending = [...inbox.nextStep, ...inbox.nextTurn.slice(0, 1)];
        if (pending.length && pending.every(plain)) {
          const extra = inbox.claim('next-turn', turn);
          messages.push(...extra);
          extra.forEach(accept);
          continue;
        }
        // Drain already submitted text first. No synthetic release prompt.
        if (force) {
          log(`[WAITUP] immediate admitted=${count}`);
          break;
        }
        if (pending.length && release) {
          throw new Error('WAITUP 等待口令期间收到非文本输入，请停止后重新提交。');
        }
        const elapsed = now() - last;
        if (review && !release && !quick && !request && !pending.length && elapsed >= quietMs && elapsed < maxWaitMs) {
          const current = request = new AbortController();
          log('[WAITUP] review started');
          review([...texts], current.signal).then(result => {
            if (!current.signal.aborted) {
              verdict = result;
              log('[WAITUP] review ' + result);
            }
          }).catch(() => {
            if (!current.signal.aborted) {
              log('[WAITUP] review unavailable');
              verdict = 'unavailable';
            }
          });
        }
        const ready = quick || (review ? verdict === 'speak' || verdict === 'unavailable'
          : !paws || sample?.action === 'speak' || sample?.action === 'unavailable');
        if (!release && (pending.length || elapsed >= maxWaitMs || (elapsed >= quietMs && ready))) {
          log(`[WAITUP] admitted=${count} paws=${sample?.action ?? (paws ? 'loading' : 'off')} quiet=${Math.round(elapsed)}ms`);
          break;
        }
        await pause(75, undefined, { signal });
      }
    } finally {
      closed = true;
      request?.abort();
      worker?.stop();
      unregister?.();
      if (signal.aborted) log('[WAITUP] cancelled');
    }
    return next();
  };
}
