window.__ModuleLoader__.load({
  id: 'ds-waits',
  factory(require) {
    const { createElement: h, useState, useEffect, useSyncExternalStore } = require('react');
    const ns = 'ds-waits', keyRef = 'DS_WAITS_API_KEY';
    const presets = [['快一点',350,3000], ['均衡',700,8000], ['多等一会',1500,15000]];
    const modes = [
      ['auto','自动选择'], ['local','仅用小爪爪 · PAWS'], ['dsh','DeepSeek · 沿用 dsh'],
      ['key','DeepSeek · 独立 API Key'], ['timer','只按时间等待'],
    ];
    const css = `
    .dsw-pref{font-size:14px;line-height:1.55;color:var(--dsw-alias-label-primary);max-width:740px;padding:12px 0 32px;--line:var(--dsw-alias-border-l2,#8885);--accent:var(--dsw-alias-state-business-primary,#3571ca)}
    .dsw-pref *{box-sizing:border-box}
    .dsw-pref h3{font-size:15px;font-weight:600;margin:0 0 5px}
    .dsw-pref section{padding:18px 0;border-bottom:1px solid var(--line)}
    .dsw-pref p{font-size:13px;color:var(--dsw-alias-label-secondary);margin:6px 0 10px;line-height:1.65}
    .dsw-pref .row{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:9px 0}
    .dsw-pref .spread{justify-content:space-between}
    .dsw-pref button,.dsw-pref input,.dsw-pref select{font:inherit;font-size:13px;color:inherit;background:var(--dsw-alias-bg-layer-3,transparent);border:1px solid var(--line);padding:7px 11px;border-radius:8px;max-width:100%}
    .dsw-pref select{min-width:210px}
    .dsw-pref input:not([type=checkbox]){width:100%;margin-top:5px}
    .dsw-pref input[type=checkbox]{accent-color:var(--accent);width:16px;height:16px;margin:0}
    .dsw-pref button,.dsw-pref select,.dsw-pref label{cursor:pointer}
    .dsw-pref button:hover,.dsw-pref button[aria-pressed=true]{border-color:var(--accent);color:var(--accent)}
    .dsw-pref button.primary{background:var(--accent);color:white;border-color:transparent}
    .dsw-pref :disabled{opacity:.55;cursor:default}
    .dsw-pref .pair{flex:1 1 160px;min-width:0;font-size:13px}
    .dsw-pref .note{background:var(--dsw-alias-bg-layer-2,#8881);border-radius:8px;padding:10px 12px}
    .dsw-pref [role=status]{font-size:13px}
    .dsw-pref .error{color:var(--dsw-alias-state-error,#c44136)}
    `;
    function apply(ctx) {
      const form = ctx.configForms.get(ns);
      const keys = ctx.remote.credentials;
      function Panel({view}) {
        const snap = useSyncExternalStore(f=>form.subscribe(f),()=>form.getSnapshot());
        const [draft,edit] = useState(null), [busy,lock] = useState(false);
        const [notice,say] = useState(''), [key,setKey] = useState(''), [stored,mark] = useState(null);
        useEffect(()=>{ keys.describe([keyRef]).then(r=>mark(!!r[keyRef]?.configured)).catch(()=>mark(null)); },[]);
        if (view==='summary') return '连续输入合并、接话节奏与等待口令';
        if (!snap.value) return h('p',null,'正在读取接话偏好…');
        const v = draft?.value ?? snap.value;
        const patch = fields => { edit({value:{...v,...fields},revision:draft?.revision??snap.revision}); say(''); };
        const invalid = !Number.isInteger(v.quietMs)||v.quietMs<0||v.quietMs>30000||
          !Number.isInteger(v.maxWaitMs)||v.maxWaitMs<v.quietMs||v.maxWaitMs>120000
          ? '静默时间须在 0–30000 毫秒之间，等待上限不能小于静默时间或超过 120000 毫秒。'
          : v.commands && (!v.holdText.trim()||!v.releaseText.trim()||v.holdText.trim()===v.releaseText.trim())
            ? '请填写两个不同的口令。' : '';
        async function save() {
          lock(true);
          try {
            const value={...v,holdText:v.holdText.trim(),releaseText:v.releaseText.trim()};
            const ops=Object.entries(value).map(([field,value])=>({op:'set',path:[field],value}));
            if (!await form.mutate(ops,draft?.revision??snap.revision)) {
              say('未保存。设置可能已在别处更新，请重新载入。'); return;
            }
            edit(null);say('已保存，下一轮生效。');
          } catch { say('保存失败，请检查配置是否可写。'); } finally { lock(false); }
        }
        async function changeKey(remove) {
          lock(true);
          try {
            if(remove) await keys.unset(keyRef); else await keys.set(keyRef,key.trim());
            mark(!remove); setKey(''); say(remove?'已移除独立密钥。':'密钥已单独保存。');
          } catch { say('凭据操作失败，请检查 dsh 凭据设置。'); } finally { lock(false); }
        }
        const row=(...children)=>h('div',{className:'row'},...children);
        const note=t=>h('p',null,t);
        const btn=(title,fn,props={})=>h('button',{type:'button',onClick:fn,disabled:busy,...props},title);
        const toggle=(field,title)=>h('label',{className:'row'},h('input',{type:'checkbox',checked:v[field],onChange:e=>patch({[field]:e.target.checked})}),title);
        const input=(field,title,max)=>h('label',{className:'pair'},title,h('input',{
          type:max?'number':'text',min:max?0:undefined,max,maxLength:max?undefined:40,value:v[field],
          onChange:e=>patch({[field]:max&&e.target.value!==''?Number(e.target.value):e.target.value})}));
        const title=t=>h('h3',null,t);
        return h('div',{className:'dsw-pref'},h('style',null,css),
          h('section',null,title('接话偏好'),toggle('enabled','合并连续发送的文字'),
            note('仅在每轮开始前等待。已开始的回答和工具调用保持原样。'),
            row(...presets.map(([label,q,m])=>btn(label,()=>patch({quietMs:q,maxWaitMs:m}),{'aria-pressed':q===v.quietMs&&m===v.maxWaitMs}))),
            row(input('quietMs','静默时间（毫秒）',30000),input('maxWaitMs','等待上限（毫秒）',120000)),
            toggle('quickQuestions','遇到问号，静默结束后直接接话'),
            h('p',{className:'note'},v.enabled?'每次补发重新计时。静默 '+v.quietMs+' 毫秒后'+(v.mode==='timer'?'直接回答。':'判断是否接话，最多等 '+v.maxWaitMs+' 毫秒再交给主模型。'):'已暂停，消息直接交给 dsh。')),
          h('section',null,title('由谁判断'),
            row(h('select',{'aria-label':'判断方式',value:v.mode,onChange:e=>{setKey('');patch({mode:e.target.value})}},
              ...modes.map(([value,label])=>h('option',{key:value,value},label)))),
            note(({auto:'完整版优先使用本机 PAWS，轻量版沿用 dsh 的 DeepSeek 通道。',
              local:'只在本机判断。小爪爪不可用时按静默时间接话，不发旁路请求。',
              dsh:'复用 dsh 已配置的 DeepSeek 账号或官方 API 通道，不需要再填密钥。',
              key:'使用独立密钥请求 DeepSeek 官方 API，不改主对话模型。',
              timer:'只等待静默时间，不调用判断模型。'})[v.mode]),
            ['auto','dsh','key'].includes(v.mode)&&note('云端判断会将本批文字单独发给 DeepSeek，消耗额度。判断失败时交给主模型。'),
            v.mode==='key'&&h('div',null,note('独立密钥存入 dsh 凭据库，保存和移除立即生效。'+(stored===null?'':stored?'已配置。':'尚未配置。')),
              h('input',{type:'password',autoComplete:'new-password',placeholder:'DeepSeek API Key',value:key,onChange:e=>setKey(e.target.value)}),
              row(btn('保存密钥',()=>changeKey(false),{disabled:busy||!key.trim()}),btn('移除密钥',()=>changeKey(true),{disabled:busy||!stored})))),
          h('section',null,title('等待口令'),toggle('commands','允许我指定什么时候回答'),
            v.commands&&row(input('holdText','开始等待'),input('releaseText','解除等待')),
            v.commands&&note('单独发送开始口令后，一直等到解除或停止。等待期间不发旁路请求。也支持“等我说可以了你再回答”。')),
          invalid&&h('p',{className:'error'},invalid),
          !snap.writable&&note('当前配置只读。'),
          row(btn('保存偏好',save,{className:'primary',disabled:busy||!draft||!!invalid||!snap.writable}),
            btn('恢复默认',()=>patch(snap.base)),btn('重新载入',()=>{edit(null);say('');setKey('');})),
          h('div',{role:'status'},notice));
      }
      ctx.effect(()=>ctx.configForms.whileServed([ns],()=>ctx.slots.inject('plugins.row.config',()=>
        ctx.slots.register({name:'plugins.row.config',key:ns+'#'+ns},Panel))));
    }
    return {inject:['slots','configForms','remote','remote.credentials'],apply};
  },
});
