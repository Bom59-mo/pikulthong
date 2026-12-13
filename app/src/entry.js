/* Loaded into the POS page's <head> by www/index.html (as ble-polyfill.js).
 * Gives the page navigator.bluetooth backed by the native BLE plugin. */
import { Capacitor, registerPlugin } from '@capacitor/core';
import { createWebBluetooth } from './ble-polyfill.js';

(function () {
  if (!Capacitor.isNativePlatform()) return;
  window.PK_APP = 'capacitor';
  // iOS build patches the BLE plugin (scripts/patch-ble-ios.cjs) so one writeWithoutResponse
  // may carry many packets. The POS page sends bigger chunks when it sees this flag.
  if (Capacitor.getPlatform() === 'ios') window.PK_BLE_BULK = 1;
  const plugin = registerPlugin('BluetoothLe');
  let storage;
  try { storage = window.localStorage; } catch (e) { storage = { getItem: () => null, setItem: () => {}, removeItem: () => {} }; }
  const bluetooth = createWebBluetooth(plugin, storage);
  try {
    Object.defineProperty(navigator, 'bluetooth', { value: bluetooth, configurable: true });
  } catch (e) {
    navigator.bluetooth = bluetooth;
  }
})();
