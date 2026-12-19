import { review } from './lib/review.mjs';
import { hasPaws } from './lib/paws.mjs';
import { createRequire } from 'node:module';
import { createGate } from './index.mjs';

// Use the schema implementation shipped with the running Harness.
const host = createRequire(process.argv[1]);
const schema = host('@deepseek-ai/schemastery');
const z = schema.default ?? schema;
export const inject = ['llm'];
export const name = 'ds-waits';
export const Config = z.object({
  enabled: z.boolean().default(true).volatile(),
  quietMs: z.number().min(0).max(30000).step(1).default(700).volatile(),
  maxWaitMs: z.number().min(0).max(120000).step(1).default(8000).volatile(),
  mode: z.string().default('auto').volatile(),
  quickQuestions: z.boolean().default(false).volatile(),
  commands: z.boolean().default(true).volatile(),
  holdText: z.string().default('先别回').volatile(),
  releaseText: z.string().default('可以了').volatile(),
});
export function apply(ctx, refs) {
  ctx.on('agent/pre-step', (payload, next) => {
    const config = Object.fromEntries(Object.entries(refs).map(([k, ref]) => [k, ref.get()]));
    if (!config.enabled) return next();
    // Snapshot volatile values once per turn, including the release phrase.
    const mode = config.mode === 'auto' ? (hasPaws ? 'local' : 'dsh') : config.mode;
    const cloud = mode === 'dsh' || mode === 'key';
    return createGate({
      ...config, paws: mode === 'local', maxWaitMs: Math.max(config.quietMs, config.maxWaitMs),
    }, { review: cloud ? (texts, signal) => review(ctx, payload, mode, texts, signal) : null })(payload, next);
  });
  console.error('[WAITUP] agent/pre-step ready');
}
