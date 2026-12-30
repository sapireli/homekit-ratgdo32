const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');

function page() {
    const requests = [];
    const context = vm.createContext({
        console: { warn() {} },
        TextEncoder, Uint8Array, alert() {},
        loaderElem: { style: {} },
        serverStatus: { passwordRequired: true, includeSensitive: false },
        evtSource: { close() { requests.push('close'); } },
        async checkStatus() { requests.push('refresh'); context.serverStatus.includeSensitive = true; },
        async fetch(url, options) {
            requests.push([url, options.headers['X-API-Key']]);
            return { ok: true, status: 200 };
        },
    });
    vm.runInContext(readFileSync('src/www/auth.js', 'utf8'), context);
    return { context, requests };
}

test('public requests omit the credential header', async () => {
    const { context, requests } = page();
    context.serverStatus.passwordRequired = false;
    context.serverStatus.includeSensitive = true;
    assert.equal(await context.checkAuth(), true);
    assert.deepEqual(requests, [['auth', undefined]]);
});

test('signing in replaces the public subscription with authenticated status', async () => {
    const { context, requests } = page();
    context.passwordHash = 'test-key';
    assert.equal(await context.checkAuth(), true);
    assert.deepEqual(requests, [['auth', 'test-key'], 'close', 'refresh']);
    assert.equal(context.loaderElem.style.visibility, 'hidden');
});

test('rejected credentials are discarded and do not start a stream', async () => {
    const { context, requests } = page();
    context.passwordHash = 'bad-key';
    context.fetch = async () => ({ ok: false, status: 403 });
    assert.equal(await context.checkAuth(), false);
    assert.equal(context.passwordHash, undefined);
    assert.deepEqual(requests, []);
});
