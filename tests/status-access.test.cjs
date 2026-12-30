const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');

function dashboard() {
    const ids = new Map();
    for (const [, id] of readFileSync('src/www/index.html', 'utf8').matchAll(/\bid="([^"]+)"/g)) {
        ids.set(id, { style: {}, replaceChildren() {}, tagName: 'SPAN' });
    }
    function element(id) {
        assert.ok(ids.has(id), 'Missing element: ' + id);
        return ids.get(id);
    }
    const context = vm.createContext({
        crypto: require('node:crypto').webcrypto, console, TextEncoder, Uint8Array,
        document: { getElementById: element }, localStorage: { getItem: () => 'F' },
    });
    vm.runInContext(readFileSync('src/www/functions.js', 'utf8'), context);
    return { context, element };
}

test('public status disables door and TTC commands and clears cached sensor readings', () => {
    const { context, element } = dashboard();
    context.serverStatus = { includeSensitive: false, passwordRequired: true,
        protectSensitive: true, TemperatureRead: 20, HumidityRead: 35, builtInTTChold: true };
    context.setElementsFromStatus(context.serverStatus);
    assert.equal(element('doorStatus').hidden, true);
    assert.equal(element('doorButton').disabled, true);
    assert.equal(element('ttcHoldButton').disabled, true);
    assert.equal(element('dht22Row').style.display, 'none');
    assert.equal(context.serverStatus.TemperatureRead, undefined);
    assert.equal(context.serverStatus.HumidityRead, undefined);
    assert.equal(element('protectSensitive').disabled, false);
});

test('authenticated status restores controls and displays the local temperature format', () => {
    const { context, element } = dashboard();
    context.serverStatus = { includeSensitive: true, passwordRequired: true, protectSensitive: true,
        TemperatureRead: 20, HumidityRead: 35 };
    context.setElementsFromStatus(context.serverStatus);
    assert.equal(element('doorStatus').hidden, false);
    assert.equal(element('doorButton').disabled, false);
    assert.equal(element('ttcHoldButton').disabled, false);
    assert.equal(element('TemperatureRead').innerHTML, '68.0&deg;F');
    assert.equal(element('HumidityRead').innerHTML, '35.0%');
    assert.equal(element('guestStatus').style.display, 'none');
});

test('turning off password protection disables the sensitive setting', () => {
    const { context, element } = dashboard();
    context.setElementsFromStatus({ passwordRequired: false, protectSensitive: false, includeSensitive: true });
    assert.equal(element('protectSensitive').disabled, true);
    assert.equal(element('lightButton').disabled, false);
});
