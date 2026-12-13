// Patches @capacitor-community/bluetooth-le (iOS) so writeWithoutResponse
// accepts a value longer than one BLE packet. The plugin used to hand the whole
// value to CoreBluetooth in one call, which silently drops what does not fit.
// Patched: the value is split into packets of maximumWriteValueLength and each
// packet is sent only when CoreBluetooth says it can take one more
// (canSendWriteWithoutResponse / peripheralIsReady). The call resolves once the
// last packet is queued. This lets the POS send receipts far faster than the
// old 100-bytes-then-wait-25-ms loop, without losing data inside the iPad.
// Runs on every `npm ci` (postinstall) and is safe to run twice.
const fs = require('fs');
const path = require('path');

const file = path.join(__dirname, '..', 'node_modules', '@capacitor-community', 'bluetooth-le',
  'ios', 'Sources', 'BluetoothLe', 'Device.swift');
if (!fs.existsSync(file)) { console.log('patch-ble-ios: Device.swift not found, skipped'); process.exit(0); }
let src = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');   // the published file has CRLF line endings
if (src.includes('PK_BULK_WRITE')) { console.log('patch-ble-ios: already patched'); process.exit(0); }

const props = '    private var callbackMap = [String: Callback]()';
const send = [
  '        let data: Data = stringToData(value)',
  '        self.peripheral.writeValue(data, for: characteristic, type: writeType)',
  '        if writeType == CBCharacteristicWriteType.withResponse {',
  '            self.setTimeout(key, "Write timeout.", timeout)',
  '        } else {',
  '            self.resolve(key, "Successfully written value.")',
  '        }',
].join('\n');
for (const [name, s] of [['properties', props], ['write body', send]]) {
  if (src.split(s).length !== 2) { console.error('patch-ble-ios: cannot find ' + name); process.exit(1); }
}

src = src.replace(props, () => props + '\n' + [
  '    // PK_BULK_WRITE: long writeWithoutResponse values, sent packet by packet with flow control',
  '    private var bulkPackets: [Data] = []',
  '    private var bulkCharacteristic: CBCharacteristic?',
  '    private var bulkKey: String?',
].join('\n'));

src = src.replace(send, () => [
  '        let data: Data = stringToData(value)',
  '        if writeType == CBCharacteristicWriteType.withResponse {',
  '            self.peripheral.writeValue(data, for: characteristic, type: writeType)',
  '            self.setTimeout(key, "Write timeout.", timeout)',
  '            return',
  '        }',
  '        let size = max(20, self.peripheral.maximumWriteValueLength(for: .withoutResponse))',
  '        var packets: [Data] = []',
  '        var start = 0',
  '        while start < data.count {',
  '            let end = min(start + size, data.count)',
  '            packets.append(data.subdata(in: start..<end))',
  '            start = end',
  '        }',
  '        self.bulkPackets = packets',
  '        self.bulkCharacteristic = characteristic',
  '        self.bulkKey = key',
  '        self.pumpBulk()',
].join('\n'));

const lastBrace = src.lastIndexOf('}');
src = src.slice(0, lastBrace) + [
  '',
  '    // PK_BULK_WRITE: send queued packets while CoreBluetooth has room',
  '    private func pumpBulk() {',
  '        guard let characteristic = self.bulkCharacteristic, let key = self.bulkKey else { return }',
  '        while !self.bulkPackets.isEmpty && self.peripheral.canSendWriteWithoutResponse {',
  '            self.peripheral.writeValue(self.bulkPackets.removeFirst(), for: characteristic, type: .withoutResponse)',
  '        }',
  '        if self.bulkPackets.isEmpty {',
  '            self.bulkCharacteristic = nil',
  '            self.bulkKey = nil',
  '            self.resolve(key, "Successfully written value.")',
  '        }',
  '    }',
  '',
  '    func peripheralIsReady(toSendWriteWithoutResponse peripheral: CBPeripheral) {',
  '        self.pumpBulk()',
  '    }',
  '}',
  '',
].join('\n');

fs.writeFileSync(file, src);
console.log('patch-ble-ios: patched ' + file);
