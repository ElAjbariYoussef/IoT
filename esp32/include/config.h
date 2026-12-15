/**
 * Smart Home ESP32 — configuration
 * =================================
 * Copy this file to `secrets.h` if you prefer keeping your credentials out of
 * git. `secrets.h` is loaded automatically and overrides the values below.
 *
 * Every value in this file can be overridden in `include/secrets.h`, which is
 * already listed in .gitignore.
 */
#pragma once

// Optional private overrides. Create esp32/include/secrets.h (ignored by git)
// and define any of the macros used below before the defaults are applied.
#if __has_include("secrets.h")
#include "secrets.h"
#endif

/* ------------------------------------------------------------------------- */
/* Wi-Fi                                                                      */
/* ------------------------------------------------------------------------- */
// The ESP32 only supports 2.4 GHz networks.
#ifndef WIFI_SSID
#define WIFI_SSID "YOUR_WIFI_SSID"
#endif
#ifndef WIFI_PASSWORD
#define WIFI_PASSWORD "YOUR_WIFI_PASSWORD"
#endif

/* ------------------------------------------------------------------------- */
/* MQTT broker                                                                */
/* ------------------------------------------------------------------------- */
// LAN IP of the machine running the Mosquitto broker and the Express API.
// Use a static DHCP reservation so the ESP32 always finds the server.
#ifndef MQTT_HOST
#define MQTT_HOST "192.168.1.10"
#endif
// The system Mosquitto service listens on 1883. Do not expose this port to
// the Internet; see the Security section of the README.
#ifndef MQTT_PORT
#define MQTT_PORT 1883
#endif
// Leave both empty for the local anonymous broker. Fill them in (and enable
// authentication in mosquitto.conf) if you secure the broker.
#ifndef MQTT_USER
#define MQTT_USER ""
#endif
#ifndef MQTT_PASSWORD
#define MQTT_PASSWORD ""
#endif

/* ------------------------------------------------------------------------- */
/* Identity                                                                   */
/* ------------------------------------------------------------------------- */
// Must match an ESP32 node registered in the admin portal (or add this node
// there first). Topics become home/<ESP_ID>/...
#ifndef ESP_ID
#define ESP_ID "esp32-01"
#endif
#ifndef DEVICE_NAME
#define DEVICE_NAME "ESP32 " ESP_ID
#endif
#define FW_VERSION "1.0.0"

/* ------------------------------------------------------------------------- */
/* Wiring                                                                     */
/* ------------------------------------------------------------------------- */
// Three PWM light slots. Use a transistor/MOSFET driver for LED strips; a
// bare GPIO can only source a few mA. GPIO 25/26/27 are safe output pins.
// The Express backend creates device ids <ESP_ID>_l1..l3 for every enabled slot.
#ifndef LED_L1_PIN
#define LED_L1_PIN 25
#endif
#ifndef LED_L2_PIN
#define LED_L2_PIN 26
#endif
#ifndef LED_L3_PIN
#define LED_L3_PIN 27
#endif

// DHT22 data pin. Power the sensor from 3.3 V and use a 10 kΩ pull-up.
#ifndef DHT_PIN
#define DHT_PIN 4
#endif
#ifndef DHT_TYPE
#define DHT_TYPE DHT22
#endif

// LDR voltage divider. The default wiring is:
//   3.3 V ── LDR ── GPIO 34 ── 10 kΩ ── GND
// which gives a HIGH raw value in bright light. If your module does the
// opposite, either swap LDR_RAW_AT_DARK / LDR_RAW_AT_BRIGHT or set
// LDR_PERCENT_INVERT to 1.
#ifndef LDR_PIN
#define LDR_PIN 34
#endif
#ifndef LDR_RAW_AT_DARK
#define LDR_RAW_AT_DARK 200
#endif
#ifndef LDR_RAW_AT_BRIGHT
#define LDR_RAW_AT_BRIGHT 3900
#endif
#ifndef LDR_PERCENT_INVERT
#define LDR_PERCENT_INVERT 0
#endif
#ifndef DEFAULT_LDR_THRESHOLD
#define DEFAULT_LDR_THRESHOLD 30.0f
#endif

/* ------------------------------------------------------------------------- */
/* Timing                                                                     */
/* ------------------------------------------------------------------------- */
#ifndef TELEMETRY_INTERVAL_MS
#define TELEMETRY_INTERVAL_MS 5000UL
#endif
#ifndef PRESENCE_INTERVAL_MS
#define PRESENCE_INTERVAL_MS 30000UL
#endif
#ifndef STATUS_INTERVAL_MS
#define STATUS_INTERVAL_MS 30000UL
#endif
#ifndef WIFI_RETRY_MS
#define WIFI_RETRY_MS 10000UL
#endif
#ifndef MQTT_RETRY_MS
#define MQTT_RETRY_MS 5000UL
#endif
#ifndef PING_ATTEMPTS
#define PING_ATTEMPTS 1
#endif

/* ------------------------------------------------------------------------- */
/* Presence detection                                                         */
/* ------------------------------------------------------------------------- */
// Fallback targets used on first boot. The admin portal can replace this list
// per node; the firmware stores it in NVS and keeps it across reboots.
// Use static DHCP reservations in your router. Random MAC addresses on modern
// phones do not matter for ICMP ping (we ping the IP). Some phones ignore ICMP
// while asleep — see the README for caveats.
#define MAX_PRESENCE_TARGETS 12

struct PresenceTarget {
    const char *name;
    const char *ip;
};

static const PresenceTarget PRESENCE_PEOPLE[] = {
    {"Propriétaire", "192.168.1.101"},
    {"Invité", "192.168.1.102"},
};

static const size_t PRESENCE_PEOPLE_COUNT =
    sizeof(PRESENCE_PEOPLE) / sizeof(PRESENCE_PEOPLE[0]);
