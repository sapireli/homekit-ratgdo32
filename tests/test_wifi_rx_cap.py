"""Exercise the production Wi-Fi wrapper without loading the ESP32 radio."""
from pathlib import Path
import subprocess
import tempfile
import unittest


class WifiRxCap(unittest.TestCase):
    def test_config_copy_and_limits(self):
        source = Path("src/ratgdo.cpp").read_text()
        start = source.index("const int WIFI_MAX_DYNAMIC_RX_BUFFERS")
        wrapper = source[start:source.index("#endif", start)]
        main = """
#include <cassert>
#include <initializer_list>
using esp_err_t = int;
struct wifi_init_config_t { int dynamic_rx_buf_num; int other; };
static int observed;
extern "C" int __real_esp_wifi_init(const wifi_init_config_t *cfg) {
    if (!cfg) return -1;
    assert(cfg->other == 42);
    observed = cfg->dynamic_rx_buf_num;
    return 7;
}
""" + wrapper + """
int main() {
    assert(__wrap_esp_wifi_init(nullptr) == -1);
    for (int n : {0, 1, 8, 16, 17, 32}) {
        const wifi_init_config_t cfg{n, 42};
        assert(__wrap_esp_wifi_init(&cfg) == 7);
        assert(cfg.dynamic_rx_buf_num == n);
        assert(observed == ((n == 0 || n > 16) ? 16 : n));
    }
}
"""
        with tempfile.TemporaryDirectory() as tmp:
            binary = Path(tmp) / "wifi"
            subprocess.run(["c++", "-std=c++17", "-x", "c++", "-", "-o", binary],
                           input=main, text=True, check=True)
            subprocess.run([binary], check=True)
