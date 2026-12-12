import { describe, it, expect } from 'vitest';
import { JSDOM } from 'jsdom';
import { readFileSync } from 'node:fs';

const SHELL = readFileSync(new URL('../www/index.html', import.meta.url), 'utf8');
const POS = '<html><head><title>POS</title></head><body>' + 'x'.repeat(6000) + '<script>var PK_BR_URL=1</script></body></html>';

function open({ branch, fetchImpl } = {}) {
  const calls = [];
  const dom = new JSDOM(SHELL, {
    url: 'https://localhost/',
    runScripts: 'dangerously',
    beforeParse(w) {
      if (branch) w.localStorage.setItem('pk-app-branch', branch);
      w.fetch = (url, opts) => { calls.push(url); return (fetchImpl || (() => Promise.resolve({ ok: true, text: () => Promise.resolve(POS) })))(url, opts); };
    },
  });
  return { dom, calls };
}
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));

describe('app shell', () => {
  it('asks for the branch on first launch', async () => {
    const { dom, calls } = open();
    await tick();
    const btns = [...dom.window.document.querySelectorAll('#boot .pick button')].map((b) => b.textContent);
    expect(btns).toEqual(['สาขาหลัก', 'สาขาไชยา']);
    expect(calls.length).toBe(0);
  });

  it('loads the chosen branch and injects the BLE polyfill before the shim', async () => {
    const { dom, calls } = open();
    await tick();
    dom.window.document.querySelectorAll('#boot .pick button')[1].click();
    await tick(50);
    expect(calls[0]).toContain('page=app&raw=1&b=main');
    expect(dom.window.localStorage.getItem('pk-app-branch')).toBe('main');
    const html = dom.window.document.documentElement.outerHTML;
    const iPoly = html.indexOf('src="ble-polyfill.js"');
    const iShim = html.indexOf('PK_STANDALONE');
    expect(iPoly).toBeGreaterThan(0);
    expect(iShim).toBeGreaterThan(iPoly);
    expect(dom.window.document.title).toBe('POS');
  });

  it('opens the saved branch straight away from cache', async () => {
    const { dom, calls } = open({ branch: 'b2' });
    await tick(50);
    expect(calls[0]).toContain('b=b2');
    expect(dom.window.localStorage.getItem('pk-app@b2')).toContain('PK_BR_URL');
  });

  it('shows a retry screen when the network keeps failing', async () => {
    const { dom } = open({ branch: 'b2', fetchImpl: () => Promise.reject(new Error('offline')) });
    await tick(5000);
    expect(dom.window.document.body.textContent).toContain('เปิดแอปไม่ได้');
  }, 10000);
});
