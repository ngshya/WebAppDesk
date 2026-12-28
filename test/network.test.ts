import assert from 'node:assert/strict';
import { test } from 'node:test';
import { networkKey } from '../src/core/network.js';

const v4 = (address: string, internal = false) => ({ address, family: 'IPv4', internal });
const v6 = (address: string) => ({ address, family: 'IPv6', internal: false });

test('another Wi-Fi or a VPN is another network', () => {
  const home = networkKey({ lo0: [v4('127.0.0.1', true)], en0: [v4('192.168.1.20')] });
  assert.equal(networkKey({ en0: [v4('192.168.1.20')] }), home, 'the computer itself does not count');
  assert.notEqual(networkKey({ en0: [v4('10.1.2.3')] }), home);
  assert.notEqual(networkKey({ en0: [v4('192.168.1.20')], utun4: [v4('10.8.0.2')] }), home);
  assert.equal(networkKey({}), '');
});

test('what changes by itself in the same network is ignored', () => {
  const key = networkKey({ en0: [v6('2001:db8:1:2:aaaa:bbbb:cccc:dddd')] });
  assert.equal(networkKey({ en0: [v6('2001:db8:1:2::9')] }), key, 'the private part of an address is new every day');
  assert.equal(networkKey({ en0: [v6('fe80::1%en0'), v6('2001:db8:1:2::9')] }), key);
  assert.notEqual(networkKey({ en0: [v6('2001:db8:1:3::9')] }), key);
  assert.equal(networkKey({ en1: [v4('10.0.0.1')], en0: [v4('10.0.0.2')] }), networkKey({ en0: [v4('10.0.0.2')], en1: [v4('10.0.0.1')] }), 'nor the order');
});
