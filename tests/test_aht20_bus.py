"""Exercise the production AHT20 state machine with both GRGDO1 bus layouts."""
from pathlib import Path
import subprocess
import tempfile
import unittest

HARNESS = r"""
#include <cassert>
#include <cmath>
#include <cstdint>
#include <cstddef>
#define ESP_LOGI(...) ((void)TAG)
#define ESP_LOGW(...) ((void)TAG)
using _millis_t = uint32_t;
static _millis_t nowMs = 0;
static _millis_t _millis() { return nowMs; }
static void delay(unsigned n) { nowMs += n; }
static bool vehicle_setup_done = false, vehicle_bus_ready = false;
constexpr int GPIO_NUM_NC = -1;
constexpr int SENSOR_SDA_PIN = 3, SENSOR_SCL_PIN = 1;
constexpr int AHT20_SDA_PIN = SHARED ? 3 : 7, AHT20_SCL_PIN = SHARED ? 1 : 19;
#ifdef GRGDO1_V1
static bool console = true;
static void release_serial_console_for_i2c() { console = false; }
static void restore_serial_console_after_i2c() { console = true; }
#endif
struct TestWire {
    int sda = -1;
    bool ack = true, busy = false, failRestore = false;
    unsigned reads = 0, starts = 0;
    size_t index = 0;
    bool begin(int pin, int) {
        assert(sda == -1);
        if (failRestore && pin == SENSOR_SDA_PIN) return false;
        ++starts;
        sda = pin;
        return true;
    }
    void end() { sda = -1; }
    void beginTransmission(uint8_t addr) {
        assert(addr == 0x38 && sda == AHT20_SDA_PIN);
    }
    int endTransmission() { return ack ? 0 : 2; }
    size_t write(const uint8_t *, size_t n) { return n; }
    size_t requestFrom(uint8_t addr, size_t n) {
        assert(addr == 0x38 && sda == AHT20_SDA_PIN);
        ++reads;
        index = 0;
        return n;
    }
    int read() {
        const int bytes[] = {busy ? 0x88 : 0x08, 0x80, 0, 6, 0, 0};
        return bytes[index++];
    }
} Wire;
SENSOR_CODE
int main() {
    // A failed probe must give the shared UART back.
    Wire.ack = false;
    setup_aht20();
    assert(!aht20_detected && Wire.sda == -1);
#ifdef GRGDO1_V1
    assert(console);
#endif
    Wire.ack = true;
    vehicle_setup_done = vehicle_bus_ready = Wire.begin(SENSOR_SDA_PIN, SENSOR_SCL_PIN);
    setup_aht20();
    assert(aht20_detected && Wire.sda == SENSOR_SDA_PIN);
    nowMs = UINT32_MAX - 10;
    float temp = 0, humidity = 0;
    aht20_start();
    const auto reads = Wire.reads;
    nowMs += 99;
    assert(!aht20_read(temp, humidity) && Wire.reads == reads);
    assert(Wire.sda == SENSOR_SDA_PIN && vehicle_bus_ready);
    ++nowMs;
    assert(aht20_read(temp, humidity) && temp == 25 && humidity == 50);
    assert(!aht20_read(temp, humidity) && Wire.sda == SENSOR_SDA_PIN);
    Wire.busy = true;
    aht20_start();
    nowMs += 100;
    assert(aht20_read(temp, humidity) && std::isnan(temp) && std::isnan(humidity));
    assert(vehicle_bus_ready && Wire.sda == SENSOR_SDA_PIN);
    Wire.ack = false;
    aht20_start();
    nowMs += 100;
    assert(aht20_read(temp, humidity) && std::isnan(temp));
    assert(vehicle_bus_ready && Wire.sda == SENSOR_SDA_PIN);
    if (SHARED) {
        assert(Wire.starts == 2);
    } else {
        Wire.failRestore = true;
        aht20_start();
        assert(!vehicle_bus_ready && Wire.sda == -1);
    }
}
"""


class AHT20BusTest(unittest.TestCase):
    def test_bus_switching(self):
        code = (Path(__file__).resolve().parents[1] / "src/aht20.cpp").read_text()
        sensor = code[code.index("// Logger tag"):code.index("#endif // USE_AHT20")]
        with tempfile.TemporaryDirectory() as folder:
            binary = Path(folder) / "bus"
            for flags in (["-DSHARED=1", "-DGRGDO1_V1"], ["-DSHARED=0"]):
                with self.subTest(flags=flags):
                    subprocess.run(["c++", "-std=c++17", "-Wall", "-Wextra", "-Werror",
                                    *flags, "-x", "c++", "-", "-o", str(binary)],
                                   input=HARNESS.replace("SENSOR_CODE", sensor), text=True, check=True)
                    subprocess.run([str(binary)], check=True)
