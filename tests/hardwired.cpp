#include <algorithm>
#include <cassert>
#include <cstdint>
#include <string>

#define USE_GDOLIB
enum { DRY_CONTACT_OPEN_PIN = 1, DRY_CONTACT_CLOSE_PIN = 2, DRY_CONTACT_LIGHT_PIN = 4,
       INPUT_PULLUP = 8, LOW = 0 };
struct Config {
    bool enabled = false, bypass = false;
    bool getDCOpenClose() { return enabled; }
    bool getDCBypassTTC() { return bypass; }
    unsigned getDCDebounceDuration() { return 100; }
} config;
auto userConfig = &config;
struct { bool active = true; } garage_door;
bool comms_setup_done = true, comms_status_done = false;
int doorControlType = 0, inputs = 0, pins = 0;
uint32_t clockMs = UINT32_MAX - 350;
uint32_t millis() { return clockMs; }
void pinMode(int pin, int mode) { assert(mode == INPUT_PULLUP); inputs |= pin; }
int digitalRead(int pin) { return !(pins & pin); }
using std::clamp;
#define constrain clamp
std::string events;
void open_door() { events += 'O'; }
void close_door(bool bypass) { events += bypass ? 'C' : 'c'; }
void toggle_door(bool bypass) { events += bypass ? 'T' : 't'; }
void gdo_light_toggle() { events += 'L'; }

#include "drycontact.cpp"

void sample(int mask, unsigned elapsed = 100)
{
    pins = mask;
    drycontact_loop();
    clockMs += elapsed;
    drycontact_loop();
}

int main()
{
    setup_drycontact();
    sample(3);
    assert(!inputs);
    config.enabled = true;
    setup_drycontact();
    assert(inputs == 7);
    sample(0);
    sample(3);
    doorControlType = 2;
    comms_status_done = true;
    sample(3);
    sample(1);
    assert(events.empty());
    sample(0);
    sample(1, 20);
    sample(3, 99);
    assert(events.empty());
    sample(3, 2000);
    sample(2);
    sample(0, 20);
    sample(1);
    assert(events == "t");
    sample(0);
    sample(2);
    sample(0);
    config.bypass = true;
    doorControlType = 1;
    sample(3);
    sample(0);
    sample(1);
    sample(5);
    sample(0);
    sample(2);
    assert(events == "tcTOLC");
    doorControlType = 3;
    sample(0);
    sample(7);
    assert(events == "tcTOLC");
}
