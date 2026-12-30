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

test('Auto detection enables opener-only controls without overriding the wall-panel draft', () => {
    const { context, element } = dashboard();
    context.serverStatus = { GDOSecurityType: 5, gdoAutoAvailable: true, gdoDetectedType: 0, builtInTTC: 0 };
    context.setElementsFromStatus(context.serverStatus);
    assert.equal(element('gdosecauto').checked, true);
    assert.equal(element('builtInTTCrow').style.display, 'none');
    assert.equal(element('useToggle').disabled, true);
    context.serverStatus.gdoDetectedType = 2;
    context.setElementsFromStatus({ gdoDetectedType: 2 });
    assert.equal(element('builtInTTCrow').style.display, 'table-row');
    assert.equal(element('useToggle').disabled, false);

    element('gdosecauto').checked = false;
    element('gdosec1wp').checked = true;
    context.toggleDCOpenClose({ value: '4' });
    assert.equal(element('builtInTTCrow').style.display, 'none');
    assert.equal(element('motionMotion').disabled, true);
    assert.equal(element('dcOpenClose').disabled, false);
    context.setElementsFromStatus({ gdoDetectedType: 2 });
    assert.equal(element('gdosec1wp').checked, true);
    assert.equal(element('gdosecauto').checked, false);
    assert.equal(element('builtInTTCrow').style.display, 'none');
});

test('switching between dry contact, Sec+ 2.0 and Auto preserves the edited close method and duration', () => {
    const { context, element } = dashboard();
    context.serverStatus = { GDOSecurityType: 5, gdoAutoAvailable: true, gdoDetectedType: 2,
        builtInTTC: 120, builtInTTCremaining: 30, builtInTTChold: false };
    context.setElementsFromStatus(context.serverStatus);
    assert.equal(element('ttcHoldButton').value, 'Hold');
    vm.runInContext('timerEdited = true;', context);
    element('builtInTTC').value = '7';
    context.updateBuiltInLabel('7');
    element('gdodrycontact').checked = true;
    context.toggleDCOpenClose({ value: '3' });
    assert.equal(element('localTTCrow').style.display, '');
    assert.equal(element('dcOpenClose').disabled, true);
    assert.equal(element('dcDebounceDuration').disabled, false);
    assert.equal(context.usesBuiltInTTC(), false);
    // Status and hold describe the actual door even while a different protocol is selected in Settings.
    context.serverStatus.builtInTTChold = true;
    context.setElementsFromStatus({ builtInTTChold: true, builtInTTCremaining: 22, builtInTTC: 120 });
    assert.equal(element('ttcHoldButton').value, 'Release');
    assert.equal(element('builtInTTC').value, '7');
    assert.equal(element('builtInTTCValue').innerText, '7');
    element('gdodrycontact').checked = false;
    context.toggleDCOpenClose({ value: '2' });
    assert.equal(context.usesBuiltInTTC(), true);
    assert.equal(element('builtInSliderRow').style.display, '');
    assert.equal(element('localTTClightRow').style.display, 'none');
    context.toggleDCOpenClose({ value: '5' });
    assert.equal(context.usesBuiltInTTC(), true);
    context.serverStatus.gdoDetectedType = 1;
    context.setElementsFromStatus({ gdoDetectedType: 1 });
    assert.equal(context.usesBuiltInTTC(), false);
    assert.equal(element('ttcHoldButton').style.display, 'none');
    assert.equal(element('builtInTTC').value, '7');
});

test('Sec+ 2.0 wall panel updates do not discard a pending switch to local close', () => {
    const { context, element } = dashboard();
    context.serverStatus = { GDOSecurityType: 2, builtInTTC: 120, TTCseconds: 0, TTClight: true };
    context.setElementsFromStatus(context.serverStatus);
    assert.equal(context.usesBuiltInTTC(), true);
    element('ttcModeBuiltIn').checked = false;
    element('ttcModeLocal').checked = true;
    element('TTCseconds').value = '8';
    element('TTClight').checked = false;
    vm.runInContext('timerEdited = true;', context);
    context.applyTTCMode();
    context.setElementsFromStatus({ builtInTTC: 360, TTCseconds: 0, TTClight: true });
    assert.equal(context.usesBuiltInTTC(), false);
    assert.equal(element('TTCseconds').value, '8');
    assert.equal(element('TTClight').checked, false);
    assert.equal(element('localTTCrow').style.display, '');
});

test('GDOLIB enables button debounce with hardwired inputs', () => {
    const { context, element } = dashboard();
    context.serverStatus.gdoAutoAvailable = true;
    context.toggleDCOpenClose({ value: '2' });
    assert.equal(element('motionWallPanelLabel').textContent, 'Wall Panel (button events)');
    element('dcOpenClose').checked = true;
    context.toggleHardwiredBypassRow();
    assert.equal(element('dcDebounceDuration').disabled, false);
    assert.equal(element('dcBypassTTC').disabled, false);
    element('dcOpenClose').checked = false;
    context.toggleHardwiredBypassRow();
    assert.equal(element('dcDebounceDuration').disabled, true);
    assert.equal(element('dcBypassTTC').disabled, true);
});

test('only send built-in timer changes to a selected Security+ 2.0 opener', () => {
    const { context } = dashboard();
    context.serverStatus = { GDOSecurityType: 5, gdoDetectedType: 0 };
    assert.deepEqual([...context.builtInTTCSettings(0)], []);
    context.serverStatus.gdoDetectedType = 2;
    assert.deepEqual([...context.builtInTTCSettings(0)], ['builtInTTC', 0]);
    context.toggleDCOpenClose({ value: '1' });
    assert.deepEqual([...context.builtInTTCSettings(0)], []);
});
