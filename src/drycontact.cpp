/****************************************************************************
 * RATGDO HomeKit
 * https://ratcloud.llc
 * https://github.com/PaulWieland/ratgdo
 *
 * Copyright (c) 2023-25 David A Kerr... https://github.com/dkerr64/
 * All Rights Reserved.
 * Licensed under terms of the GPL-3.0 License.
 *
 * Contributions acknowledged from
 * Thomas Hagan... https://github.com/tlhagan
 *
 */

#ifdef USE_GDOLIB
#include "ratgdo.h"
#include "config.h"
#include "comms.h"
#include "drycontact.h"
#include "gdo.h"

namespace
{
    // Treat the door inputs as one switch. A partial release of a chord
    // must never issue another command, even after a long hold or reboot.
    struct Contact
    {
        uint8_t sample = 0;
        uint32_t changed = 0;
        bool armed = false;

        uint8_t press(uint8_t pins, uint32_t now, uint32_t debounce)
        {
            if (pins != sample)
            {
                sample = pins;
                changed = now;
            }
            if (now - changed < debounce)
                return 0;
            if (!sample)
                armed = true;
            else if (armed)
            {
                armed = false;
                return sample;
            }
            return 0;
        }
    };

    Contact doorButton, lightButton;
    bool enabled = false;
    bool ready = false;
}

void setup_drycontact()
{
    enabled = userConfig->getDCOpenClose();
    ready = false;
    if (!enabled)
        return;

    pinMode(DRY_CONTACT_OPEN_PIN, INPUT_PULLUP);
    pinMode(DRY_CONTACT_CLOSE_PIN, INPUT_PULLUP);
    pinMode(DRY_CONTACT_LIGHT_PIN, INPUT_PULLUP);
}

void drycontact_loop()
{
    if (!enabled)
        return;
    if (!comms_setup_done || !comms_status_done || !garage_door.active ||
        (doorControlType != 1 && doorControlType != 2))
    {
        ready = false;
        return;
    }

    const uint32_t now = millis();
    if (!ready)
    {
        doorButton = lightButton = Contact{};
        doorButton.changed = lightButton.changed = now;
        ready = true;
    }
    const uint32_t debounce = constrain(userConfig->getDCDebounceDuration(), 50U, 1000U);
    const uint8_t open = digitalRead(DRY_CONTACT_OPEN_PIN) == LOW;
    const uint8_t close = digitalRead(DRY_CONTACT_CLOSE_PIN) == LOW;
    switch (doorButton.press(open | (close << 1), now, debounce))
    {
    case 1:
        open_door();
        break;
    case 2:
        close_door(userConfig->getDCBypassTTC());
        break;
    case 3:
        toggle_door(userConfig->getDCBypassTTC());
        break;
    }
    if (lightButton.press(digitalRead(DRY_CONTACT_LIGHT_PIN) == LOW, now, debounce))
        gdo_light_toggle();
}

#else
// RATGDO project includes
#include "ratgdo.h"
#include "config.h"
#include "comms.h"
#include "drycontact.h"

// Logger tag
static const char *TAG = "ratgdo-drycontact";

static bool drycontact_setup_done = false;

void onOpenSwitchPress();
void onCloseSwitchPress();
void onLightSwitchPress();
void onOpenSwitchRelease();
void onCloseSwitchRelease();
void onLightSwitchRelease();

// Define OneButton objects for open/close pins
OneButton buttonOpen(DRY_CONTACT_OPEN_PIN, true, true); // Active low, with internal pull-up
OneButton buttonClose(DRY_CONTACT_CLOSE_PIN, true, true);
OneButton buttonLight(DRY_CONTACT_LIGHT_PIN, true, true);
bool dryContactDoorOpen = false;
bool dryContactDoorClose = false;
bool dryContactLightToggle = false;
bool previousDryContactDoorOpen = false;
bool previousDryContactDoorClose = false;
bool previousDryContactLightToggle = false;

void setup_drycontact()
{
    if (drycontact_setup_done)
        return;

    ESP_LOGI(TAG, "=== Setting up dry contact protocol");

    if (doorControlType == 0)
        doorControlType = userConfig->getDoorControlType();

    pinMode(DRY_CONTACT_OPEN_PIN, INPUT_PULLUP);
    pinMode(DRY_CONTACT_CLOSE_PIN, INPUT_PULLUP);
    pinMode(DRY_CONTACT_LIGHT_PIN, INPUT_PULLUP);

    buttonOpen.setDebounceMs(userConfig->getDCDebounceDuration());
    buttonClose.setDebounceMs(userConfig->getDCDebounceDuration());
    buttonLight.setDebounceMs(userConfig->getDCDebounceDuration());

    // Attach OneButton handlers
    buttonOpen.attachPress(onOpenSwitchPress);
    buttonClose.attachPress(onCloseSwitchPress);
    buttonLight.attachPress(onLightSwitchPress);;
    buttonOpen.attachLongPressStop(onOpenSwitchRelease);
    buttonClose.attachLongPressStop(onCloseSwitchRelease);
    buttonLight.attachLongPressStop(onLightSwitchRelease);

    drycontact_setup_done = true;
}

void drycontact_loop()
{
    if (!drycontact_setup_done)
        return;

    // Poll OneButton objects
    buttonOpen.tick();
    buttonClose.tick();
    buttonLight.tick();

    if (doorControlType == 3)
    {
        if (dryContactDoorOpen)
        {
            doorState = GarageDoorCurrentState::CURR_OPEN;
        }

        if (dryContactDoorClose)
        {
            doorState = GarageDoorCurrentState::CURR_CLOSED;
        }

        if (!dryContactDoorClose && !dryContactDoorOpen)
        {
            if (previousDryContactDoorClose)
            {
                doorState = GarageDoorCurrentState::CURR_OPENING;
            }
            else if (previousDryContactDoorOpen)
            {
                doorState = GarageDoorCurrentState::CURR_CLOSING;
            }
        }

        previousDryContactDoorOpen = dryContactDoorOpen;
        previousDryContactDoorClose = dryContactDoorClose;
    }
    else if (userConfig->getDCOpenClose())
    {
        // Dry contacts are repurposed as optional door open/close when we
        // are using Sec+ 1.0 or Sec+ 2.0 door control type
        bool bypassTTC = userConfig->getDCBypassTTC();
        if (dryContactDoorOpen && dryContactDoorClose)
        {
            ESP_LOGI(TAG, "Hardwired toggle requested");
            toggle_door(bypassTTC);
            dryContactDoorOpen = false;
            dryContactDoorClose = false;
        }
        else
        {
            if (dryContactDoorOpen)
            {
                open_door();
                dryContactDoorOpen = false;
            }

            if (dryContactDoorClose)
            {
                close_door(bypassTTC);
                dryContactDoorClose = false;
            }
        }

        if (dryContactLightToggle)
        {
            toggle_light();
            dryContactLightToggle = false;
        }
    }
}

/*************************** DRY CONTACT CONTROL OF DOOR ***************************/
// Functions for sensing GDO open/closed
void onOpenSwitchPress()
{
    dryContactDoorOpen = true;
    ESP_LOGI(TAG, "Open switch pressed");
}

void onCloseSwitchPress()
{
    dryContactDoorClose = true;
    ESP_LOGI(TAG, "Close switch pressed");
}

void onLightSwitchPress()
{
    dryContactLightToggle = true;
    ESP_LOGI(TAG, "Light Toggle switch pressed");
}

void onOpenSwitchRelease()
{
    dryContactDoorOpen = false;
    ESP_LOGI(TAG, "Open switch released");
}

void onCloseSwitchRelease()
{
    dryContactDoorClose = false;
    ESP_LOGI(TAG, "Close switch released");
}

void onLightSwitchRelease()
{
    dryContactLightToggle = false;
    ESP_LOGI(TAG, "Light Toggle switch released");
}

#endif // not USE_GDOLIB
