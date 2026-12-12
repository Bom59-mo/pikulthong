import { describe, it, expect, beforeEach } from 'vitest';
import { createWebBluetooth, toUUID, toHex } from '../src/ble-polyfill.js';

const SVC = '000018f0-0000-1000-8000-00805f9b34fb';
const CHR = '00002af1-0000-1000-8000-00805f9b34fb';

function memStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

function fakePlugin({ props = { write: true, writeWithoutResponse: true }, pick = { deviceId: 'AA', name: 'JP58H_F8CE' } } = {}) {
  const calls = [];
  const listeners = new Map();
  const p = {
    calls,
    listeners,
    hold() { return new Promise((r) => { p.release = r; }); },
    initialize: async (o) => { calls.push(['initialize', o]); },
    known: new Set(),
    requestDevice: async (o) => { calls.push(['requestDevice', o]); if (!pick) throw new Error('User cancelled'); p.known.add(pick.deviceId); return pick; },
    getDevices: async (o) => { calls.push(['getDevices', o]); (o.deviceIds || []).forEach((id) => p.known.add(id)); return { devices: (o.deviceIds || []).map((id) => ({ deviceId: id })) }; },
    connect: async (o) => { calls.push(['connect', o]); if (!p.known.has(o.deviceId)) throw new Error("Device not found. Call 'requestDevice', 'requestLEScan' or 'getDevices' first."); },
    disconnect: async (o) => { calls.push(['disconnect', o]); },
    getServices: async (o) => { calls.push(['getServices', o]); return { services: [{ uuid: SVC, characteristics: [{ uuid: CHR, properties: props, descriptors: [] }] }] }; },
    write: async (o) => { calls.push(['write', o]); },
    writeWithoutResponse: async (o) => { calls.push(['writeWithoutResponse', o]); },
    addListener: async (name, fn) => { listeners.set(name, fn); return { remove: async () => listeners.delete(name) }; },
  };
  return p;
}

async function connectedChar(plugin, storage = memStorage()) {
  const bt = createWebBluetooth(plugin, storage);
  const dev = await bt.requestDevice({ filters: [{ services: [0x18f0] }] });
  const server = await dev.gatt.connect();
  const svc = await server.getPrimaryService(0x18f0);
  const chr = await svc.getCharacteristic(0x2af1);
  return { bt, dev, server, svc, chr };
}

describe('helpers', () => {
  it('normalizes UUIDs', () => {
    expect(toUUID(0x18f0)).toBe(SVC);
    expect(toUUID('18F0')).toBe(SVC);
    expect(toUUID('49535343-FE7D-4AE5-8FA9-9FAFD205E455')).toBe('49535343-fe7d-4ae5-8fa9-9fafd205e455');
  });
  it('encodes bytes as hex', () => {
    expect(toHex(new Uint8Array([0x1b, 0x40, 0x0a]))).toBe('1b400a');
    expect(toHex(new Uint8Array([1, 2, 3]).buffer)).toBe('010203');
    expect(toHex(new DataView(new Uint8Array([0, 255, 7]).buffer, 1, 2))).toBe('ff07');
  });
});

describe('requestDevice', () => {
  let plugin;
  beforeEach(() => { plugin = fakePlugin(); });

  it('maps filters and optionalServices', async () => {
    const bt = createWebBluetooth(plugin, memStorage());
    const dev = await bt.requestDevice({ filters: [{ namePrefix: 'JP58' }], optionalServices: [0x18f0] });
    expect(plugin.calls[0]).toEqual(['initialize', { androidNeverForLocation: true }]);
    expect(plugin.calls[1][1]).toMatchObject({ namePrefix: 'JP58', optionalServices: [SVC] });
    expect(dev.id).toBe('AA');
    expect(dev.name).toBe('JP58H_F8CE');
  });

  it('passes no filter for acceptAllDevices', async () => {
    const bt = createWebBluetooth(plugin, memStorage());
    await bt.requestDevice({ acceptAllDevices: true });
    const o = plugin.calls[1][1];
    expect(o.services).toBeUndefined();
    expect(o.namePrefix).toBeUndefined();
    expect(o.name).toBeUndefined();
  });

  it('rejects with NotFoundError when the picker is cancelled', async () => {
    const bt = createWebBluetooth(fakePlugin({ pick: null }), memStorage());
    await expect(bt.requestDevice({ acceptAllDevices: true })).rejects.toMatchObject({ name: 'NotFoundError' });
  });

  it('remembers devices across restarts for getDevices', async () => {
    const storage = memStorage();
    await createWebBluetooth(plugin, storage).requestDevice({ acceptAllDevices: true });
    const again = await createWebBluetooth(fakePlugin(), storage).getDevices();
    expect(again.map((d) => [d.id, d.name])).toEqual([['AA', 'JP58H_F8CE']]);
  });

  it('reconnects a remembered device after an app restart without the picker', async () => {
    const storage = memStorage();
    await createWebBluetooth(fakePlugin(), storage).requestDevice({ acceptAllDevices: true });
    const fresh = fakePlugin();   // new app launch: native side knows no devices yet
    const [dev] = await createWebBluetooth(fresh, storage).getDevices();
    const server = await dev.gatt.connect();
    expect(server.connected).toBe(true);
    expect(fresh.calls.some((c) => c[0] === 'requestDevice')).toBe(false);
  });

  it('forget() removes a remembered device', async () => {
    const storage = memStorage();
    const bt = createWebBluetooth(plugin, storage);
    const dev = await bt.requestDevice({ acceptAllDevices: true });
    await dev.forget();
    expect(await bt.getDevices()).toEqual([]);
  });

  it('reports availability', async () => {
    expect(await createWebBluetooth(plugin, memStorage()).getAvailability()).toBe(true);
  });
});

describe('GATT', () => {
  it('connects and resolves service and characteristic', async () => {
    const plugin = fakePlugin();
    const { dev, server, svc, chr } = await connectedChar(plugin);
    expect(server.connected).toBe(true);
    expect(dev.gatt).toBe(server);
    expect(svc.uuid).toBe(SVC);
    expect(chr.uuid).toBe(CHR);
    expect(chr.properties.write).toBe(true);
    expect(plugin.listeners.has('disconnected|AA')).toBe(true);
  });

  it('rejects unknown service with NotFoundError', async () => {
    const { server } = await connectedChar(fakePlugin());
    await expect(server.getPrimaryService(0x1234)).rejects.toMatchObject({ name: 'NotFoundError' });
  });

  it('writeValueWithResponse uses write with hex', async () => {
    const plugin = fakePlugin();
    const { chr } = await connectedChar(plugin);
    await chr.writeValueWithResponse(new Uint8Array([0x1b, 0x40]));
    expect(plugin.calls.at(-1)).toEqual(['write', { deviceId: 'AA', service: SVC, characteristic: CHR, value: '1b40' }]);
  });

  it('writeValue falls back to writeWithoutResponse when write is unsupported', async () => {
    const plugin = fakePlugin({ props: { write: false, writeWithoutResponse: true } });
    const { chr } = await connectedChar(plugin);
    await chr.writeValue(new Uint8Array([1]));
    expect(plugin.calls.at(-1)[0]).toBe('writeWithoutResponse');
  });

  it('passes large payloads through whole', async () => {
    const plugin = fakePlugin();
    const { chr } = await connectedChar(plugin);
    await chr.writeValueWithoutResponse(new Uint8Array(2000).fill(0x41));
    expect(plugin.calls.at(-1)[1].value.length).toBe(4000);
  });

  it('serializes concurrent writes in call order', async () => {
    const plugin = fakePlugin();
    const { chr } = await connectedChar(plugin);
    const gate = plugin.hold();
    const orig = plugin.write;
    let first = true;
    plugin.write = async (o) => { if (first) { first = false; await gate; } return orig(o); };
    const a = chr.writeValueWithResponse(new Uint8Array([1]));
    const b = chr.writeValueWithResponse(new Uint8Array([2]));
    await new Promise((r) => setTimeout(r, 5));
    expect(plugin.calls.filter((c) => c[0] === 'write').length).toBe(0);
    plugin.release();
    await Promise.all([a, b]);
    expect(plugin.calls.filter((c) => c[0] === 'write').map((c) => c[1].value)).toEqual(['01', '02']);
  });

  it('rejects writes after disconnect and fires gattserverdisconnected', async () => {
    const plugin = fakePlugin();
    const { dev, server, chr } = await connectedChar(plugin);
    let fired = 0;
    dev.addEventListener('gattserverdisconnected', () => { fired++; });
    plugin.listeners.get('disconnected|AA')();
    expect(server.connected).toBe(false);
    expect(fired).toBe(1);
    await expect(chr.writeValue(new Uint8Array([1]))).rejects.toMatchObject({ name: 'NetworkError' });
  });

  it('turns native write failures into rejected promises', async () => {
    const plugin = fakePlugin();
    const { chr } = await connectedChar(plugin);
    plugin.write = async () => { throw new Error('Write timeout'); };
    await expect(chr.writeValueWithResponse(new Uint8Array([1]))).rejects.toThrow('Write timeout');
  });

  it('disconnect() calls the plugin and marks disconnected', async () => {
    const plugin = fakePlugin();
    const { server } = await connectedChar(plugin);
    server.disconnect();
    await new Promise((r) => setTimeout(r, 0));
    expect(server.connected).toBe(false);
    expect(plugin.calls.some((c) => c[0] === 'disconnect')).toBe(true);
  });
});
