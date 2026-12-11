// Drive real keyboard/mouse input into a CDP page.
// Usage: node cdp-input.mjs <port> <script>   where script is JSON actions:
//   [{"key":"KeyW","holdMs":1500},{"mouse":[dx,dy]},{"wait":500},{"eval":"expression"}]
const port = process.argv[2] || '9222';
const actions = JSON.parse(process.argv[3] || '[]');

const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const filter = process.argv[4] || 'localhost:5173';
let target = list.find(t => t.type === 'page' && t.url.includes(filter));
if (!target) {
  target = await (await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent('http://localhost:5173/')}`, { method: 'PUT' })).json();
  await new Promise(r => setTimeout(r, 12000));
}
if (!target) { console.error('no page target'); process.exit(2); }
const ws = new WebSocket(target.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const msgId = ++id;
  pending.set(msgId, { resolve, reject });
  ws.send(JSON.stringify({ id: msgId, method, params }));
});
ws.onmessage = ev => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
  }
};
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const VK = { KeyW: 87, KeyA: 65, KeyS: 83, KeyD: 68, KeyE: 69, Space: 32, ShiftLeft: 16, Escape: 27 };
for (const a of actions) {
  if (a.key) {
    const vk = VK[a.key] ?? 0;
    const base = { key: a.key.replace('Key', '').toLowerCase(), code: a.key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk };
    await send('Input.dispatchKeyEvent', { type: 'keyDown', ...base });
    await sleep(a.holdMs ?? 100);
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
  } else if (a.mouse) {
    const vp = await send('Runtime.evaluate', { expression: '({w:innerWidth,h:innerHeight})', returnByValue: true });
    const { w, h } = vp.result.value;
    let x = w / 2, y = h / 2;
    for (let i = 0; i < 8; i++) {
      x += a.mouse[0] / 8; y += a.mouse[1] / 8;
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    }
  } else if (a.click) {
    const [x, y] = a.click;
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  } else if (a.shot) {
    const r = await send('Page.captureScreenshot', { format: 'png' });
    const fs = await import('node:fs');
    fs.writeFileSync(a.shot, Buffer.from(r.data, 'base64'));
    console.log(JSON.stringify({ shot: a.shot }));
  } else if (a.navigate) {
    await send('Page.navigate', { url: a.navigate });
  } else if (a.waitFor) {
    const t0 = Date.now();
    const limit = a.timeoutMs ?? 180000;
    for (;;) {
      const r = await send('Runtime.evaluate', { expression: `!!(${a.waitFor})`, returnByValue: true });
      if (r.result.value) break;
      if (Date.now() - t0 > limit) throw new Error('waitFor timed out: ' + a.waitFor);
      await sleep(500);
    }
  } else if (a.bringToFront) {
    await send('Page.bringToFront');
  } else if (a.wait) {
    await sleep(a.wait);
  } else if (a.eval) {
    const r = await send('Runtime.evaluate', { expression: a.eval, returnByValue: true, awaitPromise: true, userGesture: true });
    console.log(JSON.stringify(r.result.value));
  }
}
ws.close();
