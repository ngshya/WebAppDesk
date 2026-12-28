import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toProxyConfig } from '../src/core/proxy.js';

test('proxy: checked addresses only, local sites stay direct', () => {
  assert.deepEqual(toProxyConfig({ mode: 'system', address: '', bypass: '' }), { mode: 'system' });
  assert.deepEqual(toProxyConfig({ mode: 'fixed', address: 'proxy.test:8080', bypass: '*.office.test' }),
    { mode: 'fixed_servers', proxyRules: 'http://proxy.test:8080', proxyBypassRules: '<local>;*.office.test' });
  assert.equal(toProxyConfig({ mode: 'fixed', address: 'socks5://127.0.0.1:1080', bypass: '' })?.proxyRules, 'socks5://127.0.0.1:1080');
  assert.deepEqual(toProxyConfig({ mode: 'pac', address: 'https://a.test/p.pac', bypass: '' }), { mode: 'pac_script', pacScript: 'https://a.test/p.pac' });
  // A password must not end up in the settings file. A typing mistake must not mean "no proxy".
  for (const address of ['', 'proxy', 'http://user:secret@proxy.test:80', 'direct://', 'a.test:80;b.test:80', 'ftp://a.test:21']) {
    assert.equal(toProxyConfig({ mode: 'fixed', address, bypass: '' }), null, address);
  }
  assert.equal(toProxyConfig({ mode: 'pac', address: 'file:///etc/x', bypass: '' }), null);
});
