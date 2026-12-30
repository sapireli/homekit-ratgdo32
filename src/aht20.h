/****************************************************************************
 * RATGDO HomeKit
 * https://ratcloud.llc
 * https://github.com/PaulWieland/ratgdo
 *
 * Copyright (c) 2023-25 David A Kerr... https://github.com/dkerr64/
 * All Rights Reserved.
 * Licensed under terms of the GPL-3.0 License.
 *
 */
#pragma once

#ifdef USE_AHT20
#if !defined(USE_DHT22) || !defined(RATGDO32_DISCO)
#error "USE_AHT20 needs USE_DHT22 for HomeKit and RATGDO32_DISCO for sensor pins"
#endif
extern bool aht20_detected;
void setup_aht20();
void aht20_start();
// One result per trigger, at least 100ms later. A failed read yields NAN.
bool aht20_read(float &celsius, float &humidity);
#else
constexpr bool aht20_detected = false;
inline void setup_aht20() {}
#endif
