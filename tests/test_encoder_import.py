"""Exercise encoder timing and dry-contact state transitions in the firmware source."""
from pathlib import Path
import subprocess
import tempfile
import unittest


class EncoderImport(unittest.TestCase):
    def test_step_gaps_and_limit_wobble(self):
        source = Path("src/encoder.cpp").read_text()
        limits = source[source.index("static constexpr uint32_t ENC_STOPPED_WATCHDOG_MIN_MS"):source.index("static constexpr int8_t ENC_DIRECTION_CHANGE_THRESHOLD")]
        timing = source[source.index("static constexpr uint32_t PROTOCOL_STALE_MS"):source.index("// ─── NVS persistence")]
        state = source[source.index("static void encoder_received("):source.index("  if (proto_state ==")]
        code = """
#include <algorithm>
#include <cassert>
#include <cstdint>
using _millis_t = uint64_t;
static uint64_t now = 100;
static uint64_t _millis() { return now; }
enum GarageDoorCurrentState { CURR_OPEN, CURR_CLOSED, CURR_OPENING, CURR_CLOSING, CURR_STOPPED };
struct {
    GarageDoorCurrentState encoder_door_state, protocol_door_state;
    int encoder_door_position;
} garage_door;
constexpr int DOOR_CONTROL_DRY_CONTACT = 3;
static int doorControlType = DOOR_CONTROL_DRY_CONTACT;
static GarageDoorCurrentState reported;
void update_door_state(GarageDoorCurrentState s) { reported = s; }
""" + limits + timing + state + """
}
int main() {
    assert(encoder_stopped_watchdog_ms() == 10000);
    enc_step_gap_ms_ = 50;
    assert(encoder_stopped_watchdog_ms() == 2000);
    enc_resumed_ = true;
    assert(encoder_stopped_watchdog_ms() == 10000);
    enc_move_gap_ms_ = 2600;
    assert(encoder_stopped_watchdog_ms() == 5200);
    enc_move_gap_ms_ = 6400;
    assert(encoder_stopped_watchdog_ms() == 10000);
    encoder_received(CURR_CLOSED);
    assert(reported == CURR_CLOSED && garage_door.encoder_door_position == 0);
    encoder_received(CURR_OPENING);
    now += 100;
    encoder_received(CURR_CLOSED);
    now += 1000;
    encoder_received(CURR_OPENING);
    assert(reported == CURR_CLOSED);
    now += 501;
    encoder_received(CURR_OPENING);
    assert(reported == CURR_OPENING);
    encoder_received(CURR_STOPPED);
    assert(reported == CURR_STOPPED);
    encoder_received(CURR_OPEN);
    assert(reported == CURR_OPEN && garage_door.encoder_door_position == 100);
}
"""
        with tempfile.TemporaryDirectory() as tmp:
            binary = Path(tmp) / "encoder"
            subprocess.run(["c++", "-std=c++17", "-x", "c++", "-", "-o", binary],
                           input=code, text=True, check=True)
            subprocess.run([binary], check=True)
