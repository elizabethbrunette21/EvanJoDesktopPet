const api = window.companion;
const notice = document.querySelector('#notice');
const inputs = [...document.querySelectorAll('input')];
const captions = {
  quiet: '我就在这儿，安静陪你。',
  normal: '你忙你的，我偶尔动一动。',
  lively: '今天想多敲几声锣。'
};
function show(value) {
  for (const input of inputs) {
    const actual = value[input.name];
    input.checked = input.type === 'radio' ? String(actual) === input.value : actual;
    if (input.name === 'login') input.disabled = !value.available;
  }
  document.querySelector('#login-hint').textContent = value.unreadable ? '无法读取登录项，请检查系统设置' :
    value.pending ? '请在系统设置中允许 Evan 登录时打开' :
    value.available ? '登录电脑时自动打开食祚君' : '请在安装后的应用中设置';
  document.querySelector('#portrait').width = Math.round(111 * value.scale);
  document.querySelector('#caption').textContent = captions[value.frequency];
}
let pending = Promise.resolve();
for (const input of inputs) input.addEventListener('change', () => {
  const value = input.name === 'scale' ? Number(input.value) : input.type === 'radio' ? input.value : input.checked;
  pending = pending.then(async () => {
    const state = await api.set(input.name, value);
    show(state);
    notice.textContent = state.error || '已保存';
    notice.classList.toggle('error', !!state.error);
  }).catch(() => {
    notice.textContent = '未能更新，请重新打开设置。';
    notice.classList.add('error');
  });
});
function closePanel() { pending.then(() => window.close()); }
document.querySelector('#done').addEventListener('click', closePanel);
document.addEventListener('keydown', e => { if (e.key === 'Escape') closePanel(); });
api.onChanged(show);
show(await api.read());
