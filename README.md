# esp-wasm



https://github.com/user-attachments/assets/2882351a-78eb-490b-93de-1b445b6149a8



An ESP32-S3 IDE that runs entirely in the browser. You write Arduino or ESP-IDF code in
Monaco, clang and GNU ld compile and link it as WebAssembly, and it flashes over USB with
Web Serial. No backend: the site is static files. Needs Chrome or Edge (Web Serial).

## Features

| | |
|---|---|
| **Flash** | One click: compile, enter download mode (DTR/RTS), flash, reset, serial monitor (115200 baud, ESP-IDF colours). The port is remembered. |
| **Arduino / ESP-IDF** | Toolbar switch. Sketches (`setup()`/`loop()`) use arduino-esp32 3.3.12 on ESP-IDF 6.0.3. ESP-IDF programs (`app_main()`) are plain C. Each mode keeps its own code. |
| **Libraries** | Built in: the core libraries plus 16 popular ones. A missing header shows matching [PlatformIO](https://registry.platformio.org) libraries: **Install** adds one with its dependencies, and the build runs again. |
| **Completions** | The Arduino-ESP32 API as you type: functions with their parameters, constants, `Serial.`/`Wire.`/`WiFi.` methods (inherited ones too), parameter hints, and plain-language notes on hover. Read from the sysroot's headers by `toolchain/arduino-api.mjs` (run it again after a new toolchain). |
| **Examples** | 555 examples of the core and libraries for this configuration, searchable by title and code. |
| **Trace** | Highlights the running line, with a fading trail of recent lines. Pause, step over/into/out, breakpoints. |
| **Reset / Disconnect** | Restart the chip, or release the serial port for another program. |
| **CH32V003** | A third mode for the WCH CH32V003 (RISC-V, 16 KB flash) with [ch32fun](https://github.com/cnlohr/ch32fun) or [WCH's Arduino core](https://github.com/openwch/arduino_core_ch32): compiles in the browser and flashes over the board's USB-serial chip (with WCH's UART bootloader), or downloads `ch32v003.bin`/`.hex`. 66 of ch32fun's examples, plus the Arduino core's Wire/SPI/EEPROM examples. See [below](#ch32v003). |

Build speed: blink ~0.4 s, a NeoPixel sketch ~2 s. A library compiles once, then it's cached.

## Arduino

- **Core libraries:** WiFi, Network, NetworkClientSecure, HTTPClient, HTTPUpdate,
  WebServer, ESPmDNS, DNSServer, AsyncUDP, NetBIOS, ArduinoOTA, Ethernet, BLE (NimBLE),
  ESP_NOW, ESP_I2S, Wire, SPI, Preferences, EEPROM, FS, SD, SD_MMC, SPIFFS, FFat,
  LittleFS, Ticker, Update, Hash, Console.
  - Left out because they need extra components: Zigbee, Matter, RainMaker, OpenThread,
    Insights, ESP_SR, ESP_Video, WiFiProv, PPP.
  - Left out because they need classic Bluetooth, which the S3 doesn't have:
    BluetoothSerial, SimpleBLE.
- **Popular libraries** ([toolchain/arduino-libraries.txt](toolchain/arduino-libraries.txt)):
  Adafruit NeoPixel, FastLED, ArduinoJson, PubSubClient, Adafruit GFX/BusIO/Unified
  Sensor/SSD1306/SH110X/seesaw, DHT, U8g2, WebSockets, AsyncTCP, ESPAsyncWebServer, ESP32 BLE Keyboard.
- **Like the Arduino IDE:** `Arduino.h` is included automatically, and function
  prototypes are generated.
- **`Serial`** is the port you flash over: the native USB port or UART0. ESP-IDF's
  console goes to both.
- **Flash layout (4 MB):** a 3 MB app and an 896 KB SPIFFS/LittleFS partition, as in
  Arduino's "Huge APP".

### Installed libraries

- **Storage:** kept in the browser (IndexedDB) and gzip-compressed. NimBLE-Arduino's
  5.9 MB of sources is stored as 1 MB.
- **Compiled objects** are cached too, so only the first build compiles a library
  (NimBLE-Arduino: ~30 s once, then ~3 s builds).
- **Managing them:** they're listed at the top of the Examples panel, with ✕ to remove
  one. If a library doesn't compile (often written for Arduino-ESP32 2.x),
  **Remove and show alternatives** brings the suggestions back.
- **Downloads** come from the library's GitHub repository through jsDelivr.
  PlatformIO's own download can't be fetched from a browser, because its redirect sends
  a duplicate CORS header.
- **Old ESP-IDF headers** that ESP-IDF 6 removed (`driver/adc.h`) get an empty stand-in
  with a warning.

## Working in a folder on your computer

In Chrome and Edge (File System Access API), **Folder** opens a folder you choose:

- Click a source file to edit it. Its folder is the project that gets built and flashed: the files
  beside it and in its `src/`. Other text files open as extra tabs.
- Nothing is written until you save (⌘S / Ctrl+S, or **Save**). Unsaved files are marked ●, and
  closing or reloading the page then asks whether to leave. Building uses what's in the editor.
- Opening an example writes it into a folder of its own, with `esp-wasm.json` recording its board.
  Existing files are never overwritten: a changed copy is kept and the new one gets a number.
- After a reload the folder comes back; if the browser wants permission again, click **Reopen**.

**Close folder** returns to the project kept in the browser.

## Trace (debugging without JTAG)

Tick **Trace** and flash. The debugger bar works with the usual keys:

| Key | Action |
|---|---|
| F6 / F5 | pause / continue |
| F10 | step over |
| F11 | step into |
| Shift+F11 | step out |
| gutter click | breakpoint |

- **The running line** is highlighted. Lines that ran recently glow and fade over
  ~1.5 s. The minimap shows both, plus breakpoints. The editor only scrolls when
  execution stops.
- **How it works:**
  1. The build adds a hook at every statement and basic block of *your* code (clang
     `-fsanitize-coverage=trace-pc`, plus `src/debug/statement-hooks.ts`).
  2. The runtime (`src/debug/trace-runtime.cpp`) reports addresses over serial as hidden
     escape sequences.
  3. The browser maps them to lines with the DWARF line table.
  4. Pausing blocks only your task; USB, Wi-Fi and other tasks keep running.
- **Limits:**
  - Pause and step work in Arduino sketches only; ESP-IDF programs only show the line.
  - In a Trace build, `Serial.read()` doesn't receive data, because the debugger owns
    the serial input.
  - Code in interrupts is highlighted but never paused.
  - Trace builds use `-O0` and add a hook to every statement, so they're larger and slower.

## Inspect (hardware debugging over USB-JTAG)

**Inspect** opens a DevTools-style panel that talks to the ESP32-S3's built-in USB-JTAG
(WebUSB, Chrome/Edge; no extra hardware, use the board's native USB port). With the panel
open, **Flash** builds with full debug info (`-O0 -gdwarf-4`, no Trace hooks), then the
inspector connects by itself. It's written for students who don't know the ESP32-S3: it
explains what it shows in plain language instead of raw hex.

- **In the editor**:
  - The line about to run is highlighted, and the line that just ran is marked.
  - Variable values appear in gray after the line.
  - Gutter breakpoints become hardware breakpoints (two available).
- **Stepping**:
  - Pause, Continue, Next line, Step into and Next instruction, on both CPU cores.
  - **Auto-step** steps on its own (by line, step over, by instruction or from breakpoint
    to breakpoint) and records every stop.
  - The recording slider replays recorded stops, with their variables, registers and pins.
  - "Next line" from another task (the idle task, while your code waits in `delay()` or
    `vTaskDelay()`) runs to where your code continues.
- **Tabs**:
  - **Variables**: locals and globals, with objects readable member by member. Library
    classes are explained from their source comments; Adafruit_NeoPixel, for example, is
    decoded into LEDs, pin, brightness and colours.
  - **Call stack**: the chain of calls on each core.
  - **Pins**: each GPIO's level, a history sparkline (hover for the time in clock
    cycles), its direction with pull resistors, and the peripheral signal routed to it.
  - **Program**: where `app.bin` sits in flash, with readable disassembly. It shows
    register values next to the instructions and hover-highlights the matching source line.
  - **Registers**: the CPU registers, with their history.
  - **Memory**: one search over every peripheral register, its description (from the
    Technical Reference Manual) and your variables. Registers whose read has a side effect
    (FIFOs) are never read.
  - **History**: every stop and value change.
- **Live values**: short pauses (about 50 ms) to refresh values while the program runs. The
  chip's watchdogs are held off while it's paused.
- **Crashes** are detected and explained from the panic message on the serial monitor;
  **Restart** resets the chip over JTAG.
- **A page reload** keeps the panel's layout and tab, your breakpoints, the last build and
  the serial monitor. The inspector reconnects without interrupting the program.

Tested on an ESP32-S3-DevKitC-1 with Chrome on macOS, with Arduino sketches and ESP-IDF
programs. On Windows the JTAG interface needs the WinUSB driver.

## CH32V003

Pick **CH32 (ch32fun)** in the mode menu, or open one of its examples
(search "CH32V003"). Programs are plain C with `main()`, using
[ch32fun](https://github.com/cnlohr/ch32fun) (MIT): `ch32fun.h` for the chip's
registers and helpers (`funPinMode`, `funDigitalWrite`, `Delay_Ms`, …), and an
optional `funconfig.h` for its settings.

**CH32X035:** pick it in the chip menu next to the project type (both types
build for it). It's QingKe V4C (`rv32imac`, 62 KB flash, 20 KB RAM): ch32fun's
`examples_x035` and the Arduino core's USBPD_SINK library are there for it. The
CH32X035F8U6 (20 pins) uses the core's CH32X035G8U variant (28 pins, same die);
the pins its package lacks can't be used. **Flash** programs it through the
funprog programmer below (SWIO, on the X035's DIO/DCK pins); each build also offers
`ch32x035.bin`/`.hex`. **Inspect** supports stepping, breakpoints, registers,
variables, stack and memory over the same SWIO connection. Pins shows GPIO modes
and levels for the Arduino G8U variant; smaller packages expose a subset.
Alternate-function routing and peripheral-register decoding are not mapped for
the X035 yet. The UART bootloader route is for the CH32V003.

Or pick **CH32 (Arduino)** for sketches (`setup()`/`loop()`) with
[WCH's Arduino core](https://github.com/openwch/arduino_core_ch32) (mostly LGPL-2.1, like Arduino's cores; WCH's HAL files BSD),
for the CH32V003F4 at 48 MHz (its board defaults): `pinMode`, `digitalWrite`,
`analogRead`, `Serial`, `millis`, and its Wire, SPI and EEPROM libraries. Flashing and the
rest work as for ch32fun programs below. **`Serial`** depends on how it's flashed: over SWIO (a funprog
programmer, and always for the CH32X035) it prints through the debug connection into the Output
panel, with no adapter or extra wires (the baud rate is ignored and nothing can be read from
it); over the USB-serial bootloader it's USART1 (TX PD5, RX PD6). `Serial1` is always the
chip's UART (USART1: PB10/PB11 on the CH32X035).

- **Precompiled:** the core, WCH's HAL, the CH32V003F4 variant and the three
  libraries are compiled once by `toolchain/scripts/collect_ch32_arduino.py`
  (native esp-clang, same flags) into `/sysroot/arduino/lib/`; the browser
  compiles only the sketch. The C library and runtime come from WCH's own GCC
  15.2 (the toolchain WCH's Arduino board index lists; downloaded and
  checksum-checked by `build-ch32v003.sh`), from its plain `rv32ec/ilp32e`
  multilib: newlib-nano, libm, libnosys, WCH's libprintf, libstdc++/libsupc++,
  libgcc. A blink with Serial is about 8 KB.
- **Clang differences:** `interrupt("WCH-Interrupt-fast")` (WCH's GCC; the
  hardware saves the registers) becomes `interrupt("machine")`, in the core and
  in sketches, because clang would ignore it and return from the handler with
  `ret` instead of `mret` (`-Werror=ignored-attributes` catches any other);
  `-fgnuc-version=6.3.0` passes the core's GCC version check; `-march=rv32ec`
  instead of `rv32ecxw` (clang doesn't have WCH's xw instructions; a little more
  code). One source fix, in `toolchain/patches/arduino_core_ch32.patch`: Wire's
  `twi.c` calls `GetTick()` without including `clock.h`.

- **Build:** the same `llvm.wasm`, built with the RISC-V target: clang for
  `rv32ec`/`ilp32e`, `ld.lld` with ch32fun's linker script, and ch32fun's
  `libgcc.a` for multiply/divide (the core has no M extension). The result is a
  flat image from flash address 0.
- **Flash:** over the board's USB-serial chip (e.g. a CH340 on PD5/PD6), with
  Web Serial. The chip has no factory UART bootloader, so WCH's USART IAP
  bootloader ([EVT/EXAM/USART_IAP](https://github.com/openwch/ch32v003/tree/main/EVT/EXAM/USART_IAP))
  has to be installed once with a WCH-LinkE. **Flash** builds, waits up to 20 s
  for the bootloader (reset the board into it: right after power-up, or with PC0
  high in its PC0 mode), erases, writes and verifies at 460800 baud, starts the
  program and opens the serial monitor (115200, ch32fun's UART printf). Both
  protocol versions in use are supported (`src/flasher/ch32-iap.ts`). Each build
  also offers `ch32v003.bin`/`.hex` for minichlink or WCH-LinkUtility. Debugging
  from the browser isn't built in.
- **ESP32-S3 as programmer:** the ESP32-S3 example **funprog › CH32V003_Programmer**
  (`toolchain/examples/funprog/`) runs ch32fun's funprog programmer core, so an
  ESP32-S3 flashes and debugs a CH32V003 over its single-wire SWIO pin (GPIO 4 →
  PD1) with minichlink (`minichlink -w ch32v003.bin flash -b`, `minichlink -T`),
  without a WCH-LinkE or a bootloader. It's a USB HID device on the S3's native
  USB port, with the IDs of cnlohr's ESP32-S2 programmer, so minichlink finds it
  on its own. It needs `CONFIG_TINYUSB_HID_BUFSIZE=264` in the USB sysroot
  (`sysroot-project/sdkconfig.usb`) for funprog's large feature reports.
- **Flash and debug from the browser:** with **via funprog programmer (SWIO)**
  next to Flash, the app flashes through such a programmer with WebHID
  (`src/flasher/funprog-hid.ts`) and then connects the hardware inspector to it.
  The program's `printf` (ch32fun's default debug printf over SWIO) shows in the
  output, and **Inspect** opens the same inspector as the ESP32-S3's (below its
  section, "Inspect"), with the CH32V003 behind it: pause, next line, step into,
  single instructions, auto-step, breakpoints in the gutter, Live values, values
  next to the code and the running line in the editor, the recording to look back
  through, and the tabs: Variables (with sparklines), Call stack, Pins (each pin's
  mode, pull resistor, the peripheral driving it for the current remapping, its
  level and history), Program (RISC-V RV32EC disassembly, explained, with the
  addresses loads and stores touch), Registers, Memory (the SVD's peripheral
  registers, decoded) and History. Reset restarts the program while connected.
  The chip side is `src/debug/ch32-target.ts` (a `DebugTarget`, like the
  ESP32-S3's `xtensa-ocd.ts`) and `src/debug/jtag/chip-ch32v003.ts` (pins,
  register names, memory map; `soc-ch32v003.ts`, with `soc/ch32v003.json`
  generated from ch32fun's `CH32V003xx.svd` by `toolchain/scripts/gen-soc-ch32v003.py`).
  The CH32V003 and CH32X035 have no hardware breakpoints, so breakpoints are `c.ebreak`
  written into flash (as minichlink's GDB server does), from the image last
  flashed from the page: on connecting, the flash is compared with it, and
  breakpoints are only used when they match. Breakpoint changes rewrite whole
  erase sectors (64 bytes on V003, 256 bytes on X035), preserving adjacent data.
  They stay in flash while the
  program is paused (Live values pause it often) and reads of the flash show the
  original code; continuing from a breakpoint runs its instruction from the
  debug module's program buffer, so stepping and continuing rewrite no flash
  (only a jump or branch under a breakpoint takes it out for one step).
  Disconnecting, flashing again or closing the page takes them out; ones left by
  a session that ended abruptly are found and removed on the next connect.
  A jump, branch or call under a breakpoint isn't run at all: its effect is
  computed from the registers. Breakpoints in code that runs from RAM (ch32fun's
  "function in RAM" example) are written straight into RAM, and put back after a
  Restart once `main()` starts. A breakpoint on ch32fun's `DefaultIRQHandler` is
  always in: a crash (a bad pointer, an unhandled interrupt) stops there, and the
  inspector says why (from `mcause`), shows the line that failed (`mepc`) and the
  call stack from there. Halting sets DCSR's `stoptime` in the same USB report,
  so SysTick stands still while the program is paused (a reset clears it; a
  program that schedules its next SysTick interrupt 1 ms ahead would otherwise
  miss it for good). The watchdogs and TIM1/TIM2 keep running while paused (the
  CPU can't reach DBG_CR, which would freeze them). In standby the chip's debug
  link is off: the inspector waits for it, and Flash keeps trying for 30 s; a
  program that sleeps again right after waking needs the CH32V003 powered off and
  on while Flash is trying.
- **Not built in clang:** `self_modify_code` (its inline asm defines a label,
  which clang emits twice).
- **Sysroot:** `toolchain/build-ch32v003.sh` (4 MB, downloaded the first time
  you build for the CH32V003). ch32fun is pinned to a commit and patched for
  clang in `toolchain/patches/ch32fun.patch`: GCC accepts C statements in
  `naked` functions, clang only asm.

## Embedding projects in other pages

Tutorials and documentation can put editable, uploadable projects straight into a page. Load
`embed.js` once, then write each project as markup:

```html
<script src="https://lemio.github.io/esp-wasm/embed.js" defer></script>

<Project>
  <p>You can read sensors, switches and other parts. The easiest way is <code>digitalRead</code>.</p>
  <Arduino board="esp32-s3">
int pin = 1;
void setup() {
  pinMode(pin, INPUT_PULLUP);
}
void loop() {
}
  </Arduino>
  <Diagram>…</Diagram>
</Project>
```

- **Each `<Arduino>`** becomes an editor with an **Upload** button (compile, flash over Web
  Serial, then show what the sketch prints): an iframe of `embed.html`, created when it scrolls
  into view. `<Project>` and `<Diagram>` are left to the page to lay out.
- **More buttons** only where the tag asks: `buttons="upload check download"`. *Check* (or
  *build*) compiles without a board; *Download* saves the whole firmware as one `sketch.bin`
  to flash at 0x0.
- **Line highlighting** is on: Upload makes a Trace build, so the running line glows in the
  editor with a fading trail (`trace="off"` turns it off; in a Trace build `Serial.read()`
  receives nothing, so sketches that read serial input want it off).
- **After an upload** a reset icon restarts the sketch from `setup()` (leave it out with
  `reset="off"`, or with a `buttons` list that doesn't name `reset`), and a disconnect icon
  frees the USB port. The output shows only what the
  sketch prints (the chip's boot messages and ESP-IDF's own log lines are left out); the build and upload log is behind
  *Details*, which appears when something fails.
- **Attributes:** `board` (`esp32-s3`, or `schematik`, where `LED_BUILTIN` is its blue LED on
  GPIO40), `id` (edits are kept per id, with a *Reset code* link back to the original), `theme`
  (`light` or `dark`; default follows the system).
- **One board, many projects:** every embed on a page (and in other tabs) shares the board. Upload
  asks whichever embed has the port open to let go first, and reuses the port this page was
  already given, so the port picker only appears once.
- **Code with `<` in it** (`#include <Wire.h>`, `a<b`): the HTML parser changes it. On pages served
  over http(s) the loader reads the page's own source instead; from `file://` it repairs the usual
  header names. Always safe: `<Arduino><script type="text/arduino">…</script></Arduino>`.
- **Extra files** the sketch uses but the reader needn't see (a small library, a config header):
  `<script type="text/arduino" data-file="BleKeyboard.h">…</script>` next to the sketch. They're
  built like an installed library (`#include <BleKeyboard.h>`; `.cpp` files are compiled and cached)
  and stay out of the editor.
- **Driving it from the page:** `window.EspWasm.check(el)`, `.upload(el)`, `.setCode(el, code)`,
  `.send(el, text)` (to the running sketch's `Serial`; use `trace="off"`, as the trace runtime reads
  serial input for its own commands) and `.connect(el)` (listen to a board that already runs the
  sketch, without uploading). `serial="off"` hides the output pane when the page shows it itself.
  The `<Arduino>` element fires `esp-wasm:status` (`{ state, text }`: building, built, failed,
  uploading, running, error) and `esp-wasm:serial` (`{ text }`).
- **Boards** are defined in [src/embed/boards.ts](src/embed/boards.ts): a header included right
  after `Arduino.h` (`BuildOptions.boardHeader`), so line numbers in errors stay the sketch's own.

## Develop

```sh
npm install
npm run dev        # http://localhost:5173
npm run build      # typecheck + static site in dist/
```

The app loads its toolchain from `public/toolchain/`, which is gitignored (~80 MB):
clang (`llvm.wasm`), GNU ld (`ld.wasm`), the precompiled ESP-IDF + Arduino
(`sysroot.tar.gz`), the bootloader and partition table, and the examples.
[toolchain/README.md](toolchain/README.md) describes how they're made:

```sh
toolchain/setup-idf.sh && toolchain/build-all.sh   # ~1 h, writes public/toolchain/
```

Add `?tools` to the URL for single steps (Build, Connect, Boot mode, Monitor, Flash .bin…).

## Deploy (GitHub Pages)

`.github/workflows/pages.yml` builds and publishes the site on every push to `main`. The
toolchain isn't built in CI (it takes over an hour); it's a GitHub Release that the
workflow downloads, named in `toolchain/RELEASE`.

1. **Once:** in the repository settings, set **Pages → Source** to **GitHub Actions**.
2. **For each new toolchain:** run `toolchain/publish-release.sh` (needs `gh`:
   `brew install gh && gh auth login`), then commit and push `toolchain/RELEASE`.

The site works from a subfolder (`<user>.github.io/esp-wasm/`) and needs no special
headers.
