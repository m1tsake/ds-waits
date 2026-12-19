import assert from 'node:assert/strict';

const inputs = process.env.WAITUP_TEST_AUTO === '1' ? ['关于这个项目', '怎么启动？'] : ['等我说可以了你再回答', '第二条测试消息', '可以了'];

export default {
  name: 'waitup-test',
  inject: ['llm'],
  apply(ctx) {
    let calls = 0;
    const model = { provider: 'waitup-local', id: 'echo', name: 'Echo' };
    ctx.llm.registerAdapter([model.provider], {
      providerRetryPolicy: () => undefined,
      providerInfo: id => ({ id, name: 'WAITUP local' }),
      resolveModel: () => model,
      listModels: () => [model],
      prepareCall: () => ({
        model,
        async *stream(request) {
          assert.equal(++calls, 1);
          const users = request.messages.filter(m => m.source?.kind === 'user');
          assert.deepEqual(users.map(m => m.content[0].text), inputs);
          assert.equal(new Set(users.map(m => m.id)).size, inputs.length);
          yield { type: 'text-delta', index: 0, text: 'WAITUP_SMOKE_OK' };
          yield { type: 'finish', reason: 'stop' };
        },
      }),
    });
    ctx.on('agent/created', ({ agent }) => {
      const follow = text => agent.followup({
        id: crypto.randomUUID(), role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text }],
      });
      setTimeout(() => follow(inputs[1]), 180);
      if (inputs[2]) setTimeout(() => follow(inputs[2]), 1100);
    });
    ctx.on('agent/pre-step', async ({ agent, step, modelSelection }, next) => {
      assert.equal(modelSelection.provider, model.provider);
      if (step !== 1) return next();
      const decision = await next();
      assert.deepEqual(decision.messages.filter(m => m.source.kind === 'user').map(m => m.content[0].text), inputs);
      assert.equal(agent.inbox.hasPending, false);
      return decision;
    });
  },
};
