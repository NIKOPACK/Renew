/* ============ 设置 → AI 服务（独立 App / 网页版：用户自带 API Key） ============ */
let AI_CFG = null, AN_CFG = null; // 当前配置的内存副本，供设置页同步显示
const usesBuiltin = c => Platform.builtinAI && !(c?.key && c.provider !== 'builtin');
/* 所有模型相关的配置都集中在这里：AI 服务、对话模型、思考强度、分析模型。
   对话输入框里只显示当前模型，点击后跳到这里（openAiSettings），不在对话页面里修改 */
function aiSettingsGroup() {
  // 优先用正在使用的客户端配置（和对话输入框的模型按钮一致），没有时再用内存副本
  const c = AI.fn?.cfg?.key ? AI.fn.cfg : AI_CFG, pr = c && AI_PRESETS[c.provider], builtin = usesBuiltin(c), eff = effortOf(AI.fn?.cfg);
  const row = (id, color, icon, t, m) => `<button class="rowi" id="${id}"><span class="tico" style="--c:${color}">${tileIco(icon)}</span><span class="grow"><div class="t">${t}</div><div class="m">${esc(m)}</div></span>${ico('chev', 'chev')}</button>`;
  return `<div class="gh" id="s-aig"><b>AI 服务</b></div><div class="group icons">
    ${row('s-ai', AI.ok ? 'var(--accent)' : 'var(--warn)', 'spark', 'AI 服务', builtin ? Platform.builtinAI : c?.key ? pr?.label || c.provider : '未设置')}
    ${!builtin && c?.key ? row('s-model', 'var(--accent)', 'brain', '对话模型', c.model ? prettyModel(c.model) : '未选择') : ''}
    ${eff ? row('s-eff', '#ff9500', 'bulb', '思考强度', effortName(eff)) : ''}
    ${row('s-an', AN_CFG?.key ? 'var(--accent)' : 'var(--ink-3)', 'insight', '分析模型', AN_CFG?.key ? (AI_PRESETS[AN_CFG.provider]?.label || AN_CFG.provider) + ' · ' + AN_CFG.model : '同对话模型')}
  </div>`;
}
function bindAiSettingsGroup(v) {
  $('#s-ai', v)?.addEventListener('click', () => aiConfigSheet());
  $('#s-model', v)?.addEventListener('click', () => modelSheet());
  $('#s-eff', v)?.addEventListener('click', async () => effortSheet(await Platform.aiConfig.get(), refresh));
  $('#s-an', v)?.addEventListener('click', () => aiConfigSheet('an'));
}
/* 从其它页面进入 AI 设置：先关掉打开的弹层，跳到设置页的 AI 分组；openService 为真时再打开 AI 服务面板（还没配置 AI 时） */
function openAiSettings(openService) {
  $$('.sheet-wrap [data-close]').forEach(b => b.click());
  if (Nav.stack[Nav.stack.length - 1]?.view !== 'settings') go('settings');
  setTimeout(() => { const g = $('#s-aig'); if (g) scrollTo({ top: g.getBoundingClientRect().top + scrollY - 76, behavior: 'smooth' }); }, 60); // 留出顶部悬浮按钮的高度
  if (openService) setTimeout(() => aiConfigSheet(), 320);
}
/* kind = 'an' 时设置分析模型：录题识别、盲解、错因、知识点、报告、变式题用它；选「同对话模型」即不单独设置 */
async function aiConfigSheet(kind = 'chat') {
  const AN = kind === 'an', CONF = AN ? Platform.anConfig : Platform.aiConfig;
  const saved = (AN ? AN_CFG : AI_CFG) || await CONF.get() || {};
  const st = { provider: saved.provider || (AN ? 'same' : Platform.builtinAI ? 'builtin' : 'deepseek'), key: saved.key || '', model: saved.model || '', base: saved.base || '', vision: saved.vision, models: [] };
  const preset = () => AI_PRESETS[st.provider];
  const groups = [AN ? ['默认', ['same']] : Platform.builtinAI && ['默认', ['builtin']], ['国内', ['deepseek', 'qwen', 'kimi', 'glm']], ['海外', Platform.byoClaude ? ['claude', 'openai'] : ['openai']], ['其他', ['custom']]].filter(Boolean);
  const label = id => id === 'same' ? '同对话模型' : id === 'builtin' ? 'claude.ai 内置' : AI_PRESETS[id].label;
  const body = h(`<div style="display:flex;flex-direction:column;gap:14px">
    <div class="chips aip wrapc">${groups.flatMap(([, ids]) => ids).map(id => `<button class="chip" data-p="${id}" aria-pressed="${st.provider === id}">${id === 'builtin' || id === 'same' ? ico('spark') : ''}${label(id)}</button>`).join('')}</div>
    <div id="ai-f" style="display:flex;flex-direction:column;gap:12px"></div>
    <div id="ai-msg" class="small" style="min-height:1.2em"></div>
    <div class="acts"><button class="btn" id="ai-test">${ico('sync')}测试</button><button class="btn pri" id="ai-save">${ico('check')}保存</button></div>
    <p class="lockn">${ico('lock')}Key 仅存本机；使用 AI 时，相关内容会直接发给所选服务商 · <button class="lk" data-legal="privacy">隐私政策</button></p>
  </div>`);
  const s = sheet(AN ? '分析模型' : 'AI 服务', body), msg = t => $('#ai-msg', body).innerHTML = t;
  const draw = () => {
    $('#ai-test', body).hidden = st.provider === 'builtin' || st.provider === 'same';
    if (st.provider === 'same') { $('#ai-f', body).innerHTML = `<div class="card" style="padding:14px 16px;display:flex;gap:12px;align-items:center"><span class="tico" style="--c:var(--accent)">${tileIco('insight')}</span><div class="grow"><div class="t" style="font-weight:600">同对话模型</div><div class="m small" style="margin:2px 0 0">录题、错因、报告、变式题都用对话模型</div></div></div>`; return; }
    if (st.provider === 'builtin') { $('#ai-f', body).innerHTML = `<div class="card" style="padding:14px 16px;display:flex;gap:12px;align-items:center"><span class="tico" style="--c:var(--accent)">${tileIco('spark')}</span><div class="grow"><div class="t" style="font-weight:600">${esc(Platform.builtinAI)}</div><div class="m small" style="margin:2px 0 0">由 claude.ai 提供，不需要 API Key</div></div></div>`; return; }
    const p = preset(), custom = st.provider === 'custom';
    if (!st.model && p.model) st.model = p.model;
    if (st.vision === undefined) st.vision = p.vision;
    $('#ai-f', body).innerHTML = `
      <label class="field"><span>API Key${p.site ? `<small style="font-weight:400;color:var(--ink-2)"> · 在 ${p.site} 获取</small>` : ''}</span><input class="inp" id="ai-key" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${p.kind === 'anthropic' ? 'sk-ant-…' : 'sk-…'}" value="${esc(st.key)}"></label>
      ${custom || st.provider === 'openai' || st.base ? `<label class="field"><span>接口地址</span><input class="inp" id="ai-base" inputmode="url" autocapitalize="off" spellcheck="false" placeholder="https://…/v1" value="${esc(st.base || p.base)}"></label>` : ''}
      <label class="field"><span>模型</span><div class="row"><input class="inp grow" id="ai-model" list="ai-ml" autocapitalize="off" spellcheck="false" placeholder="模型名称" value="${esc(st.model)}"><button class="btn sm soft" id="ai-list">获取列表</button></div><datalist id="ai-ml">${st.models.map(m => `<option value="${esc(m)}">`).join('')}</datalist></label>
      <div class="rowi" style="padding:0"><span class="tico" style="--c:#0aa650">${tileIco('camera')}</span><span class="grow"><div class="t">识别图片</div></span><button class="toggle" role="switch" id="ai-vis" aria-checked="${!!st.vision}" aria-label="模型能识别图片"></button></div>`;
    $('#ai-key', body).oninput = e => st.key = e.target.value.trim();
    $('#ai-base', body)?.addEventListener('input', e => st.base = e.target.value.trim());
    $('#ai-model', body).oninput = e => st.model = e.target.value.trim();
    $('#ai-vis', body).onclick = e => { st.vision = !st.vision; e.currentTarget.setAttribute('aria-checked', st.vision); };
    $('#ai-list', body).onclick = async () => {
      if (!st.key) return msg('先填写 API Key');
      msg('<span class="spin"></span> 正在获取模型列表…');
      try { st.models = await AIClient.models(cfgOf()); msg(st.models.length ? `找到 ${st.models.length} 个模型，点模型输入框选择` : '没有获取到模型，请手动填写'); draw(); }
      catch (e) { msg(`<span style="color:var(--bad)">${esc(AI.err(e))}</span>`); }
    };
  };
  const cfgOf = () => { if (st.provider === 'same') return null; if (st.provider === 'builtin') return { provider: 'builtin' }; const p = preset(); return { provider: st.provider, kind: p.kind, key: st.key, model: st.model, base: st.base || p.base, vision: !!st.vision }; };
  $$('.aip [data-p]', body).forEach(b => b.onclick = () => {
    if (st.provider === b.dataset.p) return;
    st.provider = b.dataset.p; st.model = ''; st.base = ''; st.vision = undefined; st.models = [];
    if (saved.provider === st.provider) { st.key = saved.key; st.model = saved.model; st.base = saved.base || ''; st.vision = saved.vision; } else st.key = '';
    $$('.aip [data-p]', body).forEach(x => x.setAttribute('aria-pressed', x === b)); msg(''); draw();
  });
  $('#ai-test', body).onclick = async () => {
    const c = cfgOf(); if (!c.key) return msg('先填写 API Key'); if (!c.base && c.kind === 'openai') return msg('先填写接口地址');
    msg('<span class="spin"></span> 正在连接…');
    try { const t = await AIClient.test(c); msg(`<span style="color:var(--good)">连接成功</span>${t ? '：' + esc(t.slice(0, 40)) : ''}`); Motion.haptic('ok'); }
    catch (e) { msg(`<span style="color:var(--bad)">${esc(AI.err(e))}</span>`); Motion.haptic('bad'); }
  };
  $('#ai-save', body).onclick = async () => {
    const c = cfgOf(); if (c && c.provider !== 'builtin') { if (!c.key) return msg('先填写 API Key'); if (!c.model) return msg('先填写或选择模型'); }
    await CONF.set(c); if (AN) AN_CFG = c; else AI_CFG = c; await AI.reload(); s.close(); toast(AN ? '分析模型已保存' : 'AI 服务已保存'); refresh();
  };
  draw();
  return s;
}
/* 启动时读一次配置，供设置页显示 */
Platform.aiConfig.get().then(c => { AI_CFG = c; }).catch(() => {});
Platform.imgConfig?.get().then(c => { if (c) Platform.imgConfig.set(null); }).catch(() => {}); // 图片模型已去掉：清掉旧版本存在本机的配置（含 API Key）
Platform.anConfig?.get().then(c => { AN_CFG = c; }).catch(() => {});
