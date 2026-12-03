/* ============ 用户协议与隐私政策 ============
   正文来自 docs/terms.md、docs/privacy.md（构建时嵌入为 LEGAL）。
   App 首次启动（或两份文件的更新日期变了）时显示同意页；同意后记在偏好里（prefs.legal = LEGAL.ver）。 */
const LEGAL_TITLE = { privacy: '隐私政策', terms: '用户协议' };
function legalSheet(kind) {
  if (!LEGAL_TITLE[kind]) return;
  return sheet(LEGAL_TITLE[kind], `<div class="md legal">${md(LEGAL[kind])}</div>`);
}
document.addEventListener('click', e => {
  const a = e.target.closest('[data-legal]'); if (!a) return;
  e.preventDefault(); e.stopPropagation(); legalSheet(a.dataset.legal);
}, true);

/* 同意页：盖住整个界面，不能滑走；协议和政策从这里点开时以弹层显示在它上面 */
function legalGate() {
  if ($('.legal-gate')) return;
  const again = !!P().legal;
  const g = h(`<div class="legal-gate" role="dialog" aria-modal="true" aria-labelledby="lg-t"><div class="lg-card">
    <img class="hi hl" src="__BRAND_MARK__" alt=""><img class="hi hd" src="__BRAND_MARK_DARK__" alt="温新">
    <h2 id="lg-t">${again ? '用户协议和隐私政策已更新' : '欢迎使用温新'}</h2>
    <div class="lg-b">
      <p>${again ? '请阅读更新后的' : '开始之前，请阅读'}<button class="lk" data-legal="terms">《用户协议》</button>和<button class="lk" data-legal="privacy">《隐私政策》</button>。简单来说：</p>
      <ul>
        <li>温新没有账号和服务器，学习数据、笔记和资料只保存在这台设备上。</li>
        <li>不含广告，不含任何统计或追踪 SDK。</li>
        <li>只有你使用 AI 功能时，相关内容才会直接发给你自己选择的 AI 服务商。</li>
        <li>通知、相机、相册等权限只在你使用对应功能时才会申请。</li>
      </ul>
    </div>
    <div class="lg-acts"><button class="btn" data-lg="no">不同意</button><button class="btn pri" data-lg="yes">同意并继续</button></div>
  </div></div>`);
  document.body.append(g); document.documentElement.classList.add('gated');
  setTimeout(() => $('[data-lg="yes"]', g)?.focus(), 50);
  $('[data-lg="yes"]', g).onclick = () => {
    P().legal = LEGAL.ver; savePrefs();
    g.classList.add('out'); document.documentElement.classList.remove('gated');
    setTimeout(() => g.remove(), 260);
  };
  $('[data-lg="no"]', g).onclick = async () => {
    const quit = await confirmBox('不同意就无法使用温新', Platform.exit
      ? '温新需要你同意用户协议和隐私政策才能使用。温新不会上传你的任何数据，你可以再看看这两份文件。'
      : '温新需要你同意用户协议和隐私政策才能使用。温新不会上传你的任何数据；如果仍不同意，可以直接关闭 App。', Platform.exit ? '退出' : '我知道了');
    if (quit && Platform.exit) Platform.exit();
  };
}
