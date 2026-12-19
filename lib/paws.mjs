import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { existsSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';

import { fileURLToPath } from 'node:url';

const directory = process.env.WAITUP_PAWS_DIR || fileURLToPath(new URL('../paws/', import.meta.url));
const embedded = join(directory, 'python', 'python.exe');
const python = process.env.WAITUP_PAWS_PYTHON || (existsSync(embedded) ? embedded : 'python');

export const hasPaws = !!directory && isAbsolute(directory) && existsSync(join(directory, 'ort4.py'));

export function createPawsObserver(onSample) {
  let version, worker, watchdog, tick, pending, turn, error;
  let previous = '';
  let online = false;
  let clearing = false;
  let closed = false;

  function fail(child, message) {
    if (child !== worker) return;
    clearTimeout(watchdog);
    clearTimeout(tick);
    error = message;
    online = false;
    worker = pending = null;
    child?.kill();
    if (turn) onSample?.(turn.id, null, message);
  }

  function start() {
    if (closed || worker) return;
    error = null;
    const unavailable = '小爪爪不可用，请检查 Python 环境与本地权重。';
    if (!directory || !isAbsolute(directory) || !existsSync(join(directory, 'ort4.py'))) {
      error = unavailable;
      return;
    }
    try {
      worker = spawn(python, [...(python === embedded ? ['-I'] : []), '-B', '-X', 'utf8', '-u', 'ort4.py'], {
        cwd: directory, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'],
      });
    } catch {
      error = unavailable;
      return;
    }
    const child = worker;
    const lost = () => fail(child, unavailable);
    child.on('error', lost);
    child.on('exit', lost);
    child.stdin.on('error', lost);
    child.stdout.on('error', lost);
    watchdog = setTimeout(lost, 90000);
    createInterface({ input: child.stdout }).on('line', line => {
      if (child !== worker) return;
      clearTimeout(watchdog);
      try {
        const result = JSON.parse(line);
        if (!online && result.ready) {
          version = result.version;
          online = true;
        } else {
          const job = pending;
          pending = null;
          if (job?.turn && job.turn === turn) {
            if (!result.semantic || !result.continuation || !['speak', 'hold', 'wait'].includes(result.action) ||
                !Number.isFinite(result.confusion) || typeof result.needs_review !== 'boolean') {
              turn.failure = '本轮推理失败';
              onSample?.(turn.id, null, turn.failure);
              return;
            }
            // An edit during inference invalidates a pending reply decision.
            if (turn.lastEdit !== job.lastEdit || turn.telemetry !== (job.sample.typing !== null)) {
              pump();
              return;
            }
            turn.failure = null;
            turn.result = { ...result, ...job.sample, version };
            onSample?.(turn.id, turn.result);
            if (turn.finishedAt && job.at >= turn.finishedAt) return;
            if (!turn.finishedAt && turn.lastEdit === job.lastEdit) {
              tick = setTimeout(pump, 500);
              return;
            }
          }
        }
        pump();
      } catch {
        lost();
      }
    });
  }

  // Only one in-flight request. Superseded turns are discarded, never queued.
  function pump() {
    clearTimeout(tick);
    if (!online || pending || (!turn && !clearing)) return;
    const child = worker;
    let payload;
    if (clearing) {
      clearing = false;
      pending = { turn: null };
      payload = { clear: true };
    } else {
      const now = Date.now();
      if (turn.idle && now - turn.sent >= 30000) turn.finishedAt ??= now;
      const at = turn.finishedAt ?? now;
      const elapsed = Math.max(0, at - turn.sent) / 1000;
      const typing = turn.telemetry ? at - turn.lastEdit <= 1500 : null;
      pending = { turn, at, lastEdit: turn.lastEdit, sample: {
        elapsed, typing, observedAt: new Date(at).toISOString(), turnId: turn.id,
      } };
      payload = {
        previous: turn.previous, messages: turn.messages, gaps: turn.gaps, elapsed,
        typing_ages: turn.telemetry ? turn.edits.map(t => (at - t) / 1000) : null,
      };
    }
    watchdog = setTimeout(() => fail(child, '小爪爪推理超时'), 10000);
    child.stdin.write(JSON.stringify(payload) + '\n');
  }

  function observe({ turn: id, phase, confirmedCount, waitingForRelease }, last) {
    if (closed) return;
    if (!confirmedCount) {
      previous = '';
      turn = null;
      clearing = online;
      pump();
      return;
    }
    if (last.role === 'assistant') {
      previous = last.text.slice(-4096);
      if (turn) {
        turn.answered = true;
        turn.finishedAt ??= Date.now();
        pump();
      }
      return;
    }
    if (turn?.id !== id) {
      const sent = Date.now();
      const prior = turn && !turn.answered ? turn : null;
      turn = {
        id, sent, previous, lastEdit: -Infinity, edits: [], telemetry: false,
        // Keep one observation for the monitor without polling an indefinite wait.
        finishedAt: waitingForRelease ? sent : null,
        messages: [...(prior?.messages ?? []), last.text].slice(-32),
        gaps: prior ? [...prior.gaps, (sent - prior.sent) / 1000].slice(-31) : [],
      };
      start();
      pump();
    }
    if (phase !== 'idle' && turn.idle) {
      // A retry needs a fresh sample, not the previous attempt's pending job.
      turn = { ...turn, idle: false, finishedAt: null, failure: null, result: null };
      start();
      pump();
    }
    turn.idle = phase === 'idle';
    if (error) onSample?.(id, null, error);
  }

  return {
    start,
    observe,
    typing(id, edit) {
      if (!turn || turn.id !== id || turn.finishedAt) return;
      turn.telemetry = true;
      if (edit) {
        turn.lastEdit = Date.now();
        turn.edits.push(turn.lastEdit);
        if (turn.edits.length > 100) turn.edits.shift();
      }
      pump();
    },
    snapshot() {
      if (error || turn?.failure) return { status: 'error', error: error || turn.failure };
      if (turn?.result) return { ...turn.result, status: 'ready', finished: Boolean(turn.finishedAt) };
      return { version, status: online && !turn ? 'idle' : 'loading' };
    },
    stop() {
      closed = true;
      clearTimeout(tick);
      clearTimeout(watchdog);
      worker?.kill();
      worker = null;
      online = false;
    },
  };
}
