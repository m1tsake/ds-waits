import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGate } from '../index.mjs';

const user = text => ({ role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text }] });

function fixture(text, action = 'speak', config = {}, review) {
  const abort = new AbortController();
  const inbox = {
    nextTurn: [], nextStep: [],
    claim(target, turn) {
      assert.equal(target, 'next-turn');
      assert.equal(turn, 4);
      return [...this.nextStep.splice(0), ...this.nextTurn.splice(0, 1)];
    },
  };
  const payload = { agent: { inbox }, turn: 4, step: 1, signal: abort.signal, messages: [user(text)] };
  const state = { at: 0, calls: 0, stopped: 0, abort, inbox, payload };
  state.run = (tick = () => {}) => createGate({ quietMs: 150, maxWaitMs: 450, ...config }, { review,
    onWait(proceed) { state.proceed = proceed; return () => { state.removed = true; }; },
    log() {},
    now: () => state.at,
    pause: async ms => {
      state.at += ms;
      assert.ok(state.at < 3000);
      tick(state.at);
    },
    observer: receive => ({
      observe({ turn }) { receive(turn, { action }, action === 'error' ? 'offline' : null); },
      stop() { state.stopped++; },
    }),
  })(payload, () => ++state.calls);
  return state;
}

test('steer and queue retain DSH claim order and restart the quiet interval', async () => {
  const f = fixture('a');
  await f.run(t => {
    if (t === 75) {
      f.inbox.nextStep.push(user('b'));
      f.inbox.nextTurn.push(user('c'), user('d'));
    }
  });
  assert.deepEqual(f.payload.messages.map(m => m.content[0].text), ['a', 'b', 'c', 'd']);
  assert.deepEqual([f.at, f.calls, f.stopped], [225, 1, 1]);
});

test('explicit wait outlives timeout until a standalone release', async () => {
  const f = fixture('等我说可以了你再回答');
  await f.run(t => {
    if (t === 75) f.inbox.nextTurn.push(user('还没可以了'));
    if (t === 900) f.inbox.nextTurn.push(user('可以了'));
  });
  assert.equal(f.at, 1050);
  assert.equal(f.calls, 1);
});

for (const action of ['wait', 'hold', 'error']) test('bounded fallback ' + action, async () => {
  const f = fixture('hello', action);
  await f.run();
  assert.equal(f.at, action === 'error' ? 150 : 450);
  assert.equal(f.calls, 1);
});

test('abort stops PAWS without calling model or consuming queued text', async () => {
  const f = fixture('hello');
  await assert.rejects(f.run(() => {
    f.inbox.nextTurn.push(user('new'));
    f.abort.abort();
  }), { name: 'AbortError' });
  assert.deepEqual([f.calls, f.stopped, f.inbox.nextTurn.length], [0, 1, 1]);
});

test('attachments stay queued and later steps bypass WAITUP', async () => {
  const f = fixture('a');
  f.inbox.nextTurn.push({ ...user('b'), content: [{ type: 'image' }] });
  await f.run();
  assert.equal(f.inbox.nextTurn.length, 1);
  f.payload.step++;
  await f.run();
  assert.deepEqual([f.at, f.calls, f.stopped], [0, 2, 1]);
});

test('custom commands require exact release and skip cloud on explicit release', async () => {
  let calls=0;
  const f=fixture('等等','speak',{paws:false,holdText:'等等',releaseText:'开讲'},async()=>{calls++;});
  await f.run(t=>{
    if(t===150) f.inbox.nextTurn.push(user('可以了'));
    if(t===750) f.inbox.nextTurn.push(user('开讲'));
  });
  assert.deepEqual([calls,f.at,f.calls],[0,900,1]);
});

test('WAIT asks once per unchanged batch, new messages can release it', async () => {
  const seen=[];
  const f=fixture('a','speak',{paws:false},async texts=>{
    seen.push(texts);
    return texts.length===1?'wait':'speak';
  });
  await f.run(t=>{if(t===375)f.inbox.nextTurn.push(user('b'));});
  assert.deepEqual(seen,[['a'],['a','b']]);
  assert.equal(f.calls,1);
  assert.equal(f.at,600);
});

test('superseded reviews are cancelled, stale SPEAK cannot override WAIT', async () => {
  let first, finish;
  const f=fixture('a','speak',{paws:false},(texts, signal)=>{
    if(texts.length===1) {
      first=signal;
      return new Promise(r=>{finish=r;});
    }
    return Promise.resolve('wait');
  });
  await f.run(t=>{
    if(t===225) f.inbox.nextTurn.push(user('b'));
    if(t===300) finish('speak');
  });
  assert.ok(first.aborted);
  assert.equal(f.at,675);
});

test('question shortcut bypasses review',async()=>{
  let calls=0;
  const f=fixture('好吗？','wait',{paws:false,quickQuestions:true},async()=>{calls++;});
  await f.run();
  assert.deepEqual([calls,f.at],[0,150]);
});

test('provider failure returns to normal conversation without another request',async()=>{
  let calls=0;
  const f=fixture('hello','wait',{paws:false},async()=>{calls++;throw Error('offline');});
  await f.run();
  assert.deepEqual([calls,f.calls],[1,1]);
  assert.ok(f.at>=150 && f.at<450);
});

test('stopping during review cancels the request without admitting messages',async()=>{
  let current;
  const f=fixture('a','speak',{paws:false},async(_,signal)=>{current=signal;return 'wait';});
  await assert.rejects(f.run(t=>{if(t===225)f.abort.abort();}),{name:'AbortError'});
  assert.ok(current.aborted);
  assert.equal(f.calls,0);
});

import { review } from '../lib/review.mjs';
test('independent API credentials stay out of the prompt',async t=>{
  const ctx={get:name=>{assert.equal(name,'credentials');return {
    resolve: async ref=>{assert.equal(ref,'DS_WAITS_API_KEY');return {value:'test-only-secret'};}
  };}};
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(url,'https://api.deepseek.com/chat/completions');
    assert.equal(options.headers.Authorization,'Bearer test-only-secret');
    assert.equal(options.redirect,'error');
    assert.ok(!options.body.includes('test-only-secret'));
    return Response.json({choices:[{message:{content:'WAIT'}}]});
  });
  assert.equal(await review(ctx,{},'key',['a'],new AbortController().signal),'wait');
});

test('dsh review uses a dedicated stream, no history or tool definitions',async()=>{
  const ctx={llm:{prepareCall:async config=>({config,async *stream(opts){
    assert.equal(opts.provider,'deepseek-account');
    assert.equal(opts.purpose,'ds-waits');
    assert.equal(opts.messages.length,1);
    assert.deepEqual(JSON.parse(opts.messages[0].content[0].text),['a','b']);
    assert.equal(opts.tools,undefined);
    yield {type:'text-delta',text:'SPEAK'};
    yield {type:'block-end',block:{type:'text',text:'SPEAK'}};
    yield {type:'finish',reason:{kind:'stop'}};
  }})}};
  const p={agent:{session:{id:'example'}},modelSelection:{provider:'deepseek-account'}};
  assert.equal(await review(ctx,p,'dsh',['a','b'],new AbortController().signal),'speak');
});

test('immediate answer drains the inbox once without adding release text', async () => {
  const f = fixture('先别回');
  await f.run(() => {
    f.inbox.nextStep.push(user('1+2？'));
    assert.equal(f.proceed(), true);
    assert.equal(f.proceed(), false);
  });
  assert.deepEqual(f.payload.messages, [user('先别回'), user('1+2？')]);
  assert.deepEqual([f.at, f.calls, f.removed], [75, 1, true]);
});

test('immediate answer cancels pending review and preserves the original turn', async () => {
  let signal;
  const f = fixture('hello', 'wait', {paws:false}, (_, s) => {
    signal = s;
    return new Promise(()=>{});
  });
  await f.run(t => { if (t===225) f.proceed(); });
  assert.ok(signal.aborted);
  assert.deepEqual([f.at, f.calls, f.removed], [225, 1, true]);
});

test('an expired action cannot advance another turn and stop still wins', async () => {
  const f = fixture('hello', 'hold');
  await f.run();
  assert.equal(f.proceed(), false);
  const g = fixture('先别回');
  await assert.rejects(g.run(()=>{ g.proceed(); g.abort.abort(); }), {name:'AbortError'});
  assert.equal(g.removed, true);
  assert.equal(g.calls, 0);
});
