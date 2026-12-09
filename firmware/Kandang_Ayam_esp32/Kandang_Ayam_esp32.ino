/*
 * ============================================================
 *  SMART KANDANG AYAM (CLOSE HOUSE) - Firmware ESP32  [Modul B5]
 *  Arduino framework (kompatibel ESP32 core 2.x dan 3.x)
 *  + MODE SIMULASI (tes alur ESP32 -> API -> database tanpa sensor)
 *
 *  Library (Library Manager):
 *    - "DHT sensor library" by Adafruit (+ Adafruit Unified Sensor)
 *    - "ArduinoJson" by Benoit Blanchon (v6 atau v7)
 * ------------------------------------------------------------
 *  MODE SIMULASI
 *   - Default saat boot ditentukan oleh SIM_MODE_DEFAULT (true/false).
 *   - Bisa diganti saat berjalan lewat Serial Monitor (115200, newline):
 *        sim on    -> aktifkan simulasi
 *        sim off   -> kembali ke sensor asli
 *        sim       -> lihat status + statistik OK/GAGAL
 *        send      -> kirim 1 data sekarang juga
 *   - Saat simulasi: sensor TIDAK dibaca (ESP32 boleh tanpa sensor),
 *     data dibuat ACAK dalam rentang SIM_*_MIN/MAX (lihat konfigurasi),
 *     lalu dikirim ke server dengan alur POST yang SAMA seperti asli.
 *   - Kipas otomatis tetap bekerja mengikuti suhu simulasi.
 *   - Tiap SIM_NULL_EVERY siklus, satu field sengaja dibuat null
 *     untuk menguji penanganan null di ingest.php / database.
 *
 *  SKEMA WIRING RINGKAS
 *
 *  DHT22     : VCC 3.3V | DATA -> GPIO4 (+pull-up 10k ke 3.3V) | GND
 *  MQ-135    : VCC 5V | GND | AOUT -> [divider] -> GPIO34 (ADC1)
 *  HC-SR04 #1 (air minum)  : TRIG GPIO25 | ECHO GPIO32 (via divider)
 *  HC-SR04 #2 (pakan)      : TRIG GPIO26 | ECHO GPIO33 (via divider)
 *  HC-SR04 #3 (disinfektan): TRIG GPIO27 | ECHO GPIO35 (via divider)
 *  AC Dimmer : VCC 3.3V/5V (sisi logika) | GND | ZC -> GPIO18 | PWM(gate) -> GPIO19
 *  Tachometer (opsional, aktifkan #define USE_TACH): sinyal -> GPIO23
 *
 *  VOLTAGE DIVIDER (WAJIB, ESP32 hanya toleran 3.3V):
 *    Sinyal 5V --[R1 10k]--+--[R2 20k]-- GND
 *                          +--> pin ESP32   (5V x 20/30 = 3.33V)
 *    Berlaku untuk: AOUT MQ-135, ECHO HC-SR04 x3 (dan tacho bila 5V).
 *    Jika memakai divider lain, ubah MQ_DIVIDER_FACTOR = (R1+R2)/R2.
 *
 *  !!! PERINGATAN KESELAMATAN TEGANGAN AC (220V) !!!
 *   - Gunakan HANYA modul dimmer ber-isolasi optocoupler (mis. RobotDyn).
 *     Jangan pernah menyambung ESP32 langsung ke jala-jala AC.
 *   - Pasang kipas/dimmer di dalam box tertutup, ber-grounding, dengan
 *     MCB/fuse yang sesuai. Matikan listrik sebelum memegang rangkaian.
 *   - Pengerjaan wiring AC sebaiknya oleh orang yang kompeten.
 *   - Dimmer fase hanya cocok untuk kipas/motor yang mendukung dimming
 *     (jenis shaded-pole / universal / kapasitor tertentu). Cek spesifikasi.
 * ============================================================
 */

#include <Arduino.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include <DHT.h>
#include <ArduinoJson.h>
#include <esp_task_wdt.h>

// ---------- Deteksi versi core ESP32 ----------
#if defined(ESP_ARDUINO_VERSION_MAJOR) && (ESP_ARDUINO_VERSION_MAJOR >= 3)
  #define ESP_CORE_V3 1
#else
  #define ESP_CORE_V3 0
#endif

// ============================================================
//  KONFIGURASI (ubah di sini)
// ============================================================
// --- WiFi & server ---
#define WIFI_SSID        "ISI_NAMA_WIFI"
#define WIFI_PASS        "ISI_PASSWORD_WIFI"
#define SERVER_IP        "192.168.1.8"      // IP komputer XAMPP
#define API_KEY          "ISI_API_KEY"  // harus sama dg DEVICE_API_KEY di config.php
#define DEVICE_ID        "kandang-Simulate"
#define SEND_INTERVAL_MS 5000UL
#define HTTP_TIMEOUT_MS  4000
#define WIFI_RETRY_MS    10000UL

// --- MODE SIMULASI ---
#define SIM_MODE_DEFAULT   true             // true = boot langsung mode simulasi
#define SIM_DEVICE_ID      DEVICE_ID        // ganti mis. "kandang-sim" agar data tes terpisah
                                            // (pastikan device itu dikenali server/DB Anda)
#define SIM_SEND_INTERVAL_MS 3000UL         // interval kirim saat simulasi
#define SIM_NULL_EVERY     10               // tiap N siklus, 1 field jadi null (0 = nonaktif)

// Rentang nilai acak simulasi (min..max)
#define SIM_TEMP_MIN       22.0f            // suhu (C)
#define SIM_TEMP_MAX       38.0f
#define SIM_HUM_MIN        40.0f            // kelembaban (%)
#define SIM_HUM_MAX        95.0f
#define SIM_PPM_MIN        0.0f             // amonia (ppm)
#define SIM_PPM_MAX        60.0f
#define SIM_MQRAW_MIN      600              // ADC mentah MQ-135
#define SIM_MQRAW_MAX      2400
#define SIM_WATER_MIN      3.0f             // jarak air (cm)
#define SIM_WATER_MAX      25.0f
#define SIM_FEED_MIN       3.0f             // jarak pakan (cm)
#define SIM_FEED_MAX       30.0f
#define SIM_DISINF_MIN     3.0f             // jarak disinfektan (cm)
#define SIM_DISINF_MAX     20.0f

// --- Pin ---
#define PIN_DHT          4
#define DHT_TYPE         DHT22
#define PIN_MQ135        34
#define PIN_TRIG_WATER   25
#define PIN_ECHO_WATER   32
#define PIN_TRIG_FEED    26
#define PIN_ECHO_FEED    33
#define PIN_TRIG_DISINF  27
#define PIN_ECHO_DISINF  35
#define PIN_DIM_ZC       18
#define PIN_DIM_GATE     19
#define PIN_TACH         23

// --- Tachometer (opsional): hapus/komentari baris ini jika tidak terpasang ---
// #define USE_TACH
#define TACH_PPR         2          // jumlah pulsa per putaran kipas

// --- MQ-135 ---
#define MQ_RL_KOHM        10.0f     // resistor beban RL (kOhm)
#define MQ_R0_KOHM        20.0f     // R0 HASIL KALIBRASI di udara bersih (kOhm) -> WAJIB dikalibrasi
#define MQ_VCC            5.0f      // suplai sensor
#define MQ_DIVIDER_FACTOR 1.5f      // (R1+R2)/R2 untuk divider 10k/20k
#define MQ_ADC_VREF       3.3f
#define MQ_NH3_A          102.2f    // kurva NH3: ppm = A * (Rs/R0)^B
#define MQ_NH3_B          (-2.473f)
#define MQ_WARMUP_MS      60000UL   // ppm dikirim null selama pemanasan awal
#define MQ_PPM_MAX        500.0f

// --- Ultrasonik ---
#define US_SAMPLES        5
#define US_TIMEOUT_US     30000UL   // timeout pulseIn 30 ms
#define US_MIN_CM         2.0f
#define US_MAX_CM         400.0f

// --- Kontrol kipas otomatis berdasarkan suhu ---
#define FAN_TEMP_T1       27.0f     // < T1        -> FAN_PCT_L0
#define FAN_TEMP_T2       30.0f     // T1..T2      -> FAN_PCT_L1
#define FAN_TEMP_T3       33.0f     // T2..T3      -> FAN_PCT_L2 ; > T3 -> FAN_PCT_L3
#define FAN_PCT_L0        30
#define FAN_PCT_L1        50
#define FAN_PCT_L2        75
#define FAN_PCT_L3        100
#define FAN_HYST_C        0.5f      // histeresis turun level (cegah kipas "bolak-balik")
#define FAN_FAILSAFE_PCT  75        // dipakai bila sensor suhu gagal baca

// --- Dimmer (fase) ---
#define AC_HALF_CYCLE_US  10000UL   // 50 Hz -> setengah gelombang 10 ms
#define DIM_MAX_DELAY_US  8500UL    // delay trigger untuk daya paling kecil
#define DIM_MIN_DELAY_US  300UL     // delay trigger untuk 100%

// --- Watchdog ---
#define WDT_TIMEOUT_S     15

// ============================================================
//  VARIABEL GLOBAL
// ============================================================
DHT dht(PIN_DHT, DHT_TYPE);

static const char* SERVER_URL = "http://" SERVER_IP "/Kandang_Ayam/api/ingest.php";

unsigned long lastSendMs   = 0;
unsigned long lastWifiTry  = 0;
bool          firstCycle   = true;
bool          wasWifiUp    = false;   // status WiFi pada iterasi loop sebelumnya
unsigned long lastWaitMsg  = 0;       // pembatas pesan "menunggu WiFi"
unsigned long bootMs       = 0;

// Mode simulasi
bool          g_simMode    = SIM_MODE_DEFAULT;
uint32_t      g_simCycle   = 0;       // jumlah siklus simulasi
uint32_t      g_simOk      = 0;       // POST sukses (HTTP 2xx)
uint32_t      g_simFail    = 0;       // POST gagal
bool          g_forceSend  = false;   // perintah "send"

// Dimmer
volatile uint32_t g_dimDelayUs = 0;   // 0 = kipas mati (tidak ada trigger)
volatile uint32_t g_lastZcUs   = 0;
volatile bool     g_fanOn      = false;
hw_timer_t*       dimTimer     = nullptr;
int               g_fanPct     = 0;
int               g_fanLevel   = 0;

// Tachometer
volatile uint32_t g_tachCount  = 0;
unsigned long     lastTachMs   = 0;

// ============================================================
//  DIMMER AC (zero-cross + timer hardware)
// ============================================================
// Timer habis -> beri pulsa gate triac (gate dipertahankan HIGH sampai ZC berikutnya;
// triac otomatis mati di zero-cross sehingga aman).
void IRAM_ATTR onDimTimer() {
  digitalWrite(PIN_DIM_GATE, HIGH);
}

// Zero-cross terdeteksi -> matikan gate, lalu jadwalkan trigger berikutnya.
void IRAM_ATTR onZeroCross() {
  uint32_t now = micros();
  if ((uint32_t)(now - g_lastZcUs) < 5000UL) return;   // abaikan noise (<5 ms)
  g_lastZcUs = now;
  digitalWrite(PIN_DIM_GATE, LOW);
  uint32_t d = g_dimDelayUs;
  if (d == 0) return;                                   // kipas mati
#if ESP_CORE_V3
  timerWrite(dimTimer, 0);
  timerAlarm(dimTimer, d, false, 0);
#else
  timerWrite(dimTimer, 0);
  timerAlarmWrite(dimTimer, d, false);
  timerAlarmEnable(dimTimer);
#endif
}

void dimmerBegin() {
  pinMode(PIN_DIM_GATE, OUTPUT);
  digitalWrite(PIN_DIM_GATE, LOW);
  pinMode(PIN_DIM_ZC, INPUT);
#if ESP_CORE_V3
  dimTimer = timerBegin(1000000);                 // 1 MHz -> 1 tick = 1 us
  timerAttachInterrupt(dimTimer, &onDimTimer);
#else
  dimTimer = timerBegin(0, 80, true);             // 80 MHz / 80 = 1 MHz
  timerAttachInterrupt(dimTimer, &onDimTimer, true);
#endif
  attachInterrupt(digitalPinToInterrupt(PIN_DIM_ZC), onZeroCross, RISING);
}

// Atur kecepatan kipas 0..100 %
void setFanSpeed(int pct) {
  if (pct < 0) pct = 0;
  if (pct > 100) pct = 100;
  g_fanPct = pct;
  if (pct == 0) {
    g_dimDelayUs = 0;
    g_fanOn = false;
    digitalWrite(PIN_DIM_GATE, LOW);
  } else {
    // pct tinggi -> delay kecil -> daya besar (pemetaan linear terhadap delay)
    uint32_t d = DIM_MAX_DELAY_US -
                 (uint32_t)((DIM_MAX_DELAY_US - DIM_MIN_DELAY_US) * (uint32_t)pct / 100UL);
    g_dimDelayUs = d;
    g_fanOn = true;
  }
}

// Kecepatan target berdasarkan suhu (dengan histeresis). NaN -> failsafe.
int fanTargetFromTemp(float t) {
  if (isnan(t)) return FAN_FAILSAFE_PCT;
  const float th[3] = { FAN_TEMP_T1, FAN_TEMP_T2, FAN_TEMP_T3 };
  const int   sp[4] = { FAN_PCT_L0, FAN_PCT_L1, FAN_PCT_L2, FAN_PCT_L3 };
  int lvl = g_fanLevel;
  while (lvl < 3 && t >= th[lvl]) lvl++;                 // naik level
  while (lvl > 0 && t < th[lvl - 1] - FAN_HYST_C) lvl--; // turun level (dengan histeresis)
  g_fanLevel = lvl;
  return sp[lvl];
}

// ============================================================
//  TACHOMETER (opsional)
// ============================================================
#ifdef USE_TACH
void IRAM_ATTR onTachPulse() { g_tachCount++; }
#endif

// Return RPM atau -1 jika tacho tidak aktif
long readFanRpm() {
#ifdef USE_TACH
  unsigned long now = millis();
  noInterrupts();
  uint32_t cnt = g_tachCount;
  g_tachCount = 0;
  interrupts();
  unsigned long dt = now - lastTachMs;
  lastTachMs = now;
  if (dt == 0) return 0;
  return (long)((cnt * 60000UL) / ((unsigned long)TACH_PPR * dt));
#else
  return -1;
#endif
}

// ============================================================
//  SENSOR
// ============================================================
// Median dari array kecil (insertion sort)
float medianOf(float* a, int n) {
  for (int i = 1; i < n; i++) {
    float k = a[i]; int j = i - 1;
    while (j >= 0 && a[j] > k) { a[j + 1] = a[j]; j--; }
    a[j + 1] = k;
  }
  return a[n / 2];
}

// Jarak (cm) median 5 pembacaan; NAN jika tidak valid
float readDistanceCm(int trig, int echo) {
  float valid[US_SAMPLES];
  int n = 0;
  for (int i = 0; i < US_SAMPLES; i++) {
    digitalWrite(trig, LOW);  delayMicroseconds(2);
    digitalWrite(trig, HIGH); delayMicroseconds(10);
    digitalWrite(trig, LOW);
    unsigned long dur = pulseIn(echo, HIGH, US_TIMEOUT_US);
    if (dur > 0) {
      float cm = dur * 0.0343f / 2.0f;
      if (cm >= US_MIN_CM && cm <= US_MAX_CM) valid[n++] = cm;
    }
    delay(30);                      // jeda antar ping agar tidak saling gema
    esp_task_wdt_reset();
  }
  if (n < 3) return NAN;            // data terlalu sedikit -> tidak valid
  return medianOf(valid, n);
}

// Baca MQ-135: raw ADC (rata-rata 16x) + ppm amonia
int readMqRaw() {
  uint32_t sum = 0;
  for (int i = 0; i < 16; i++) { sum += analogRead(PIN_MQ135); delay(2); }
  return (int)(sum / 16);
}

float mqRawToPpm(int raw) {
  if (millis() - bootMs < MQ_WARMUP_MS) return NAN;       // masih pemanasan
  float vAdc  = (raw / 4095.0f) * MQ_ADC_VREF;
  float vOut  = vAdc * MQ_DIVIDER_FACTOR;                 // tegangan asli di pin AOUT
  if (vOut < 0.05f || vOut >= MQ_VCC) return NAN;         // di luar jangkauan
  float rs    = MQ_RL_KOHM * (MQ_VCC - vOut) / vOut;      // Rs = RL*(Vc-Vout)/Vout
  float ratio = rs / MQ_R0_KOHM;
  float ppm   = MQ_NH3_A * powf(ratio, MQ_NH3_B);
  if (isnan(ppm) || ppm < 0) return NAN;
  if (ppm > MQ_PPM_MAX) ppm = MQ_PPM_MAX;
  return ppm;
}

// ============================================================
//  SIMULASI DATA
// ============================================================
// Angka acak float di antara lo..hi
static float simRand(float lo, float hi) {
  return lo + (hi - lo) * (random(0, 10001) / 10000.0f);
}

// Hasilkan 1 set data ACAK (tiap siklus nilainya berbeda-beda).
void simGenerate(float& t, float& h, int& mqRaw, float& ppm,
                 float& dWater, float& dFeed, float& dDisinf, long& rpm) {
  t       = simRand(SIM_TEMP_MIN,   SIM_TEMP_MAX);
  h       = simRand(SIM_HUM_MIN,    SIM_HUM_MAX);
  ppm     = simRand(SIM_PPM_MIN,    SIM_PPM_MAX);
  mqRaw   = (int)simRand(SIM_MQRAW_MIN, SIM_MQRAW_MAX);
  dWater  = simRand(SIM_WATER_MIN,  SIM_WATER_MAX);
  dFeed   = simRand(SIM_FEED_MIN,   SIM_FEED_MAX);
  dDisinf = simRand(SIM_DISINF_MIN, SIM_DISINF_MAX);

  // RPM acak di sekitar kecepatan kipas saat ini (100% ~ 1500 rpm)
  rpm = (long)(g_fanPct * 15 + simRand(-30.0f, 30.0f));
  if (rpm < 0) rpm = 0;

  // Sesekali sengaja kirim null untuk uji penanganan null di server/DB
  if (SIM_NULL_EVERY > 0 && g_simCycle > 0 && (g_simCycle % SIM_NULL_EVERY) == 0) {
    switch ((g_simCycle / SIM_NULL_EVERY) % 4) {
      case 0: t = NAN; h = NAN;  Serial.println("[SIM] Uji null: temperature & humidity"); break;
      case 1: ppm = NAN;         Serial.println("[SIM] Uji null: ammonia_ppm");            break;
      case 2: dWater = NAN;      Serial.println("[SIM] Uji null: water_distance_cm");      break;
      case 3: dFeed = NAN;       Serial.println("[SIM] Uji null: feed_distance_cm");       break;
    }
  }
}

// ============================================================
//  WIFI (non-blocking)
// ============================================================
void wifiMaintain() {
  if (WiFi.status() == WL_CONNECTED) return;
  unsigned long now = millis();
  if (now - lastWifiTry >= WIFI_RETRY_MS) {
    lastWifiTry = now;
    Serial.println("[WiFi] Terputus, mencoba menyambung ulang...");
    WiFi.disconnect();
    WiFi.begin(WIFI_SSID, WIFI_PASS);
  }
}

// ============================================================
//  KIRIM DATA
// ============================================================
static void putFloat(JsonDocument& doc, const char* key, float v) {
  if (isnan(v)) doc[key] = nullptr;
  else doc[key] = roundf(v * 100.0f) / 100.0f;
}

// Return kode HTTP (>0), atau <=0 bila gagal / dilewati
int sendData(float temp, float hum, int mqRaw, float ppm,
             float dWater, float dFeed, float dDisinf, long rpm) {
#if ARDUINOJSON_VERSION_MAJOR >= 7
  JsonDocument doc;
#else
  StaticJsonDocument<512> doc;
#endif
  doc["device_id"] = g_simMode ? SIM_DEVICE_ID : DEVICE_ID;
  putFloat(doc, "temperature", temp);
  putFloat(doc, "humidity", hum);
  putFloat(doc, "ammonia_ppm", ppm);
  doc["ammonia_raw"] = mqRaw;
  putFloat(doc, "water_distance_cm", dWater);
  putFloat(doc, "feed_distance_cm", dFeed);
  putFloat(doc, "disinfectant_distance_cm", dDisinf);
  doc["fan_speed_pct"] = g_fanPct;
  if (rpm < 0) doc["fan_rpm"] = nullptr; else doc["fan_rpm"] = rpm;

  String body;
  serializeJson(doc, body);
  Serial.println(String(g_simMode ? "[POST-SIM] " : "[POST] ") + body);

  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("[POST] Dilewati: WiFi belum terhubung");
    return -100;
  }

  HTTPClient http;
  http.setConnectTimeout(HTTP_TIMEOUT_MS);
  http.setTimeout(HTTP_TIMEOUT_MS);
  if (!http.begin(SERVER_URL)) {
    Serial.println("[POST] Gagal http.begin()");
    return -101;
  }
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-API-KEY", API_KEY);
  int code = http.POST(body);
  if (code > 0) {
    Serial.printf("[POST] HTTP %d -> %s\n", code, http.getString().c_str());
  } else {
    Serial.printf("[POST] GAGAL: %s\n", http.errorToString(code).c_str());
  }
  http.end();
  return code;
}

// ============================================================
//  PERINTAH SERIAL (untuk mode simulasi)
// ============================================================
void printSimStatus() {
  //Serial.printf("[SIM] Mode: %s | Siklus: %lu | OK: %lu | GAGAL: %lu\n",
  //              g_simMode ? "AKTIF" : "NONAKTIF",
  //              (unsigned long)g_simCycle, (unsigned long)g_simOk, (unsigned long)g_simFail);
}

void handleSerial() {
  if (!Serial.available()) return;
  String cmd = Serial.readStringUntil('\n');
  cmd.trim();
  cmd.toLowerCase();
  if (cmd.length() == 0) return;

  if (cmd == "sim on") {
    g_simMode = true;
    g_simCycle = 0; g_simOk = 0; g_simFail = 0;
    g_forceSend = true;
    Serial.println("[SIM] Mode simulasi DIAKTIFKAN (sensor tidak dibaca)");
  } else if (cmd == "sim off") {
    g_simMode = false;
    g_forceSend = true;
    printSimStatus();
    Serial.println("[SIM] Mode simulasi DIMATIKAN (kembali ke sensor asli)");
  } else if (cmd == "sim") {
    printSimStatus();
  } else if (cmd == "send") {
    g_forceSend = true;
  } else {
    Serial.println("Perintah: sim on | sim off | sim | send");
  }
}

// ============================================================
//  SETUP & LOOP
// ============================================================
void setup() {
  Serial.begin(115200);
  Serial.setTimeout(50);
  delay(200);
  Serial.println("\n=== Smart Kandang Ayam - ESP32 ===");
  bootMs = millis();
  randomSeed(esp_random());

  // Watchdog
#if ESP_CORE_V3
  esp_task_wdt_config_t wdtCfg = {
    .timeout_ms = WDT_TIMEOUT_S * 1000,
    .idle_core_mask = 0,
    .trigger_panic = true
  };
  esp_task_wdt_reconfigure(&wdtCfg);
#else
  esp_task_wdt_init(WDT_TIMEOUT_S, true);
#endif
  esp_task_wdt_add(NULL);

  // Sensor
  dht.begin();
  analogReadResolution(12);
  analogSetPinAttenuation(PIN_MQ135, ADC_11db);   // jangkauan ~0-3.3V

  pinMode(PIN_TRIG_WATER, OUTPUT);  pinMode(PIN_ECHO_WATER, INPUT);
  pinMode(PIN_TRIG_FEED,  OUTPUT);  pinMode(PIN_ECHO_FEED,  INPUT);
  pinMode(PIN_TRIG_DISINF, OUTPUT); pinMode(PIN_ECHO_DISINF, INPUT);

#ifdef USE_TACH
  pinMode(PIN_TACH, INPUT_PULLUP);
  attachInterrupt(digitalPinToInterrupt(PIN_TACH), onTachPulse, FALLING);
  lastTachMs = millis();
#endif

  // Dimmer & kipas (mulai dengan failsafe)
  dimmerBegin();
  setFanSpeed(FAN_FAILSAFE_PCT);

  // WiFi (tidak menunggu / non-blocking)
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  lastWifiTry = millis();

  Serial.printf("[SIM] Mode simulasi saat boot: %s  (ketik 'sim on' / 'sim off')\n",
                g_simMode ? "AKTIF" : "NONAKTIF");
}

void loop() {
  esp_task_wdt_reset();
  wifiMaintain();
  handleSerial();

  // --- Tunggu WiFi tersambung dulu; simulasi/pengiriman baru jalan setelah itu ---
  if (WiFi.status() != WL_CONNECTED) {
    wasWifiUp = false;
    if (millis() - lastWaitMsg >= 2000UL) {
      lastWaitMsg = millis();
      Serial.printf("[WiFi] Menunggu koneksi ke \"%s\" ... (simulasi ditahan)\n", WIFI_SSID);
    }
    delay(100);
    return;
  }
  if (!wasWifiUp) {                       // baru saja tersambung / tersambung ulang
    wasWifiUp = true;
    Serial.printf("[WiFi] Terhubung. IP ESP32: %s | Server: %s\n",
                  WiFi.localIP().toString().c_str(), SERVER_IP);
    firstCycle = true;                    // langsung kirim data pertama
  }

  unsigned long interval = g_simMode ? SIM_SEND_INTERVAL_MS : SEND_INTERVAL_MS;

  if (firstCycle || g_forceSend || (millis() - lastSendMs >= interval)) {
    firstCycle = false;
    g_forceSend = false;
    lastSendMs = millis();

    float t, h, ppm, dWater, dFeed, dDisinf;
    int   mqRaw;
    long  rpm;

    if (g_simMode) {
      // --- DATA SIMULASI (tanpa baca sensor) ---
      // rpm diisi dari g_fanPct saat ini, lalu kipas diperbarui dari suhu
      simGenerate(t, h, mqRaw, ppm, dWater, dFeed, dDisinf, rpm);
      setFanSpeed(fanTargetFromTemp(t));
      g_simCycle++;
    } else {
      // --- Baca DHT22 (coba ulang sekali bila gagal) ---
      t = dht.readTemperature();
      h = dht.readHumidity();
      if (isnan(t) || isnan(h)) {
        delay(300);
        t = dht.readTemperature();
        h = dht.readHumidity();
      }
      esp_task_wdt_reset();

      // --- MQ-135 ---
      mqRaw = readMqRaw();
      ppm   = mqRawToPpm(mqRaw);

      // --- HC-SR04 x3 ---
      dWater  = readDistanceCm(PIN_TRIG_WATER,  PIN_ECHO_WATER);
      dFeed   = readDistanceCm(PIN_TRIG_FEED,   PIN_ECHO_FEED);
      dDisinf = readDistanceCm(PIN_TRIG_DISINF, PIN_ECHO_DISINF);

      // --- Kontrol kipas otomatis + baca tacho ---
      setFanSpeed(fanTargetFromTemp(t));
      rpm = readFanRpm();
    }

    // --- Kirim ke server ---
    int code = sendData(t, h, mqRaw, ppm, dWater, dFeed, dDisinf, rpm);

    if (g_simMode) {
      if (code >= 200 && code < 300) {
        g_simOk++;
        //Serial.printf("[SIM] OK  - server menerima data (HTTP %d) | total OK=%lu GAGAL=%lu\n",
        //              code, (unsigned long)g_simOk, (unsigned long)g_simFail);
      } else {
        g_simFail++;
        //Serial.printf("[SIM] GAGAL (kode %d) | total OK=%lu GAGAL=%lu -> cek WiFi/IP/API key/ingest.php\n",
        //              code, (unsigned long)g_simOk, (unsigned long)g_simFail);
      }
    }
  }

  delay(10);   // beri waktu task WiFi
}