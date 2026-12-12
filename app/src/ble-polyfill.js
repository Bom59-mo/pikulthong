/* Web Bluetooth (navigator.bluetooth) on top of @capacitor-community/bluetooth-le.
 * The Apps Script POS prints through Web Bluetooth, which Bluefy provides on iPad.
 * Inside the app there is no Web Bluetooth, so this file provides the subset the
 * POS needs, using the native BLE plugin. The POS code itself stays unchanged. */

const BASE_UUID_TAIL = '-0000-1000-8000-00805f9b34fb';
const STORE_KEY = 'pk-ble-devices';

export function toUUID(x) {
  if (typeof x === 'number') return x.toString(16).padStart(8, '0') + BASE_UUID_TAIL;
  const s = String(x).toLowerCase();
  if (/^[0-9a-f]{4}$/.test(s) || /^[0-9a-f]{8}$/.test(s)) return s.padStart(8, '0') + BASE_UUID_TAIL;
  return s;
}

export function toHex(src) {
  let bytes;
  if (src instanceof ArrayBuffer) bytes = new Uint8Array(src);
  else if (ArrayBuffer.isView(src)) bytes = new Uint8Array(src.buffer, src.byteOffset, src.byteLength);
  else throw new TypeError('Value must be an ArrayBuffer or ArrayBufferView');
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16);
  return out;
}

function domError(name, message) {
  const e = new Error(message);
  e.name = name;
  return e;
}

class Emitter {
  constructor() { this._l = {}; }
  addEventListener(type, fn) { (this._l[type] = this._l[type] || []).push(fn); }
  removeEventListener(type, fn) { this._l[type] = (this._l[type] || []).filter((f) => f !== fn); }
  dispatchEvent(ev) {
    const handler = this['on' + ev.type];
    if (typeof handler === 'function') handler.call(this, ev);
    (this._l[ev.type] || []).slice().forEach((f) => f.call(this, ev));
    return true;
  }
}

export function createWebBluetooth(plugin, storage) {
  let tail = Promise.resolve();
  let initialized = null;
  const devices = new Map();

  // Every native call goes through one FIFO queue, like the plugin's own BleClient.
  function queue(fn) {
    const run = tail.then(fn, fn);
    tail = run.catch(() => {});
    return run;
  }
  function ready() {
    if (!initialized) initialized = queue(() => plugin.initialize({ androidNeverForLocation: true }));
    return initialized;
  }

  function loadSaved() {
    try { return JSON.parse(storage.getItem(STORE_KEY) || '[]'); } catch (e) { return []; }
  }
  function save() {
    try { storage.setItem(STORE_KEY, JSON.stringify([...devices.values()].map((d) => ({ id: d.id, name: d.name })))); } catch (e) {}
  }

  function deviceFor(id, name) {
    let d = devices.get(id);
    if (!d) { d = makeDevice(id, name); devices.set(id, d); }
    else if (name) d.name = name;
    return d;
  }

  function makeDevice(id, name) {
    const device = new Emitter();
    device.id = id;
    device.name = name || '';
    let services = null;

    const gatt = {
      device,
      connected: false,
      async connect() {
        await ready();
        await queue(async () => {
          // After an app restart the native plugin knows no devices; register the
          // remembered printer by id first, or connect fails with "Device not found".
          if (plugin.getDevices) { try { await plugin.getDevices({ deviceIds: [id] }); } catch (e) {} }
          const l = await plugin.addListener('disconnected|' + id, () => markDisconnected());
          gatt._listener = l;
          await plugin.connect({ deviceId: id });
        });
        gatt.connected = true;
        services = null;
        return gatt;
      },
      disconnect() {
        if (!gatt.connected) return;
        markDisconnected();
        queue(() => plugin.disconnect({ deviceId: id })).catch(() => {});
      },
      async getPrimaryServices() {
        if (!gatt.connected) throw domError('NetworkError', 'GATT Server is disconnected.');
        if (!services) {
          const r = await queue(() => plugin.getServices({ deviceId: id }));
          services = (r && r.services) || [];
        }
        return services.map(makeService);
      },
      async getPrimaryService(uuid) {
        const want = toUUID(uuid);
        const all = await gatt.getPrimaryServices();
        const s = all.find((x) => x.uuid === want);
        if (!s) throw domError('NotFoundError', 'No Services matching UUID ' + want + ' found in Device.');
        return s;
      },
    };

    function markDisconnected() {
      const was = gatt.connected;
      gatt.connected = false;
      services = null;
      if (gatt._listener) { gatt._listener.remove().catch(() => {}); gatt._listener = null; }
      if (was) device.dispatchEvent({ type: 'gattserverdisconnected', target: device });
    }

    function makeService(raw) {
      const service = {
        uuid: raw.uuid.toLowerCase(),
        isPrimary: true,
        device,
        async getCharacteristics() { return (raw.characteristics || []).map((c) => makeCharacteristic(service, c)); },
        async getCharacteristic(uuid) {
          const want = toUUID(uuid);
          const c = (raw.characteristics || []).find((x) => x.uuid.toLowerCase() === want);
          if (!c) throw domError('NotFoundError', 'No Characteristics matching UUID ' + want + ' found in Service.');
          return makeCharacteristic(service, c);
        },
      };
      return service;
    }

    function makeCharacteristic(service, raw) {
      const props = raw.properties || {};
      const chr = new Emitter();
      chr.service = service;
      chr.uuid = raw.uuid.toLowerCase();
      chr.properties = props;
      chr.value = null;
      function send(method, value) {
        if (!gatt.connected) return Promise.reject(domError('NetworkError', 'GATT Server is disconnected.'));
        const hex = toHex(value);
        return queue(() => plugin[method]({ deviceId: id, service: service.uuid, characteristic: chr.uuid, value: hex }));
      }
      chr.writeValueWithResponse = (v) => send('write', v);
      chr.writeValueWithoutResponse = (v) => send('writeWithoutResponse', v);
      chr.writeValue = (v) => send(props.write === false && props.writeWithoutResponse ? 'writeWithoutResponse' : 'write', v);
      return chr;
    }

    device.gatt = gatt;
    device.forget = async () => {
      gatt.disconnect();
      devices.delete(id);
      save();
    };
    device.watchAdvertisements = async () => {};
    return device;
  }

  loadSaved().forEach((d) => d && d.id && deviceFor(d.id, d.name));

  return {
    async getAvailability() { return true; },
    async getDevices() { return [...devices.values()]; },
    async requestDevice(options = {}) {
      await ready();
      const req = {};
      if (!options.acceptAllDevices) {
        const filters = options.filters || [];
        const svc = [];
        filters.forEach((f) => (f.services || []).forEach((s) => svc.push(toUUID(s))));
        if (svc.length) req.services = [...new Set(svc)];
        // The plugin takes one name filter; with several, show every device instead.
        const names = filters.filter((f) => f.name);
        const prefixes = filters.filter((f) => f.namePrefix);
        if (names.length === 1 && !prefixes.length) req.name = names[0].name;
        if (prefixes.length === 1 && !names.length) req.namePrefix = prefixes[0].namePrefix;
      }
      if (options.optionalServices) req.optionalServices = options.optionalServices.map(toUUID);
      req.displayMode = 'list';
      let picked;
      try {
        picked = await queue(() => plugin.requestDevice(req));
      } catch (e) {
        throw domError('NotFoundError', 'User cancelled the requestDevice() chooser.');
      }
      const d = deviceFor(picked.deviceId, picked.name);
      save();
      return d;
    },
  };
}
