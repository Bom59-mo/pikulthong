/* Loaded into the POS page's <head> by www/index.html (as ble-polyfill.js).
 * Gives the page navigator.bluetooth backed by the native BLE plugin. */
import { Capacitor, registerPlugin } from '@capacitor/core';
import { createWebBluetooth } from './ble-polyfill.js';

(function () {
  if (!Capacitor.isNativePlatform()) return;
  window.PK_APP = 'capacitor';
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
