// Open a URL in the CDP Chrome, wait, capture a screenshot, and read the page state.
// Usage: node cdp-open.mjs <debug-port> <url> <output.png> [waitMs] [expr]
const port = process.argv[2] || '9222';
const url = process.argv[3];
const out = process.argv[4] || '/tmp/cdp-open.png';
const waitMs = Number(process.argv[5] || 8000);
const expr = process.argv[6] || '({title:document.title, loading:(document.getElementById("loading-status")||{}).textContent, progress:(document.getElementById("loading-progress")||{}).style?.width})';
import fs from 'node:fs';

const created = await (await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' })).json();
const ws = new WebSocket(created.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const msgId = ++id;
  pending.set(msgId, { resolve, reject });
  ws.send(JSON.stringify({ id: msgId, method, params }));
});
const events = [];
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
  } else if (msg.method === 'Runtime.consoleAPICalled') {
    events.push(msg.params.args.map(a => a.value ?? a.description).join(' '));
  } else if (msg.method === 'Runtime.exceptionThrown') {
    events.push('EXCEPTION: ' + (msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text));
  }
};
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
await send('Runtime.enable');
await send('Page.enable');
await new Promise(r => setTimeout(r, waitMs));
const shot = await send('Page.captureScreenshot', { format: 'png' });
fs.writeFileSync(out, Buffer.from(shot.data, 'base64'));
const state = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
console.log(JSON.stringify({ state: state.result.value, console: events.slice(-20), out }, null, 2));
await fetch(`http://127.0.0.1:${port}/json/close/${created.id}`);
ws.close();
