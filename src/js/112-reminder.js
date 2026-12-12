/* ============ 复习提醒（仅在 Platform.notify 可用时出现，App 中使用系统本地通知） ============ */
const Reminder = {
  cfg() { return P().remind || { on: false, h: 20, m: 30 }; },
  /* 每日提醒时刻的推荐巩固数量：基于多维算法推荐的待巩固知识点数 */
  plan() {
    const { h, m } = this.cfg(), now = Date.now(), out = [];
    const recN = Math.min(plan().maxReview, dueItems().length), active = activeCourses().length;
    for (let i = 0; i < 7; i++) {
      const at = new Date(); at.setDate(at.getDate() + i); at.setHours(h, m, 0, 0);
      if (at.getTime() <= now + 60000) continue;
      if (recN) out.push({ id: 7000 + i, at, title: `有 ${recN} 个知识点建议巩固`, body: `约 ${Math.max(1, Math.round(recN * .6))} 分钟，结合做题记录查漏补缺。` });
      else if (active) out.push({ id: 7000 + i, at, title: '今天还没学习', body: '花 10 分钟学一节或自由抽测一下。' });
    }
    return out;
  },
  async sync() {
    if (!Platform.notify) return;
    try { await Platform.notify.cancelAll(); if (this.cfg().on) await Platform.notify.schedule(this.plan()); } catch {}
  },
  async set(patch) {
    const c = { ...this.cfg(), ...patch };
    if (patch.on && !(await Platform.notify.permission())) { toast('没有通知权限，请在系统设置里允许温新发送通知'); c.on = false; }
    P().remind = c; savePrefs(); await this.sync();
    return c.on;
  }
};
function reminderGroup() {
  const c = Reminder.cfg(), t = `${String(c.h).padStart(2, '0')}:${String(c.m).padStart(2, '0')}`;
  return `<div class="gh"><b>提醒</b></div><div class="group">
    <div class="rowi"><span class="grow"><div class="t">每日复习提醒</div><div class="m">按推荐巩固内容与学习计划提醒你</div></span><button class="toggle" role="switch" id="s-rem" aria-checked="${!!c.on}" aria-label="每日复习提醒"></button></div>
    ${c.on ? `<label class="rowi"><span class="grow"><div class="t">提醒时间</div></span><input class="inp" type="time" id="s-remt" value="${t}" style="width:auto;min-height:36px;padding:4px 10px"></label>` : ''}
  </div>`;
}
function bindReminderGroup(v) {
  $('#s-rem', v)?.addEventListener('click', async () => { await Reminder.set({ on: !Reminder.cfg().on }); refresh(); });
  $('#s-remt', v)?.addEventListener('change', e => { const [h, m] = e.target.value.split(':').map(Number); if (h >= 0) Reminder.set({ h, m: m || 0 }).then(() => toast(`每天 ${e.target.value} 提醒`)); });
}
