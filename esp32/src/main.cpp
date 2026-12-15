/**
 * Smart Home Automation — ESP32 firmware
 * ======================================
 *
 * Responsibilities
 *  - connect to Wi-Fi and to the authenticated Mosquitto listener
 *  - read a DHT22 (temperature / humidity) and an LDR (light level)
 *  - drive three physical light slots with PWM (on/off + brightness)
 *  - accept retained slot commands and the LDR threshold from the backend
 *  - detect the presence of phones by pinging their static LAN IPs
 *  - receive presence targets from the admin portal and keep them in NVS
 *  - publish telemetry, presence and status to MQTT
 *  - announce itself offline with an MQTT Last Will
 *
 * MQTT contract (ESP_ID comes from config.h / secrets.h)
 *  home/<id>/telemetry            ESP32 -> broker  JSON sensors, every 5 s
 *  home/<id>/status               ESP32 -> broker  retained online + LWT offline
 *  home/<id>/presence             ESP32 -> broker  reached phone IPs, every 30 s
 *  home/<id>/ldr/threshold/set    broker -> ESP32  retained threshold, 0..100
 *  home/<id>/leds/<slot>/set      broker -> ESP32  retained {"on":true,"level":80}
 *  home/<id>/leds/<slot>/state    ESP32 -> broker  retained acknowledgement
 *  home/<id>/cmd                  broker -> ESP32  {"cmd":"report"} or
 *                                                  {"cmd":"config","presenceTargets":[...]}
 */
#include <Arduino.h>
#include <WiFi.h>
#include <PubSubClient.h>
#include <DHT.h>
#include <ESP32Ping.h>
#include <ArduinoJson.h>
#include <Preferences.h>
#if __has_include(<esp_arduino_version.h>)
#include <esp_arduino_version.h>
#endif

#include "config.h"

#ifndef ESP_ARDUINO_VERSION_MAJOR
#define ESP_ARDUINO_VERSION_MAJOR 2
#endif

/* ------------------------------------------------------------------------- */
/* MQTT topics                                                                */
/* ------------------------------------------------------------------------- */
#define TOPIC_ROOT "home/" ESP_ID
static const char *TOPIC_TELEMETRY = TOPIC_ROOT "/telemetry";
static const char *TOPIC_STATUS = TOPIC_ROOT "/status";
static const char *TOPIC_PRESENCE = TOPIC_ROOT "/presence";
static const char *TOPIC_THRESHOLD_SET = TOPIC_ROOT "/ldr/threshold/set";
static const char *TOPIC_CMD = TOPIC_ROOT "/cmd";
static const char *LED_TOPIC_PREFIX = TOPIC_ROOT "/leds/";
static const char *LED_SET_FILTER = TOPIC_ROOT "/leds/+/set";

static const uint32_t PWM_FREQUENCY = 5000;
static const uint8_t PWM_RESOLUTION = 8;
static const uint16_t PWM_MAX_DUTY = (1 << PWM_RESOLUTION) - 1;

/* ------------------------------------------------------------------------- */
/* Devices                                                                    */
/* ------------------------------------------------------------------------- */
struct LedDevice {
    const char *slot;
    uint8_t pin;
    uint8_t channel;       // only used by the Arduino core 2.x LEDC API
    bool on;
    uint8_t level;
    uint8_t lastLevel;
    unsigned long lastCommandAt;
};

LedDevice leds[] = {
    {"l1", LED_L1_PIN, 0, false, 0, 80, 0},
    {"l2", LED_L2_PIN, 1, false, 0, 40, 0},
    {"l3", LED_L3_PIN, 2, false, 0, 30, 0},
};
static const size_t LED_COUNT = sizeof(leds) / sizeof(leds[0]);

struct PresenceEntry {
    char name[40];
    char ip[46];
};

static PresenceEntry gPresenceTargets[MAX_PRESENCE_TARGETS];
static size_t gPresenceTargetCount = 0;

/* ------------------------------------------------------------------------- */
/* Globals                                                                    */
/* ------------------------------------------------------------------------- */
DHT dht(DHT_PIN, DHT_TYPE);
WiFiClient wifiClient;
PubSubClient mqtt(wifiClient);
Preferences prefs;

float gTemperature = NAN;
float gHumidity = NAN;
int gLightPercent = -1;
int gLightRaw = 0;
bool gDark = false;
float gLdrThreshold = DEFAULT_LDR_THRESHOLD;

unsigned long gLastTelemetry = 0;
unsigned long gLastPresence = 0;
unsigned long gLastStatus = 0;
unsigned long gLastWifiAttempt = 0;
unsigned long gLastMqttAttempt = 0;
unsigned long gStartedAt = 0;

char gClientId[64];

/* ------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* ------------------------------------------------------------------------- */
static float round1(float value) {
    return roundf(value * 10.0f) / 10.0f;
}

static const char *resetReasonName() {
    switch (esp_reset_reason()) {
        case ESP_RST_POWERON: return "poweron";
        case ESP_RST_EXT: return "external";
        case ESP_RST_SW: return "software";
        case ESP_RST_PANIC: return "panic";
        case ESP_RST_INT_WDT: return "int_wdt";
        case ESP_RST_TASK_WDT: return "task_wdt";
        case ESP_RST_WDT: return "wdt";
        case ESP_RST_DEEPSLEEP: return "deepsleep";
        case ESP_RST_BROWNOUT: return "brownout";
        case ESP_RST_SDIO: return "sdio";
        default: return "unknown";
    }
}

bool publishJson(const char *topic, JsonDocument &doc, bool retained = false) {
    char payload[1536];
    size_t length = serializeJson(doc, payload, sizeof(payload));
    if (length == 0 || length >= sizeof(payload)) {
        Serial.printf("[mqtt] payload too large for %s\n", topic);
        return false;
    }
    bool ok = mqtt.publish(topic, (const uint8_t *)payload, (unsigned int)length, retained);
    if (!ok) {
        Serial.printf("[mqtt] publish failed: %s (%u bytes)\n", topic, (unsigned int)length);
    }
    return ok;
}

/* ------------------------------------------------------------------------- */
/* Presence targets                                                           */
/* ------------------------------------------------------------------------- */
void setDefaultPresenceTargets() {
    gPresenceTargetCount = 0;
    for (size_t i = 0; i < PRESENCE_PEOPLE_COUNT && i < MAX_PRESENCE_TARGETS; i++) {
        IPAddress address;
        if (!address.fromString(PRESENCE_PEOPLE[i].ip)) {
            continue;
        }
        PresenceEntry &entry = gPresenceTargets[gPresenceTargetCount];
        strlcpy(entry.name, PRESENCE_PEOPLE[i].name, sizeof(entry.name));
        strlcpy(entry.ip, PRESENCE_PEOPLE[i].ip, sizeof(entry.ip));
        gPresenceTargetCount++;
    }
}

void applyPresenceTargets(JsonArray targets) {
    size_t count = 0;
    for (JsonVariant item : targets) {
        if (count >= MAX_PRESENCE_TARGETS) {
            break;
        }
        const char *name = item["name"] | "";
        const char *ip = item["ip"] | "";
        IPAddress address;
        if (ip == nullptr || ip[0] == '\0' || !address.fromString(ip)) {
            continue;
        }
        PresenceEntry &entry = gPresenceTargets[count];
        strlcpy(entry.name, (name != nullptr && name[0] != '\0') ? name : ip, sizeof(entry.name));
        strlcpy(entry.ip, ip, sizeof(entry.ip));
        count++;
    }
    gPresenceTargetCount = count;
}

void loadPresenceTargets() {
    String saved = prefs.getString("presence", "");
    if (saved.length() == 0) {
        setDefaultPresenceTargets();
        return;
    }

    JsonDocument doc;
    DeserializationError error = deserializeJson(doc, saved);
    if (error) {
        Serial.printf("[presence] NVS JSON invalid: %s\n", error.c_str());
        setDefaultPresenceTargets();
        return;
    }

    JsonArray targets = doc.as<JsonArray>();
    if (targets.isNull()) {
        setDefaultPresenceTargets();
        return;
    }
    applyPresenceTargets(targets);
}

void savePresenceTargets(JsonArray targets) {
    JsonDocument clean;
    JsonArray out = clean.to<JsonArray>();

    for (JsonVariant item : targets) {
        if (out.size() >= MAX_PRESENCE_TARGETS) {
            break;
        }
        const char *name = item["name"] | "";
        const char *ip = item["ip"] | "";
        IPAddress address;
        if (ip == nullptr || ip[0] == '\0' || !address.fromString(ip)) {
            continue;
        }
        JsonObject entry = out.add<JsonObject>();
        entry["name"] = (name != nullptr && name[0] != '\0') ? name : ip;
        entry["ip"] = ip;
    }

    String json;
    serializeJson(clean, json);
    prefs.putString("presence", json);
    applyPresenceTargets(out);
    Serial.printf("[presence] %u target(s) saved to NVS\n", (unsigned int)gPresenceTargetCount);
}

/* ------------------------------------------------------------------------- */
/* LEDs                                                                       */
/* ------------------------------------------------------------------------- */
void ledsInit() {
    for (size_t i = 0; i < LED_COUNT; i++) {
        LedDevice &led = leds[i];
#if ESP_ARDUINO_VERSION_MAJOR >= 3
        ledcAttach(led.pin, PWM_FREQUENCY, PWM_RESOLUTION);
#else
        ledcSetup(led.channel, PWM_FREQUENCY, PWM_RESOLUTION);
        ledcAttachPin(led.pin, led.channel);
#endif
        led.on = false;
        led.level = 0;
    }
}

void writeLedPwm(const LedDevice &led, uint8_t percent) {
    uint32_t duty = ((uint32_t)percent * PWM_MAX_DUTY + 50) / 100;
#if ESP_ARDUINO_VERSION_MAJOR >= 3
    ledcWrite(led.pin, duty);
#else
    ledcWrite(led.channel, duty);
#endif
}

void publishLedState(const LedDevice &led) {
    JsonDocument doc;
    doc["slot"] = led.slot;
    doc["on"] = led.on;
    doc["level"] = led.level;
    doc["pin"] = led.pin;

    char topic[96];
    snprintf(topic, sizeof(topic), TOPIC_ROOT "/leds/%s/state", led.slot);
    publishJson(topic, doc, true);
}

void applyLed(LedDevice &led, bool on, int level, bool announce = true) {
    if (level < 0) level = 0;
    if (level > 100) level = 100;

    if (on && level == 0) {
        level = led.lastLevel > 0 ? led.lastLevel : 100;
    }
    if (!on) {
        level = 0;
    } else {
        led.lastLevel = (uint8_t)level;
    }

    led.on = on;
    led.level = (uint8_t)level;
    led.lastCommandAt = millis();
    writeLedPwm(led, led.level);

    Serial.printf("[led] %s -> %s %u%%\n", led.slot, on ? "ON" : "OFF", led.level);
    if (announce) {
        publishLedState(led);
    }
}

LedDevice *findLed(const String &slot) {
    for (size_t i = 0; i < LED_COUNT; i++) {
        if (slot == leds[i].slot) {
            return &leds[i];
        }
    }
    return nullptr;
}

/* ------------------------------------------------------------------------- */
/* Sensors                                                                    */
/* ------------------------------------------------------------------------- */
void readLight() {
    int raw = analogRead(LDR_PIN);
    gLightRaw = raw;

    const int span = (int)LDR_RAW_AT_BRIGHT - (int)LDR_RAW_AT_DARK;
    int percent;
    if (span == 0) {
        percent = 0;
    } else {
        percent = (int)lroundf(((float)raw - (float)LDR_RAW_AT_DARK) * 100.0f / (float)span);
    }
    if (percent < 0) percent = 0;
    if (percent > 100) percent = 100;
#if LDR_PERCENT_INVERT
    percent = 100 - percent;
#endif
    gLightPercent = percent;
    gDark = (float)gLightPercent < gLdrThreshold;
}

void readDht() {
    float temperature = dht.readTemperature();
    float humidity = dht.readHumidity();

    if (!isnan(temperature) && temperature > -40.0f && temperature < 80.0f) {
        gTemperature = temperature;
    } else {
        Serial.println("[dht] temperature read failed");
    }
    if (!isnan(humidity) && humidity >= 0.0f && humidity <= 100.0f) {
        gHumidity = humidity;
    } else {
        Serial.println("[dht] humidity read failed");
    }
}

/* ------------------------------------------------------------------------- */
/* MQTT publishing                                                            */
/* ------------------------------------------------------------------------- */
void publishStatus() {
    JsonDocument doc;
    doc["online"] = true;
    doc["id"] = ESP_ID;
    doc["name"] = DEVICE_NAME;
    doc["ip"] = WiFi.localIP().toString();
    doc["rssi"] = WiFi.RSSI();
    doc["uptime"] = (millis() - gStartedAt) / 1000UL;
    doc["heap"] = ESP.getFreeHeap();
    doc["firmware"] = FW_VERSION;
    doc["reset"] = resetReasonName();
    doc["presenceTargets"] = gPresenceTargetCount;
    publishJson(TOPIC_STATUS, doc, true);
}

void publishTelemetry() {
    readDht();
    readLight();

    JsonDocument doc;
    doc["id"] = ESP_ID;
    if (isnan(gTemperature)) {
        doc["temperature"] = nullptr;
    } else {
        doc["temperature"] = round1(gTemperature);
    }
    if (isnan(gHumidity)) {
        doc["humidity"] = nullptr;
    } else {
        doc["humidity"] = round1(gHumidity);
    }
    doc["light"] = gLightPercent;
    doc["lightRaw"] = gLightRaw;
    doc["dark"] = gDark;
    doc["threshold"] = round1(gLdrThreshold);
    doc["rssi"] = WiFi.RSSI();
    doc["ip"] = WiFi.localIP().toString();
    doc["uptime"] = (millis() - gStartedAt) / 1000UL;
    doc["heap"] = ESP.getFreeHeap();
    doc["firmware"] = FW_VERSION;
    doc["device"] = DEVICE_NAME;
    publishJson(TOPIC_TELEMETRY, doc);
}

void publishPresence() {
    if (WiFi.status() != WL_CONNECTED) {
        return;
    }

    unsigned long started = millis();
    bool anyone = false;

    JsonDocument doc;
    doc["id"] = ESP_ID;
    doc["device"] = DEVICE_NAME;
    JsonArray people = doc["people"].to<JsonArray>();

    for (size_t i = 0; i < gPresenceTargetCount; i++) {
        const PresenceEntry &target = gPresenceTargets[i];
        bool online = false;
        IPAddress address;
        if (address.fromString(target.ip)) {
            online = Ping.ping(address, PING_ATTEMPTS);
        } else {
            Serial.printf("[presence] invalid IP for %s: %s\n", target.name, target.ip);
        }

        JsonObject person = people.add<JsonObject>();
        person["name"] = target.name;
        person["ip"] = target.ip;
        person["online"] = online;
        if (online) {
            anyone = true;
        }
        Serial.printf("[presence] %-12s %-15s %s\n", target.name, target.ip, online ? "online" : "offline");
    }

    doc["anyone"] = anyone;
    doc["scanMs"] = (millis() - started);
    publishJson(TOPIC_PRESENCE, doc);
}

/* ------------------------------------------------------------------------- */
/* MQTT input                                                                 */
/* ------------------------------------------------------------------------- */
void handleThreshold(const char *payload) {
    float value = -1.0f;

    if (payload[0] == '{') {
        JsonDocument doc;
        DeserializationError error = deserializeJson(doc, payload);
        if (error) {
            Serial.printf("[threshold] invalid JSON: %s\n", error.c_str());
            return;
        }
        value = doc["threshold"] | -1.0f;
    } else {
        value = atof(payload);
    }

    if (!isfinite(value) || value < 0.0f || value > 100.0f) {
        Serial.printf("[threshold] rejected value: %s\n", payload);
        return;
    }

    gLdrThreshold = value;
    gDark = (float)gLightPercent < gLdrThreshold;
    prefs.putFloat("ldr_threshold", gLdrThreshold);
    Serial.printf("[threshold] set to %.1f%% (saved to NVS)\n", gLdrThreshold);
}

void handleLedCommand(const String &topic, const char *payload) {
    String slot = topic.substring(strlen(LED_TOPIC_PREFIX), topic.length() - 4);
    LedDevice *led = findLed(slot);
    if (led == nullptr) {
        Serial.printf("[led] unknown slot '%s'\n", slot.c_str());
        return;
    }

    JsonDocument doc;
    DeserializationError error = deserializeJson(doc, payload);
    if (error) {
        Serial.printf("[led] invalid JSON for %s: %s\n", slot.c_str(), error.c_str());
        return;
    }

    bool on = doc["on"] | false;
    int level = doc["level"] | (on ? 100 : 0);
    if (!doc["on"].is<bool>() && doc["level"].is<int>()) {
        on = level > 0;
    }
    applyLed(*led, on, level);
}

void handleCommand(const char *payload) {
    if (payload[0] != '{') {
        return;
    }

    JsonDocument doc;
    DeserializationError error = deserializeJson(doc, payload);
    if (error) {
        Serial.printf("[cmd] invalid JSON: %s\n", error.c_str());
        return;
    }

    const char *command = doc["cmd"] | "";

    if (doc["presenceTargets"].is<JsonArray>()) {
        JsonArray targets = doc["presenceTargets"].as<JsonArray>();
        savePresenceTargets(targets);
        gLastPresence = 0;
    }

    if (strcmp(command, "report") == 0) {
        Serial.println("[cmd] immediate report requested");
        gLastTelemetry = 0;
        gLastPresence = 0;
        publishStatus();
        if (mqtt.connected()) {
            publishTelemetry();
            publishPresence();
        }
    } else if (strcmp(command, "config") == 0) {
        Serial.println("[cmd] configuration applied");
        publishStatus();
    } else if (strcmp(command, "restart") == 0) {
        Serial.println("[cmd] restart requested");
        delay(200);
        ESP.restart();
    }
}

void mqttCallback(char *topic, byte *payload, unsigned int length) {
    char buffer[1024];
    size_t copyLength = length < sizeof(buffer) - 1 ? length : sizeof(buffer) - 1;
    memcpy(buffer, payload, copyLength);
    buffer[copyLength] = '\0';

    String topicString(topic);
    if (topicString == TOPIC_THRESHOLD_SET) {
        handleThreshold(buffer);
        return;
    }
    if (topicString == TOPIC_CMD) {
        handleCommand(buffer);
        return;
    }
    if (topicString.startsWith(LED_TOPIC_PREFIX) && topicString.endsWith("/set")) {
        handleLedCommand(topicString, buffer);
    }
}

/* ------------------------------------------------------------------------- */
/* Connectivity                                                               */
/* ------------------------------------------------------------------------- */
void startWifi() {
    Serial.printf("[wifi] connecting to %s\n", WIFI_SSID);
    WiFi.mode(WIFI_STA);
    WiFi.setSleep(false);
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
    gLastWifiAttempt = millis();
}

void ensureWifi() {
    if (WiFi.status() == WL_CONNECTED) {
        return;
    }
    unsigned long now = millis();
    if (now - gLastWifiAttempt < WIFI_RETRY_MS) {
        return;
    }
    Serial.printf("[wifi] retry (status %d)\n", (int)WiFi.status());
    WiFi.disconnect();
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
    gLastWifiAttempt = now;
}

void onMqttConnected() {
    Serial.printf("[mqtt] connected to %s:%d as %s\n", MQTT_HOST, MQTT_PORT, gClientId);

    mqtt.subscribe(TOPIC_THRESHOLD_SET, 1);
    mqtt.subscribe(LED_SET_FILTER, 1);
    mqtt.subscribe(TOPIC_CMD, 1);

    publishStatus();
    gLastTelemetry = 0;
    gLastPresence = 0;
    gLastStatus = millis();
}

void ensureMqtt() {
    if (WiFi.status() != WL_CONNECTED || mqtt.connected()) {
        return;
    }
    unsigned long now = millis();
    if (now - gLastMqttAttempt < MQTT_RETRY_MS) {
        return;
    }
    gLastMqttAttempt = now;

    const char *user = strlen(MQTT_USER) > 0 ? MQTT_USER : nullptr;
    const char *password = strlen(MQTT_PASSWORD) > 0 ? MQTT_PASSWORD : nullptr;
    const char *willPayload = "{\"online\":false}";

    bool connected;
    if (user != nullptr) {
        connected = mqtt.connect(gClientId, user, password, TOPIC_STATUS, 1, true, willPayload);
    } else {
        connected = mqtt.connect(gClientId, nullptr, nullptr, TOPIC_STATUS, 1, true, willPayload);
    }

    if (connected) {
        onMqttConnected();
    } else {
        Serial.printf("[mqtt] connection failed (state %d), retrying in %lus\n",
                      mqtt.state(), (unsigned long)(MQTT_RETRY_MS / 1000));
    }
}

/* ------------------------------------------------------------------------- */
/* Arduino lifecycle                                                          */
/* ------------------------------------------------------------------------- */
void setup() {
    Serial.begin(115200);
    delay(300);
    Serial.println();
    Serial.println("==============================================");
    Serial.printf(" %s — firmware %s\n", DEVICE_NAME, FW_VERSION);
    Serial.printf(" MQTT root: home/%s\n", ESP_ID);
    Serial.println("==============================================");

    gStartedAt = millis();

    prefs.begin("smarthome", false);
    gLdrThreshold = prefs.getFloat("ldr_threshold", DEFAULT_LDR_THRESHOLD);
    if (!isfinite(gLdrThreshold) || gLdrThreshold < 0.0f || gLdrThreshold > 100.0f) {
        gLdrThreshold = DEFAULT_LDR_THRESHOLD;
    }
    Serial.printf("[nvs] LDR threshold = %.1f%%\n", gLdrThreshold);
    loadPresenceTargets();
    Serial.printf("[nvs] presence targets = %u\n", (unsigned int)gPresenceTargetCount);

    analogReadResolution(12);
    analogSetAttenuation(ADC_11db);

    ledsInit();
    dht.begin();

    uint64_t mac = ESP.getEfuseMac();
    snprintf(gClientId, sizeof(gClientId), "smart-home-%s-%04X", ESP_ID, (unsigned int)(mac & 0xFFFF));
    Serial.printf("[mqtt] client id: %s\n", gClientId);

    mqtt.setServer(MQTT_HOST, MQTT_PORT);
    mqtt.setCallback(mqttCallback);
    mqtt.setBufferSize(2048);
    mqtt.setKeepAlive(30);
    mqtt.setSocketTimeout(5);

    startWifi();
}

void loop() {
    unsigned long now = millis();

    if (WiFi.status() != WL_CONNECTED) {
        ensureWifi();
        delay(10);
        return;
    }

    ensureMqtt();
    if (!mqtt.connected()) {
        delay(10);
        return;
    }

    mqtt.loop();

    if (now - gLastTelemetry >= TELEMETRY_INTERVAL_MS) {
        gLastTelemetry = now;
        publishTelemetry();
    }

    if (now - gLastStatus >= STATUS_INTERVAL_MS) {
        gLastStatus = now;
        publishStatus();
    }

    if (now - gLastPresence >= PRESENCE_INTERVAL_MS) {
        gLastPresence = now;
        publishPresence();
    }

    delay(10);
}
