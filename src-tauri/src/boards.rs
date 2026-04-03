use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct BoardInfo {
    pub id: String,
    pub name: String,
    pub mcu: String,
    pub voltage: String,
    pub digital_pins: u8,
    pub analog_pins: u8,
    pub flash_tool: String,
    pub pins_left: Vec<PinDef>,
    pub pins_right: Vec<PinDef>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub board_type: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fpga_family: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fpga_device: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fpga_package: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lut_count: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub block_ram_kb: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub io_pins: Option<u16>,
}

impl Default for BoardInfo {
    fn default() -> Self {
        Self {
            id: String::new(), name: String::new(), mcu: String::new(),
            voltage: String::new(), digital_pins: 0, analog_pins: 0,
            flash_tool: String::new(),
            pins_left: Vec::new(), pins_right: Vec::new(),
            board_type: None, fpga_family: None, fpga_device: None,
            fpga_package: None, lut_count: None, block_ram_kb: None,
            io_pins: None,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct PinDef {
    pub label: String,
    pub functions: Vec<String>,
    pub pin_type: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct DetectedBoard {
    pub board: Option<BoardInfo>,
    pub port: String,
    pub vid: u16,
    pub pid: u16,
    pub manufacturer: Option<String>,
    pub product: Option<String>,
}

#[tauri::command]
pub fn detect_board() -> Vec<DetectedBoard> {
    let ports = match serialport::available_ports() {
        Ok(p) => p,
        Err(_) => return vec![],
    };
    ports
        .iter()
        .filter_map(|p| {
            if let serialport::SerialPortType::UsbPort(usb) = &p.port_type {
                let board = identify_board(usb.vid, usb.pid, usb.product.as_deref());
                Some(DetectedBoard {
                    board,
                    port: p.port_name.clone(),
                    vid: usb.vid,
                    pid: usb.pid,
                    manufacturer: usb.manufacturer.clone(),
                    product: usb.product.clone(),
                })
            } else {
                None
            }
        })
        .collect()
}

#[tauri::command]
pub fn list_all_boards() -> Vec<BoardInfo> {
    ALL_BOARD_BUILDERS.iter().map(|f| f()).collect()
}

// ── Pin helper ──

fn p(label: &str, pin_type: &str, functions: &[&str]) -> PinDef {
    PinDef {
        label: label.into(),
        pin_type: pin_type.into(),
        functions: functions.iter().map(|s| s.to_string()).collect(),
    }
}

fn fpga_board(
    id: &str, name: &str, device: &str, family: &str, package: &str,
    voltage: &str, flash_tool: &str, luts: u32, bram_kb: u32, io: u16,
    pins_left: Vec<PinDef>, pins_right: Vec<PinDef>,
) -> BoardInfo {
    BoardInfo {
        id: id.into(), name: name.into(), mcu: device.into(), voltage: voltage.into(),
        digital_pins: 0, analog_pins: 0, flash_tool: flash_tool.into(),
        pins_left, pins_right,
        board_type: Some("fpga".into()),
        fpga_family: Some(family.into()),
        fpga_device: Some(device.into()),
        fpga_package: Some(package.into()),
        lut_count: Some(luts),
        block_ram_kb: Some(bram_kb),
        io_pins: Some(io),
    }
}

// ── Board identification ──

fn identify_board(vid: u16, pid: u16, product: Option<&str>) -> Option<BoardInfo> {
    // Try exact VID/PID match first
    let board = match (vid, pid) {
        // ── Arduino Official (VID 0x2341 / 0x2A03) ──
        (0x2341, 0x0043) | (0x2341, 0x0001) | (0x2A03, 0x0043) => Some(arduino_uno()),
        (0x2341, 0x0243) => Some(arduino_uno()),
        (0x2341, 0x0042) | (0x2341, 0x0010) | (0x2A03, 0x0042) => Some(arduino_mega()),
        (0x2341, 0x0058) | (0x2341, 0x0068) => Some(arduino_nano_every()),
        (0x2341, 0x8057) => Some(arduino_nano_33_iot()),
        (0x2341, 0x805A) | (0x2341, 0x005A) => Some(arduino_nano_33_ble()),
        (0x2341, 0x0070) => Some(arduino_nano_esp32()),
        (0x2341, 0x005E) => Some(arduino_nano_rp2040()),
        (0x2341, 0x8036) | (0x2341, 0x0036) => Some(arduino_leonardo()),
        (0x2341, 0x8037) | (0x2341, 0x0037) => Some(arduino_micro()),
        (0x2341, 0x003D) | (0x2341, 0x003E) => Some(arduino_due()),
        (0x2341, 0x8054) => Some(arduino_mkr_wifi_1010()),
        (0x2341, 0x804F) => Some(arduino_mkr_zero()),
        (0x2341, 0x0069) => Some(arduino_uno_r4_minima()),
        (0x2341, 0x1002) => Some(arduino_uno_r4_wifi()),
        (0x2341, 0x8061) => Some(arduino_uno_wifi_rev2()),
        (0x2341, 0x0044) => Some(arduino_mega_adk()),
        (0x2341, 0x8053) => Some(arduino_mkr1000()),

        // ── Seeed Studio (VID 0x2886) ──
        (0x2886, 0x0045) => Some(xiao_esp32c3()),
        (0x2886, 0x0056) => Some(xiao_esp32s3()),
        (0x2886, 0x0057) => Some(xiao_esp32s3_sense()),
        (0x2886, 0x0046) => Some(xiao_esp32c6()),
        (0x2886, 0x8042) => Some(xiao_samd21()),
        (0x2886, 0x0044) => Some(xiao_rp2040()),
        (0x2886, 0x8061) => Some(xiao_nrf52840()),

        // ── Espressif native USB (VID 0x303A) ──
        // XIAO ESP32S3 often shows as 303A:1001 with generic product string
        (0x303A, 0x8100) => Some(xiao_esp32s3()), // XIAO-specific PID
        // Check product string to disambiguate shared PIDs
        (0x303A, 0x1001) | (0x303A, 0x0002) => Some(identify_espressif_s3(product)),
        (0x303A, 0x1002) => Some(identify_espressif_s2(product)),
        (0x303A, 0x8000) => Some(identify_espressif_c3(product)),
        (0x303A, 0x4001) => Some(identify_espressif_c6(product)),

        // ── CP2102 / CH340 — common USB-UART (need product string to disambiguate) ──
        (0x10C4, 0xEA60) => Some(identify_by_product_or_default(product, esp32_devkit_v1())),
        (0x1A86, 0x7523) => Some(identify_by_product_or_default(product, esp32_devkit_v1())),
        (0x1A86, 0x55D4) => Some(esp32_c3_devkit()), // CH9102

        // ── FTDI ──
        (0x0403, 0x6001) => Some(identify_by_product_or_default(product, arduino_nano())),
        (0x0403, 0x6015) => Some(arduino_nano()),

        // ── STMicroelectronics (VID 0x0483) ──
        (0x0483, 0x5740) => Some(stm32_bluepill()),
        (0x0483, 0x374B) => Some(stm32_nucleo_f401()),
        (0x0483, 0x374E) => Some(stm32_nucleo_f411()),
        (0x0483, 0x3748) => Some(stm32_discovery_f407()),

        // ── Raspberry Pi (VID 0x2E8A) ──
        (0x2E8A, 0x0005) | (0x2E8A, 0x000A) => Some(rpi_pico()),
        (0x2E8A, 0x000B) | (0x2E8A, 0x000F) => Some(rpi_pico_w()),
        (0x2E8A, 0x0003) => Some(rpi_pico2()),

        // ── Teensy / PJRC (VID 0x16C0) ──
        (0x16C0, 0x0483) => Some(identify_teensy_by_product(product)),

        // ── Adafruit (VID 0x239A) ──
        (0x239A, 0x800B) => Some(adafruit_feather_m0()),
        (0x239A, 0x80CB) => Some(adafruit_feather_rp2040()),
        (0x239A, 0x8130) => Some(adafruit_feather_esp32s3()),
        (0x239A, 0x80C8) => Some(adafruit_qtpy_rp2040()),
        (0x239A, 0x8122) => Some(adafruit_qtpy_esp32s3()),

        // ── SparkFun ──
        (0x1B4F, 0x0026) => Some(sparkfun_pro_micro()),

        // ── STM32 DFU mode (Black Pill F401/F411) ──
        (0x0483, 0xDF11) => Some(identify_blackpill_by_product(product)),

        // ── STM32 Nucleo-L476RG ──
        (0x0483, 0x374C) => Some(stm32_nucleo_l476()),

        // ── BBC micro:bit V2 (DAPLink) ──
        (0x0D28, 0x0204) => Some(bbc_microbit_v2()),

        // ── More Adafruit ──
        (0x239A, 0x801E) => Some(adafruit_trinket_m0()),
        (0x239A, 0x8038) => Some(adafruit_itsybitsy_m4()),
        (0x239A, 0x8020) => Some(adafruit_metro_m4()),
        (0x239A, 0x00C9) | (0x239A, 0x80C9) => Some(adafruit_itsybitsy_rp2040()),

        // ── Waveshare RP2040-Zero (same PID as Pico2, disambiguate by product) ──
        // Already handled by 0x2E8A:0x0003 above

        // ── Particle (VID 0x2B04) ──
        (0x2B04, 0xC00D) | (0x2B04, 0xD00D) => Some(particle_photon2()),

        // ── ESP-WROVER-KIT (FTDI FT2232HL) ──
        (0x0403, 0x6010) => Some(esp_wrover_kit()),

        // ── NodeMCU / generic ESP8266 ──
        // CH340 or CP2102 are handled above; fallback

        // ── FPGA boards ──
        (0x1D50, 0x6130) => Some(tinyfpga_bx()),

        _ => None,
    };
    board
}

fn identify_by_product_or_default(product: Option<&str>, default: BoardInfo) -> BoardInfo {
    let p = product.unwrap_or("").to_lowercase();
    if p.contains("nodemcu") || p.contains("esp8266") {
        return nodemcu_esp8266();
    }
    if p.contains("d1 mini") || p.contains("wemos") || p.contains("lolin") {
        return wemos_d1_mini();
    }
    if p.contains("esp32-s3") || p.contains("esp32s3") {
        return esp32_s3_devkit();
    }
    if p.contains("esp32-s2") || p.contains("esp32s2") {
        return esp32_s2_devkit();
    }
    if p.contains("esp32-c3") || p.contains("esp32c3") {
        return esp32_c3_devkit();
    }
    if p.contains("mega") {
        return arduino_mega();
    }
    if p.contains("uno") {
        return arduino_uno();
    }
    if p.contains("nano") {
        return arduino_nano();
    }
    if p.contains("bluepill") || p.contains("stm32") {
        return stm32_bluepill();
    }
    if p.contains("icebreaker") {
        return icebreaker();
    }
    if p.contains("ulx3s") {
        return ulx3s_25f();
    }
    default
}

fn identify_espressif_s3(product: Option<&str>) -> BoardInfo {
    let p = product.unwrap_or("").to_lowercase();
    if p.contains("xiao") || p.contains("seeed") {
        return xiao_esp32s3();
    }
    if p.contains("adafruit") && p.contains("feather") {
        return adafruit_feather_esp32s3();
    }
    if p.contains("adafruit") && (p.contains("qt") || p.contains("qtpy")) {
        return adafruit_qtpy_esp32s3();
    }
    if p.contains("nano") && p.contains("esp32") {
        return arduino_nano_esp32();
    }
    esp32_s3_devkit()
}

fn identify_espressif_s2(product: Option<&str>) -> BoardInfo {
    // Currently only generic S2 devkit, but open for future boards
    let _ = product;
    esp32_s2_devkit()
}

fn identify_espressif_c3(product: Option<&str>) -> BoardInfo {
    let p = product.unwrap_or("").to_lowercase();
    if p.contains("xiao") || p.contains("seeed") {
        return xiao_esp32c3();
    }
    esp32_c3_devkit()
}

fn identify_espressif_c6(product: Option<&str>) -> BoardInfo {
    let p = product.unwrap_or("").to_lowercase();
    if p.contains("xiao") || p.contains("seeed") {
        return xiao_esp32c6();
    }
    esp32_c6_devkit()
}

fn identify_teensy_by_product(product: Option<&str>) -> BoardInfo {
    let p = product.unwrap_or("").to_lowercase();
    if p.contains("4.1") {
        teensy_41()
    } else if p.contains("4.0") || p.contains("teensy 4") {
        teensy_40()
    } else if p.contains("3.2") || p.contains("3.1") {
        teensy_32()
    } else {
        teensy_40()
    }
}

// ══════════════════════════════════════════════════════════════════
//  ARDUINO BOARDS
// ══════════════════════════════════════════════════════════════════

fn arduino_uno() -> BoardInfo {
    BoardInfo {
        id: "arduino-uno".into(), name: "Arduino Uno".into(),
        mcu: "ATmega328P".into(), voltage: "5V".into(),
        digital_pins: 14, analog_pins: 6, flash_tool: "avrdude".into(),
        pins_left: vec![
            p("IOREF", "power", &["I/O reference"]),
            p("RST", "digital", &["Reset"]),
            p("3V3", "power", &["3.3V out"]),
            p("5V", "power", &["5V out"]),
            p("GND", "gnd", &["Ground"]),
            p("GND", "gnd", &["Ground"]),
            p("VIN", "power", &["7-12V input"]),
            p("A0", "analog", &["ADC0", "PC0"]),
            p("A1", "analog", &["ADC1", "PC1"]),
            p("A2", "analog", &["ADC2", "PC2"]),
            p("A3", "analog", &["ADC3", "PC3"]),
            p("A4", "i2c", &["ADC4", "SDA", "PC4"]),
            p("A5", "i2c", &["ADC5", "SCL", "PC5"]),
        ],
        pins_right: vec![
            p("D13", "spi", &["SCK", "LED_BUILTIN"]),
            p("D12", "spi", &["MISO"]),
            p("D11", "spi", &["MOSI", "PWM"]),
            p("D10", "spi", &["SS", "PWM"]),
            p("D9", "digital", &["PWM", "OC1A"]),
            p("D8", "digital", &["ICP1"]),
            p("D7", "digital", &["AIN1"]),
            p("D6", "digital", &["PWM", "AIN0"]),
            p("D5", "digital", &["PWM", "T1"]),
            p("D4", "digital", &["T0"]),
            p("D3", "digital", &["PWM", "INT1"]),
            p("D2", "digital", &["INT0"]),
            p("TX", "tx", &["D1", "UART TX"]),
            p("RX", "rx", &["D0", "UART RX"]),
        ],
        ..Default::default()
    }
}

fn arduino_uno_r4_minima() -> BoardInfo {
    BoardInfo {
        id: "arduino-uno-r4-minima".into(), name: "Arduino Uno R4 Minima".into(),
        mcu: "Renesas RA4M1".into(), voltage: "5V".into(),
        digital_pins: 14, analog_pins: 6, flash_tool: "bossac".into(),
        pins_left: vec![
            p("IOREF", "power", &["I/O ref"]),
            p("RST", "digital", &["Reset"]),
            p("3V3", "power", &["3.3V"]),
            p("5V", "power", &["5V"]),
            p("GND", "gnd", &["Ground"]),
            p("GND", "gnd", &["Ground"]),
            p("VIN", "power", &["6-24V input"]),
            p("A0", "analog", &["ADC", "DAC"]),
            p("A1", "analog", &["ADC"]),
            p("A2", "analog", &["ADC"]),
            p("A3", "analog", &["ADC"]),
            p("A4", "i2c", &["ADC", "SDA"]),
            p("A5", "i2c", &["ADC", "SCL"]),
        ],
        pins_right: vec![
            p("D13", "spi", &["SCK", "LED"]),
            p("D12", "spi", &["MISO"]),
            p("D11", "spi", &["MOSI", "PWM"]),
            p("D10", "spi", &["SS", "PWM"]),
            p("D9", "digital", &["PWM"]),
            p("D8", "digital", &[""]),
            p("D7", "digital", &[""]),
            p("D6", "digital", &["PWM"]),
            p("D5", "digital", &["PWM"]),
            p("D4", "digital", &[""]),
            p("D3", "digital", &["PWM", "INT"]),
            p("D2", "digital", &["INT"]),
            p("TX", "tx", &["D1", "Serial TX"]),
            p("RX", "rx", &["D0", "Serial RX"]),
        ],
        ..Default::default()
    }
}

fn arduino_uno_r4_wifi() -> BoardInfo {
    let mut b = arduino_uno_r4_minima();
    b.id = "arduino-uno-r4-wifi".into();
    b.name = "Arduino Uno R4 WiFi".into();
    b
}

fn arduino_mega() -> BoardInfo {
    BoardInfo {
        id: "arduino-mega".into(), name: "Arduino Mega 2560".into(),
        mcu: "ATmega2560".into(), voltage: "5V".into(),
        digital_pins: 54, analog_pins: 16, flash_tool: "avrdude".into(),
        pins_left: vec![
            p("5V", "power", &["5V out"]),
            p("GND", "gnd", &["Ground"]),
            p("A0", "analog", &["ADC0"]),
            p("A1", "analog", &["ADC1"]),
            p("A2", "analog", &["ADC2"]),
            p("A3", "analog", &["ADC3"]),
            p("A4", "analog", &["ADC4"]),
            p("A5", "analog", &["ADC5"]),
            p("A6", "analog", &["ADC6"]),
            p("A7", "analog", &["ADC7"]),
            p("A8", "analog", &["ADC8"]),
            p("A9", "analog", &["ADC9"]),
            p("A10", "analog", &["ADC10"]),
            p("A11", "analog", &["ADC11"]),
            p("A12", "analog", &["ADC12"]),
            p("A13", "analog", &["ADC13"]),
            p("A14", "i2c", &["ADC14", "SDA"]),
            p("A15", "i2c", &["ADC15", "SCL"]),
        ],
        pins_right: vec![
            p("D13", "spi", &["SCK", "LED"]),
            p("D12", "spi", &["MISO"]),
            p("D11", "spi", &["MOSI", "PWM"]),
            p("D10", "digital", &["PWM"]),
            p("D9", "digital", &["PWM"]),
            p("D8", "digital", &["PWM"]),
            p("D7", "digital", &["PWM"]),
            p("D6", "digital", &["PWM"]),
            p("D5", "digital", &["PWM"]),
            p("D4", "digital", &["PWM"]),
            p("D3", "digital", &["PWM", "INT5"]),
            p("D2", "digital", &["PWM", "INT4"]),
            p("TX0", "tx", &["Serial TX"]),
            p("RX0", "rx", &["Serial RX"]),
            p("TX1", "tx", &["Serial1 TX"]),
            p("RX1", "rx", &["Serial1 RX"]),
            p("TX2", "tx", &["Serial2 TX"]),
            p("RX2", "rx", &["Serial2 RX"]),
        ],
        ..Default::default()
    }
}

fn arduino_mega_adk() -> BoardInfo {
    let mut b = arduino_mega();
    b.id = "arduino-mega-adk".into();
    b.name = "Arduino Mega ADK".into();
    b
}

fn arduino_nano() -> BoardInfo {
    BoardInfo {
        id: "arduino-nano".into(), name: "Arduino Nano".into(),
        mcu: "ATmega328P".into(), voltage: "5V".into(),
        digital_pins: 14, analog_pins: 8, flash_tool: "avrdude".into(),
        pins_left: vec![
            p("D13", "spi", &["SCK", "LED"]),
            p("3V3", "power", &["3.3V"]),
            p("AREF", "power", &["ADC ref"]),
            p("A0", "analog", &["ADC0"]),
            p("A1", "analog", &["ADC1"]),
            p("A2", "analog", &["ADC2"]),
            p("A3", "analog", &["ADC3"]),
            p("A4", "i2c", &["ADC4", "SDA"]),
            p("A5", "i2c", &["ADC5", "SCL"]),
            p("A6", "analog", &["ADC6"]),
            p("A7", "analog", &["ADC7"]),
            p("5V", "power", &["5V out"]),
            p("RST", "digital", &["Reset"]),
            p("GND", "gnd", &["Ground"]),
            p("VIN", "power", &["7-12V input"]),
        ],
        pins_right: vec![
            p("D12", "spi", &["MISO"]),
            p("D11", "spi", &["MOSI", "PWM"]),
            p("D10", "spi", &["SS", "PWM"]),
            p("D9", "digital", &["PWM"]),
            p("D8", "digital", &[""]),
            p("D7", "digital", &[""]),
            p("D6", "digital", &["PWM"]),
            p("D5", "digital", &["PWM"]),
            p("D4", "digital", &[""]),
            p("D3", "digital", &["PWM", "INT1"]),
            p("D2", "digital", &["INT0"]),
            p("GND", "gnd", &["Ground"]),
            p("RST", "digital", &["Reset"]),
            p("RX", "rx", &["D0", "UART RX"]),
            p("TX", "tx", &["D1", "UART TX"]),
        ],
        ..Default::default()
    }
}

fn arduino_nano_every() -> BoardInfo {
    BoardInfo {
        id: "arduino-nano-every".into(), name: "Arduino Nano Every".into(),
        mcu: "ATmega4809".into(), voltage: "5V".into(),
        digital_pins: 14, analog_pins: 8, flash_tool: "avrdude".into(),
        pins_left: vec![
            p("D13", "spi", &["SCK", "LED"]),
            p("3V3", "power", &["3.3V"]),
            p("AREF", "power", &["ADC ref"]),
            p("A0", "analog", &["ADC0"]),
            p("A1", "analog", &["ADC1"]),
            p("A2", "analog", &["ADC2"]),
            p("A3", "analog", &["ADC3"]),
            p("A4", "i2c", &["ADC4", "SDA"]),
            p("A5", "i2c", &["ADC5", "SCL"]),
            p("A6", "analog", &["ADC6"]),
            p("A7", "analog", &["ADC7"]),
            p("5V", "power", &["5V"]),
            p("RST", "digital", &["Reset"]),
            p("GND", "gnd", &["Ground"]),
            p("VIN", "power", &["7-21V input"]),
        ],
        pins_right: vec![
            p("D12", "spi", &["MISO"]),
            p("D11", "spi", &["MOSI", "PWM"]),
            p("D10", "spi", &["SS", "PWM"]),
            p("D9", "digital", &["PWM"]),
            p("D8", "digital", &[""]),
            p("D7", "digital", &[""]),
            p("D6", "digital", &["PWM"]),
            p("D5", "digital", &["PWM"]),
            p("D4", "digital", &[""]),
            p("D3", "digital", &["PWM"]),
            p("D2", "digital", &[""]),
            p("GND", "gnd", &["Ground"]),
            p("RST", "digital", &["Reset"]),
            p("RX", "rx", &["D0", "UART RX"]),
            p("TX", "tx", &["D1", "UART TX"]),
        ],
        ..Default::default()
    }
}

fn arduino_nano_33_iot() -> BoardInfo {
    BoardInfo {
        id: "arduino-nano-33-iot".into(), name: "Arduino Nano 33 IoT".into(),
        mcu: "SAMD21G18A + u-blox NINA-W102".into(), voltage: "3.3V".into(),
        digital_pins: 14, analog_pins: 8, flash_tool: "bossac".into(),
        pins_left: vec![
            p("D13", "spi", &["SCK", "LED"]),
            p("3V3", "power", &["3.3V"]),
            p("AREF", "power", &["ADC ref"]),
            p("A0", "analog", &["DAC0"]),
            p("A1", "analog", &["ADC"]),
            p("A2", "analog", &["ADC"]),
            p("A3", "analog", &["ADC"]),
            p("A4", "i2c", &["ADC", "SDA"]),
            p("A5", "i2c", &["ADC", "SCL"]),
            p("A6", "analog", &["ADC"]),
            p("A7", "analog", &["ADC"]),
            p("5V", "power", &["5V (USB)"]),
            p("RST", "digital", &["Reset"]),
            p("GND", "gnd", &["Ground"]),
            p("VIN", "power", &["5-18V input"]),
        ],
        pins_right: vec![
            p("D12", "spi", &["MISO"]),
            p("D11", "spi", &["MOSI"]),
            p("D10", "spi", &["SS"]),
            p("D9", "digital", &["PWM"]),
            p("D8", "digital", &["PWM"]),
            p("D7", "digital", &["PWM"]),
            p("D6", "digital", &["PWM"]),
            p("D5", "digital", &["PWM"]),
            p("D4", "digital", &["PWM"]),
            p("D3", "digital", &["PWM"]),
            p("D2", "digital", &["PWM"]),
            p("GND", "gnd", &["Ground"]),
            p("RST", "digital", &["Reset"]),
            p("RX", "rx", &["D0", "Serial RX"]),
            p("TX", "tx", &["D1", "Serial TX"]),
        ],
        ..Default::default()
    }
}

fn arduino_nano_33_ble() -> BoardInfo {
    let mut b = arduino_nano_33_iot();
    b.id = "arduino-nano-33-ble".into();
    b.name = "Arduino Nano 33 BLE".into();
    b.mcu = "nRF52840".into();
    b.flash_tool = "bossac".into();
    b
}

fn arduino_nano_esp32() -> BoardInfo {
    BoardInfo {
        id: "arduino-nano-esp32".into(), name: "Arduino Nano ESP32".into(),
        mcu: "ESP32-S3".into(), voltage: "3.3V".into(),
        digital_pins: 14, analog_pins: 8, flash_tool: "esptool.py".into(),
        pins_left: vec![
            p("D13", "digital", &["GPIO48", "LED"]),
            p("3V3", "power", &["3.3V"]),
            p("AREF", "power", &["ADC ref"]),
            p("A0", "analog", &["GPIO1", "ADC"]),
            p("A1", "analog", &["GPIO2", "ADC"]),
            p("A2", "analog", &["GPIO3", "ADC"]),
            p("A3", "analog", &["GPIO4", "ADC"]),
            p("A4", "i2c", &["GPIO11", "SDA"]),
            p("A5", "i2c", &["GPIO12", "SCL"]),
            p("A6", "analog", &["GPIO5", "ADC"]),
            p("A7", "analog", &["GPIO6", "ADC"]),
            p("5V", "power", &["VBUS"]),
            p("RST", "digital", &["Reset"]),
            p("GND", "gnd", &["Ground"]),
            p("VIN", "power", &["5-18V"]),
        ],
        pins_right: vec![
            p("D12", "spi", &["GPIO38", "MISO"]),
            p("D11", "spi", &["GPIO47", "MOSI"]),
            p("D10", "spi", &["GPIO21", "SS"]),
            p("D9", "digital", &["GPIO17"]),
            p("D8", "digital", &["GPIO18"]),
            p("D7", "digital", &["GPIO46"]),
            p("D6", "digital", &["GPIO0"]),
            p("D5", "digital", &["GPIO45"]),
            p("D4", "digital", &["GPIO10"]),
            p("D3", "digital", &["GPIO9"]),
            p("D2", "digital", &["GPIO8"]),
            p("GND", "gnd", &["Ground"]),
            p("RST", "digital", &["Reset"]),
            p("RX", "rx", &["GPIO44", "Serial RX"]),
            p("TX", "tx", &["GPIO43", "Serial TX"]),
        ],
        ..Default::default()
    }
}

fn arduino_nano_rp2040() -> BoardInfo {
    let mut b = arduino_nano_33_iot();
    b.id = "arduino-nano-rp2040".into();
    b.name = "Arduino Nano RP2040 Connect".into();
    b.mcu = "RP2040 + u-blox NINA-W102".into();
    b.flash_tool = "picotool".into();
    b
}

fn arduino_leonardo() -> BoardInfo {
    BoardInfo {
        id: "arduino-leonardo".into(), name: "Arduino Leonardo".into(),
        mcu: "ATmega32U4".into(), voltage: "5V".into(),
        digital_pins: 20, analog_pins: 12, flash_tool: "avrdude".into(),
        pins_left: vec![
            p("IOREF", "power", &["I/O ref"]),
            p("RST", "digital", &["Reset"]),
            p("3V3", "power", &["3.3V"]),
            p("5V", "power", &["5V"]),
            p("GND", "gnd", &["Ground"]),
            p("GND", "gnd", &["Ground"]),
            p("VIN", "power", &["7-12V"]),
            p("A0", "analog", &["ADC7"]),
            p("A1", "analog", &["ADC6"]),
            p("A2", "analog", &["ADC5"]),
            p("A3", "analog", &["ADC4"]),
            p("A4", "i2c", &["ADC1", "SDA"]),
            p("A5", "i2c", &["ADC0", "SCL"]),
        ],
        pins_right: vec![
            p("D13", "digital", &["PWM", "LED"]),
            p("D12", "digital", &["ADC11"]),
            p("D11", "digital", &["PWM", "ADC10"]),
            p("D10", "digital", &["PWM", "ADC9"]),
            p("D9", "digital", &["PWM", "ADC8"]),
            p("D8", "digital", &["ADC12"]),
            p("D7", "digital", &[""]),
            p("D6", "digital", &["PWM", "ADC7"]),
            p("D5", "digital", &["PWM"]),
            p("D4", "digital", &["ADC6"]),
            p("D3", "digital", &["PWM", "INT0"]),
            p("D2", "digital", &["INT1"]),
            p("TX", "tx", &["D1", "Serial1 TX"]),
            p("RX", "rx", &["D0", "Serial1 RX"]),
        ],
        ..Default::default()
    }
}

fn arduino_micro() -> BoardInfo {
    let mut b = arduino_leonardo();
    b.id = "arduino-micro".into();
    b.name = "Arduino Micro".into();
    b
}

fn arduino_due() -> BoardInfo {
    BoardInfo {
        id: "arduino-due".into(), name: "Arduino Due".into(),
        mcu: "SAM3X8E (ARM Cortex-M3)".into(), voltage: "3.3V".into(),
        digital_pins: 54, analog_pins: 12, flash_tool: "bossac".into(),
        pins_left: vec![
            p("IOREF", "power", &["3.3V ref"]),
            p("RST", "digital", &["Reset"]),
            p("3V3", "power", &["3.3V"]),
            p("5V", "power", &["5V"]),
            p("GND", "gnd", &["Ground"]),
            p("GND", "gnd", &["Ground"]),
            p("VIN", "power", &["7-12V"]),
            p("A0", "analog", &["ADC0", "DAC0"]),
            p("A1", "analog", &["ADC1", "DAC1"]),
            p("A2", "analog", &["ADC2"]),
            p("A3", "analog", &["ADC3"]),
            p("A4", "analog", &["ADC4"]),
            p("A5", "analog", &["ADC5"]),
            p("A6", "analog", &["ADC6"]),
            p("A7", "analog", &["ADC7"]),
            p("A8", "analog", &["ADC8"]),
            p("A9", "analog", &["ADC9"]),
            p("A10", "analog", &["ADC10"]),
            p("A11", "analog", &["ADC11"]),
            p("SDA1", "i2c", &["I2C1 SDA"]),
            p("SCL1", "i2c", &["I2C1 SCL"]),
        ],
        pins_right: vec![
            p("D13", "digital", &["LED", "PWM"]),
            p("D12", "digital", &["PWM"]),
            p("D11", "digital", &["PWM"]),
            p("D10", "digital", &["PWM"]),
            p("D9", "digital", &["PWM"]),
            p("D8", "digital", &["PWM"]),
            p("D7", "digital", &["PWM"]),
            p("D6", "digital", &["PWM"]),
            p("D5", "digital", &["PWM"]),
            p("D4", "digital", &["PWM"]),
            p("D3", "digital", &["PWM"]),
            p("D2", "digital", &["PWM"]),
            p("TX0", "tx", &["Serial TX"]),
            p("RX0", "rx", &["Serial RX"]),
            p("TX1", "tx", &["Serial1 TX"]),
            p("RX1", "rx", &["Serial1 RX"]),
            p("TX2", "tx", &["Serial2 TX"]),
            p("RX2", "rx", &["Serial2 RX"]),
            p("TX3", "tx", &["Serial3 TX"]),
            p("RX3", "rx", &["Serial3 RX"]),
            p("SDA", "i2c", &["I2C SDA"]),
        ],
        ..Default::default()
    }
}

fn arduino_mkr_wifi_1010() -> BoardInfo {
    BoardInfo {
        id: "arduino-mkr-wifi-1010".into(), name: "Arduino MKR WiFi 1010".into(),
        mcu: "SAMD21 + u-blox NINA-W102".into(), voltage: "3.3V".into(),
        digital_pins: 8, analog_pins: 7, flash_tool: "bossac".into(),
        pins_left: vec![
            p("AREF", "power", &["ADC ref"]),
            p("A0", "analog", &["DAC0"]),
            p("A1", "analog", &["ADC"]),
            p("A2", "analog", &["ADC"]),
            p("A3", "analog", &["ADC"]),
            p("A4", "analog", &["ADC"]),
            p("A5", "analog", &["ADC"]),
            p("A6", "analog", &["ADC"]),
            p("D0", "digital", &["PWM"]),
            p("D1", "digital", &["PWM"]),
            p("D2", "digital", &["PWM"]),
            p("D3", "digital", &["PWM"]),
            p("D4", "digital", &["PWM"]),
            p("D5", "digital", &["PWM"]),
        ],
        pins_right: vec![
            p("5V", "power", &["5V"]),
            p("VIN", "power", &["5V input"]),
            p("3V3", "power", &["3.3V"]),
            p("GND", "gnd", &["Ground"]),
            p("RST", "digital", &["Reset"]),
            p("TX", "tx", &["D14", "Serial1 TX"]),
            p("RX", "rx", &["D13", "Serial1 RX"]),
            p("SCL", "i2c", &["D12", "I2C SCL"]),
            p("SDA", "i2c", &["D11", "I2C SDA"]),
            p("MISO", "spi", &["D10"]),
            p("SCK", "spi", &["D9"]),
            p("MOSI", "spi", &["D8"]),
            p("D7", "digital", &[""]),
            p("D6", "digital", &[""]),
        ],
        ..Default::default()
    }
}

fn arduino_mkr_zero() -> BoardInfo {
    let mut b = arduino_mkr_wifi_1010();
    b.id = "arduino-mkr-zero".into();
    b.name = "Arduino MKR Zero".into();
    b.mcu = "SAMD21G18A".into();
    b
}

fn arduino_mkr1000() -> BoardInfo {
    let mut b = arduino_mkr_wifi_1010();
    b.id = "arduino-mkr1000".into();
    b.name = "Arduino MKR1000".into();
    b.mcu = "SAMD21 + WINC1500".into();
    b
}

fn arduino_uno_wifi_rev2() -> BoardInfo {
    let mut b = arduino_uno();
    b.id = "arduino-uno-wifi-rev2".into();
    b.name = "Arduino Uno WiFi Rev2".into();
    b.mcu = "ATmega4809 + u-blox NINA-W102".into();
    b
}

// ══════════════════════════════════════════════════════════════════
//  SEEED STUDIO BOARDS
// ══════════════════════════════════════════════════════════════════

fn xiao_esp32c3() -> BoardInfo {
    BoardInfo {
        id: "xiao-esp32c3".into(), name: "Seeed XIAO ESP32C3".into(),
        mcu: "ESP32-C3".into(), voltage: "3.3V".into(),
        digital_pins: 11, analog_pins: 4, flash_tool: "esptool.py".into(),
        pins_left: vec![
            p("D0", "analog", &["GPIO2", "ADC1_CH2"]),
            p("D1", "analog", &["GPIO3", "ADC1_CH3"]),
            p("D2", "analog", &["GPIO4", "ADC1_CH4"]),
            p("D3", "analog", &["GPIO5", "ADC2_CH0"]),
            p("D4", "i2c", &["GPIO6", "SDA"]),
            p("D5", "i2c", &["GPIO7", "SCL"]),
            p("5V", "power", &["5V"]),
        ],
        pins_right: vec![
            p("D10", "spi", &["GPIO10", "MOSI"]),
            p("D9", "spi", &["GPIO9", "MISO"]),
            p("D8", "spi", &["GPIO8", "SCK"]),
            p("D7", "tx", &["GPIO21", "TX"]),
            p("D6", "rx", &["GPIO20", "RX"]),
            p("3V3", "power", &["3.3V"]),
            p("GND", "gnd", &["Ground"]),
        ],
        ..Default::default()
    }
}

fn xiao_esp32s3() -> BoardInfo {
    BoardInfo {
        id: "xiao-esp32s3".into(), name: "Seeed XIAO ESP32S3".into(),
        mcu: "ESP32-S3R8".into(), voltage: "3.3V".into(),
        digital_pins: 11, analog_pins: 9, flash_tool: "esptool.py".into(),
        pins_left: vec![
            p("D0", "analog", &["GPIO1", "ADC1_CH0"]),
            p("D1", "analog", &["GPIO2", "ADC1_CH1"]),
            p("D2", "analog", &["GPIO3", "ADC1_CH2"]),
            p("D3", "analog", &["GPIO4", "ADC1_CH3"]),
            p("D4", "i2c", &["GPIO5", "SDA", "ADC1_CH4"]),
            p("D5", "i2c", &["GPIO6", "SCL", "ADC1_CH5"]),
            p("5V", "power", &["5V"]),
        ],
        pins_right: vec![
            p("D10", "spi", &["GPIO9", "MOSI"]),
            p("D9", "spi", &["GPIO8", "MISO"]),
            p("D8", "spi", &["GPIO7", "SCK", "ADC1_CH6"]),
            p("D7", "tx", &["GPIO44", "TX"]),
            p("D6", "rx", &["GPIO43", "RX"]),
            p("3V3", "power", &["3.3V"]),
            p("GND", "gnd", &["Ground"]),
        ],
        ..Default::default()
    }
}

fn xiao_esp32s3_sense() -> BoardInfo {
    let mut b = xiao_esp32s3();
    b.id = "xiao-esp32s3-sense".into();
    b.name = "Seeed XIAO ESP32S3 Sense".into();
    b.mcu = "ESP32-S3R8 + OV2640 Camera".into();
    b
}

fn xiao_esp32c6() -> BoardInfo {
    BoardInfo {
        id: "xiao-esp32c6".into(), name: "Seeed XIAO ESP32C6".into(),
        mcu: "ESP32-C6".into(), voltage: "3.3V".into(),
        digital_pins: 12, analog_pins: 7, flash_tool: "esptool.py".into(),
        pins_left: vec![
            p("D0", "analog", &["GPIO0", "ADC1_CH0"]),
            p("D1", "analog", &["GPIO1", "ADC1_CH1"]),
            p("D2", "analog", &["GPIO2", "ADC1_CH2"]),
            p("D3", "analog", &["GPIO3", "ADC1_CH3"]),
            p("D4", "i2c", &["GPIO22", "SDA"]),
            p("D5", "i2c", &["GPIO23", "SCL"]),
            p("5V", "power", &["5V"]),
        ],
        pins_right: vec![
            p("D10", "spi", &["GPIO21", "MOSI"]),
            p("D9", "spi", &["GPIO20", "MISO"]),
            p("D8", "spi", &["GPIO19", "SCK"]),
            p("D7", "tx", &["GPIO17", "TX"]),
            p("D6", "rx", &["GPIO16", "RX"]),
            p("3V3", "power", &["3.3V"]),
            p("GND", "gnd", &["Ground"]),
        ],
        ..Default::default()
    }
}

fn xiao_samd21() -> BoardInfo {
    BoardInfo {
        id: "xiao-samd21".into(), name: "Seeed XIAO SAMD21".into(),
        mcu: "SAMD21G18A".into(), voltage: "3.3V".into(),
        digital_pins: 11, analog_pins: 11, flash_tool: "bossac".into(),
        pins_left: vec![
            p("D0/A0", "analog", &["DAC"]),
            p("D1/A1", "analog", &[""]),
            p("D2/A2", "analog", &[""]),
            p("D3/A3", "analog", &[""]),
            p("D4/A4", "i2c", &["SDA", "ADC"]),
            p("D5/A5", "i2c", &["SCL", "ADC"]),
            p("5V", "power", &["5V"]),
        ],
        pins_right: vec![
            p("D10/A10", "spi", &["MOSI"]),
            p("D9/A9", "spi", &["MISO"]),
            p("D8/A8", "spi", &["SCK"]),
            p("D7/A7", "tx", &["TX"]),
            p("D6/A6", "rx", &["RX"]),
            p("3V3", "power", &["3.3V"]),
            p("GND", "gnd", &["Ground"]),
        ],
        ..Default::default()
    }
}

fn xiao_rp2040() -> BoardInfo {
    BoardInfo {
        id: "xiao-rp2040".into(), name: "Seeed XIAO RP2040".into(),
        mcu: "RP2040".into(), voltage: "3.3V".into(),
        digital_pins: 11, analog_pins: 4, flash_tool: "picotool".into(),
        pins_left: vec![
            p("D0", "digital", &["GPIO26", "ADC0"]),
            p("D1", "digital", &["GPIO27", "ADC1"]),
            p("D2", "digital", &["GPIO28", "ADC2"]),
            p("D3", "digital", &["GPIO29", "ADC3"]),
            p("D4", "i2c", &["GPIO6", "SDA"]),
            p("D5", "i2c", &["GPIO7", "SCL"]),
            p("5V", "power", &["5V"]),
        ],
        pins_right: vec![
            p("D10", "spi", &["GPIO3", "MOSI"]),
            p("D9", "spi", &["GPIO4", "MISO"]),
            p("D8", "spi", &["GPIO2", "SCK"]),
            p("D7", "tx", &["GPIO0", "TX"]),
            p("D6", "rx", &["GPIO1", "RX"]),
            p("3V3", "power", &["3.3V"]),
            p("GND", "gnd", &["Ground"]),
        ],
        ..Default::default()
    }
}

fn xiao_nrf52840() -> BoardInfo {
    BoardInfo {
        id: "xiao-nrf52840".into(), name: "Seeed XIAO nRF52840".into(),
        mcu: "nRF52840".into(), voltage: "3.3V".into(),
        digital_pins: 11, analog_pins: 6, flash_tool: "bossac".into(),
        pins_left: vec![
            p("D0", "analog", &["P0.02", "AIN0"]),
            p("D1", "analog", &["P0.03", "AIN1"]),
            p("D2", "analog", &["P0.28", "AIN4"]),
            p("D3", "analog", &["P0.29", "AIN5"]),
            p("D4", "i2c", &["P0.04", "SDA"]),
            p("D5", "i2c", &["P0.05", "SCL"]),
            p("5V", "power", &["5V"]),
        ],
        pins_right: vec![
            p("D10", "spi", &["P1.15", "MOSI"]),
            p("D9", "spi", &["P1.14", "MISO"]),
            p("D8", "spi", &["P1.13", "SCK"]),
            p("D7", "tx", &["P1.12", "TX"]),
            p("D6", "rx", &["P1.11", "RX"]),
            p("3V3", "power", &["3.3V"]),
            p("GND", "gnd", &["Ground"]),
        ],
        ..Default::default()
    }
}

// ══════════════════════════════════════════════════════════════════
//  ESP32 BOARDS
// ══════════════════════════════════════════════════════════════════

fn esp32_devkit_v1() -> BoardInfo {
    BoardInfo {
        id: "esp32-devkit-v1".into(), name: "ESP32 DevKit V1".into(),
        mcu: "ESP32-WROOM-32".into(), voltage: "3.3V".into(),
        digital_pins: 25, analog_pins: 18, flash_tool: "esptool.py".into(),
        pins_left: vec![
            p("3V3", "power", &["3.3V out"]),
            p("EN", "digital", &["Enable/Reset"]),
            p("VP/36", "analog", &["GPIO36", "ADC1_CH0", "input only"]),
            p("VN/39", "analog", &["GPIO39", "ADC1_CH3", "input only"]),
            p("34", "analog", &["GPIO34", "ADC1_CH6", "input only"]),
            p("35", "analog", &["GPIO35", "ADC1_CH7", "input only"]),
            p("32", "analog", &["GPIO32", "ADC1_CH4", "Touch9"]),
            p("33", "analog", &["GPIO33", "ADC1_CH5", "Touch8"]),
            p("25", "analog", &["GPIO25", "ADC2_CH8", "DAC1"]),
            p("26", "analog", &["GPIO26", "ADC2_CH9", "DAC2"]),
            p("27", "digital", &["GPIO27", "ADC2_CH7", "Touch7"]),
            p("14", "digital", &["GPIO14", "HSPI_CLK", "Touch6"]),
            p("12", "digital", &["GPIO12", "HSPI_MISO", "Touch5"]),
            p("GND", "gnd", &["Ground"]),
            p("13", "digital", &["GPIO13", "HSPI_MOSI", "Touch4"]),
        ],
        pins_right: vec![
            p("VIN", "power", &["5V input"]),
            p("GND", "gnd", &["Ground"]),
            p("15", "digital", &["GPIO15", "HSPI_CS0", "Touch3"]),
            p("2", "digital", &["GPIO2", "LED_BUILTIN", "Touch2"]),
            p("4", "digital", &["GPIO4", "Touch0"]),
            p("16", "tx", &["GPIO16", "UART2_RX"]),
            p("17", "rx", &["GPIO17", "UART2_TX"]),
            p("5", "spi", &["GPIO5", "VSPI_CS0"]),
            p("18", "spi", &["GPIO18", "VSPI_CLK"]),
            p("19", "spi", &["GPIO19", "VSPI_MISO"]),
            p("21", "i2c", &["GPIO21", "I2C_SDA"]),
            p("22", "i2c", &["GPIO22", "I2C_SCL"]),
            p("23", "spi", &["GPIO23", "VSPI_MOSI"]),
            p("GND", "gnd", &["Ground"]),
            p("TX0", "tx", &["GPIO1", "UART0_TX"]),
        ],
        ..Default::default()
    }
}

fn esp32_s3_devkit() -> BoardInfo {
    BoardInfo {
        id: "esp32-s3-devkit".into(), name: "ESP32-S3 DevKitC".into(),
        mcu: "ESP32-S3-WROOM-1".into(), voltage: "3.3V".into(),
        digital_pins: 36, analog_pins: 20, flash_tool: "esptool.py".into(),
        pins_left: vec![
            p("3V3", "power", &["3.3V"]),
            p("3V3", "power", &["3.3V"]),
            p("RST", "digital", &["Reset"]),
            p("4", "analog", &["GPIO4", "ADC1_CH3", "Touch4"]),
            p("5", "analog", &["GPIO5", "ADC1_CH4", "Touch5"]),
            p("6", "analog", &["GPIO6", "ADC1_CH5", "Touch6"]),
            p("7", "analog", &["GPIO7", "ADC1_CH6", "Touch7"]),
            p("15", "digital", &["GPIO15", "ADC2_CH4"]),
            p("16", "digital", &["GPIO16", "ADC2_CH5"]),
            p("17", "tx", &["GPIO17", "UART1_TX"]),
            p("18", "rx", &["GPIO18", "UART1_RX"]),
            p("8", "i2c", &["GPIO8", "SDA"]),
            p("3", "analog", &["GPIO3", "ADC1_CH2"]),
            p("46", "digital", &["GPIO46", "input only"]),
            p("9", "i2c", &["GPIO9", "SCL"]),
            p("10", "spi", &["GPIO10", "SPI3_CS"]),
            p("11", "spi", &["GPIO11", "SPI3_MOSI"]),
            p("12", "spi", &["GPIO12", "SPI3_CLK"]),
            p("13", "spi", &["GPIO13", "SPI3_MISO"]),
            p("14", "digital", &["GPIO14"]),
            p("5V", "power", &["5V"]),
            p("GND", "gnd", &["Ground"]),
        ],
        pins_right: vec![
            p("GND", "gnd", &["Ground"]),
            p("TX", "tx", &["GPIO43", "UART0_TX"]),
            p("RX", "rx", &["GPIO44", "UART0_RX"]),
            p("1", "analog", &["GPIO1", "ADC1_CH0"]),
            p("2", "analog", &["GPIO2", "ADC1_CH1"]),
            p("42", "digital", &["GPIO42"]),
            p("41", "digital", &["GPIO41"]),
            p("40", "digital", &["GPIO40"]),
            p("39", "digital", &["GPIO39"]),
            p("38", "digital", &["GPIO38", "RGB LED"]),
            p("37", "digital", &["GPIO37"]),
            p("36", "digital", &["GPIO36"]),
            p("35", "digital", &["GPIO35"]),
            p("0", "digital", &["GPIO0", "Boot"]),
            p("45", "digital", &["GPIO45"]),
            p("48", "digital", &["GPIO48", "RGB data"]),
            p("47", "digital", &["GPIO47"]),
            p("21", "digital", &["GPIO21"]),
            p("20", "digital", &["GPIO20", "USB_D+"]),
            p("19", "digital", &["GPIO19", "USB_D-"]),
            p("GND", "gnd", &["Ground"]),
            p("GND", "gnd", &["Ground"]),
        ],
        ..Default::default()
    }
}

fn esp32_s2_devkit() -> BoardInfo {
    BoardInfo {
        id: "esp32-s2-devkit".into(), name: "ESP32-S2 DevKit".into(),
        mcu: "ESP32-S2-WROVER".into(), voltage: "3.3V".into(),
        digital_pins: 36, analog_pins: 20, flash_tool: "esptool.py".into(),
        pins_left: vec![
            p("3V3", "power", &["3.3V"]),
            p("RST", "digital", &["Reset"]),
            p("4", "analog", &["GPIO4", "ADC1_CH3", "Touch4"]),
            p("5", "analog", &["GPIO5", "ADC1_CH4", "Touch5"]),
            p("6", "analog", &["GPIO6", "ADC1_CH5", "Touch6"]),
            p("7", "analog", &["GPIO7", "ADC1_CH6", "Touch7"]),
            p("8", "analog", &["GPIO8", "ADC1_CH7"]),
            p("9", "analog", &["GPIO9", "ADC1_CH8"]),
            p("10", "analog", &["GPIO10", "ADC1_CH9"]),
            p("11", "analog", &["GPIO11", "ADC2_CH0"]),
            p("12", "analog", &["GPIO12", "ADC2_CH1"]),
            p("13", "analog", &["GPIO13", "ADC2_CH2"]),
            p("14", "analog", &["GPIO14", "ADC2_CH3"]),
            p("15", "analog", &["GPIO15", "ADC2_CH4"]),
            p("16", "analog", &["GPIO16", "ADC2_CH5"]),
            p("17", "tx", &["GPIO17", "UART1_TX"]),
            p("GND", "gnd", &["Ground"]),
        ],
        pins_right: vec![
            p("5V", "power", &["5V"]),
            p("GND", "gnd", &["Ground"]),
            p("18", "rx", &["GPIO18", "UART1_RX"]),
            p("21", "digital", &["GPIO21"]),
            p("33", "digital", &["GPIO33"]),
            p("34", "digital", &["GPIO34"]),
            p("35", "spi", &["GPIO35", "SPI2_MOSI"]),
            p("36", "spi", &["GPIO36", "SPI2_CLK"]),
            p("37", "spi", &["GPIO37", "SPI2_MISO"]),
            p("38", "digital", &["GPIO38"]),
            p("39", "digital", &["GPIO39"]),
            p("40", "digital", &["GPIO40"]),
            p("41", "digital", &["GPIO41"]),
            p("42", "digital", &["GPIO42"]),
            p("45", "digital", &["GPIO45"]),
            p("46", "digital", &["GPIO46"]),
            p("0", "digital", &["GPIO0", "Boot"]),
        ],
        ..Default::default()
    }
}

fn esp32_c3_devkit() -> BoardInfo {
    BoardInfo {
        id: "esp32-c3-devkit".into(), name: "ESP32-C3 DevKit".into(),
        mcu: "ESP32-C3-MINI-1".into(), voltage: "3.3V".into(),
        digital_pins: 15, analog_pins: 6, flash_tool: "esptool.py".into(),
        pins_left: vec![
            p("3V3", "power", &["3.3V"]),
            p("RST", "digital", &["Reset"]),
            p("0", "analog", &["GPIO0", "ADC1_CH0"]),
            p("1", "analog", &["GPIO1", "ADC1_CH1"]),
            p("2", "analog", &["GPIO2", "ADC1_CH2"]),
            p("3", "analog", &["GPIO3", "ADC1_CH3"]),
            p("4", "analog", &["GPIO4", "ADC1_CH4"]),
            p("5", "analog", &["GPIO5", "ADC2_CH0"]),
            p("GND", "gnd", &["Ground"]),
        ],
        pins_right: vec![
            p("5V", "power", &["5V"]),
            p("GND", "gnd", &["Ground"]),
            p("18", "digital", &["GPIO18", "USB_D-"]),
            p("19", "digital", &["GPIO19", "USB_D+"]),
            p("8", "i2c", &["GPIO8", "SDA"]),
            p("9", "i2c", &["GPIO9", "SCL"]),
            p("10", "spi", &["GPIO10", "SPI_CS"]),
            p("21", "tx", &["GPIO21", "UART_TX"]),
            p("20", "rx", &["GPIO20", "UART_RX"]),
        ],
        ..Default::default()
    }
}

fn esp32_c6_devkit() -> BoardInfo {
    BoardInfo {
        id: "esp32-c6-devkit".into(), name: "ESP32-C6 DevKit".into(),
        mcu: "ESP32-C6-WROOM-1".into(), voltage: "3.3V".into(),
        digital_pins: 22, analog_pins: 7, flash_tool: "esptool.py".into(),
        pins_left: vec![
            p("3V3", "power", &["3.3V"]),
            p("RST", "digital", &["Reset"]),
            p("0", "analog", &["GPIO0", "ADC1_CH0"]),
            p("1", "analog", &["GPIO1", "ADC1_CH1"]),
            p("2", "analog", &["GPIO2", "ADC1_CH2"]),
            p("3", "analog", &["GPIO3", "ADC1_CH3"]),
            p("4", "analog", &["GPIO4", "ADC1_CH4"]),
            p("5", "analog", &["GPIO5", "ADC1_CH5"]),
            p("6", "analog", &["GPIO6", "ADC1_CH6"]),
            p("7", "digital", &["GPIO7"]),
            p("GND", "gnd", &["Ground"]),
        ],
        pins_right: vec![
            p("5V", "power", &["5V"]),
            p("GND", "gnd", &["Ground"]),
            p("23", "digital", &["GPIO23"]),
            p("22", "digital", &["GPIO22", "SDA"]),
            p("21", "digital", &["GPIO21", "SCL"]),
            p("20", "spi", &["GPIO20", "SPI_CS"]),
            p("19", "spi", &["GPIO19", "SPI_CLK"]),
            p("18", "spi", &["GPIO18", "SPI_MOSI"]),
            p("17", "tx", &["GPIO17", "TX"]),
            p("16", "rx", &["GPIO16", "RX"]),
            p("15", "digital", &["GPIO15"]),
        ],
        ..Default::default()
    }
}

fn nodemcu_esp8266() -> BoardInfo {
    BoardInfo {
        id: "nodemcu-esp8266".into(), name: "NodeMCU ESP8266".into(),
        mcu: "ESP8266 (ESP-12E)".into(), voltage: "3.3V".into(),
        digital_pins: 11, analog_pins: 1, flash_tool: "esptool.py".into(),
        pins_left: vec![
            p("A0", "analog", &["ADC0", "0-1V"]),
            p("RSV", "digital", &["Reserved"]),
            p("RSV", "digital", &["Reserved"]),
            p("D10", "spi", &["GPIO1", "TX"]),
            p("D9", "spi", &["GPIO3", "RX"]),
            p("D8", "digital", &["GPIO15", "HSPI_CS", "Pull-down"]),
            p("D7", "spi", &["GPIO13", "HSPI_MOSI"]),
            p("D6", "spi", &["GPIO12", "HSPI_MISO"]),
            p("D5", "spi", &["GPIO14", "HSPI_CLK"]),
            p("GND", "gnd", &["Ground"]),
            p("3V3", "power", &["3.3V"]),
        ],
        pins_right: vec![
            p("VIN", "power", &["5V input"]),
            p("GND", "gnd", &["Ground"]),
            p("RST", "digital", &["Reset"]),
            p("EN", "digital", &["Enable"]),
            p("3V3", "power", &["3.3V"]),
            p("GND", "gnd", &["Ground"]),
            p("D0", "digital", &["GPIO16", "Wake"]),
            p("D1", "i2c", &["GPIO5", "SCL"]),
            p("D2", "i2c", &["GPIO4", "SDA"]),
            p("D3", "digital", &["GPIO0", "FLASH", "Pull-up"]),
            p("D4", "digital", &["GPIO2", "LED", "Pull-up"]),
        ],
        ..Default::default()
    }
}

fn wemos_d1_mini() -> BoardInfo {
    BoardInfo {
        id: "wemos-d1-mini".into(), name: "Wemos D1 Mini".into(),
        mcu: "ESP8266 (ESP-12F)".into(), voltage: "3.3V".into(),
        digital_pins: 11, analog_pins: 1, flash_tool: "esptool.py".into(),
        pins_left: vec![
            p("RST", "digital", &["Reset"]),
            p("A0", "analog", &["ADC", "0-3.2V"]),
            p("D0", "digital", &["GPIO16", "Wake"]),
            p("D5", "spi", &["GPIO14", "SCK"]),
            p("D6", "spi", &["GPIO12", "MISO"]),
            p("D7", "spi", &["GPIO13", "MOSI"]),
            p("D8", "digital", &["GPIO15", "CS", "Pull-down"]),
            p("3V3", "power", &["3.3V"]),
        ],
        pins_right: vec![
            p("TX", "tx", &["GPIO1", "Serial TX"]),
            p("RX", "rx", &["GPIO3", "Serial RX"]),
            p("D1", "i2c", &["GPIO5", "SCL"]),
            p("D2", "i2c", &["GPIO4", "SDA"]),
            p("D3", "digital", &["GPIO0", "FLASH"]),
            p("D4", "digital", &["GPIO2", "LED"]),
            p("GND", "gnd", &["Ground"]),
            p("5V", "power", &["5V"]),
        ],
        ..Default::default()
    }
}

// ══════════════════════════════════════════════════════════════════
//  STM32 BOARDS
// ══════════════════════════════════════════════════════════════════

fn stm32_bluepill() -> BoardInfo {
    BoardInfo {
        id: "stm32-bluepill".into(), name: "STM32 Blue Pill".into(),
        mcu: "STM32F103C8T6".into(), voltage: "3.3V".into(),
        digital_pins: 33, analog_pins: 10, flash_tool: "st-flash".into(),
        pins_left: vec![
            p("VB", "power", &["VBAT"]),
            p("C13", "digital", &["PC13", "LED"]),
            p("C14", "digital", &["PC14", "OSC32"]),
            p("C15", "digital", &["PC15", "OSC32"]),
            p("A0", "analog", &["PA0", "ADC_CH0"]),
            p("A1", "analog", &["PA1", "ADC_CH1"]),
            p("A2", "analog", &["PA2", "USART2_TX"]),
            p("A3", "analog", &["PA3", "USART2_RX"]),
            p("A4", "analog", &["PA4", "SPI1_NSS"]),
            p("A5", "spi", &["PA5", "SPI1_SCK"]),
            p("A6", "spi", &["PA6", "SPI1_MISO"]),
            p("A7", "spi", &["PA7", "SPI1_MOSI"]),
            p("B0", "analog", &["PB0", "ADC_CH8"]),
            p("B1", "analog", &["PB1", "ADC_CH9"]),
            p("B10", "i2c", &["PB10", "I2C2_SCL", "USART3_TX"]),
            p("B11", "i2c", &["PB11", "I2C2_SDA", "USART3_RX"]),
            p("RST", "digital", &["Reset"]),
            p("3V3", "power", &["3.3V"]),
            p("GND", "gnd", &["Ground"]),
            p("GND", "gnd", &["Ground"]),
        ],
        pins_right: vec![
            p("3V3", "power", &["3.3V"]),
            p("GND", "gnd", &["Ground"]),
            p("5V", "power", &["5V"]),
            p("B9", "i2c", &["PB9", "I2C1_SDA", "TIM4_CH4"]),
            p("B8", "i2c", &["PB8", "I2C1_SCL", "TIM4_CH3"]),
            p("B7", "digital", &["PB7", "TIM4_CH2"]),
            p("B6", "digital", &["PB6", "TIM4_CH1"]),
            p("B5", "digital", &["PB5"]),
            p("B4", "digital", &["PB4"]),
            p("B3", "digital", &["PB3", "SPI1_SCK"]),
            p("A15", "digital", &["PA15", "SPI1_NSS"]),
            p("A12", "digital", &["PA12", "USB_DP"]),
            p("A11", "digital", &["PA11", "USB_DM"]),
            p("A10", "rx", &["PA10", "USART1_RX"]),
            p("A9", "tx", &["PA9", "USART1_TX"]),
            p("A8", "digital", &["PA8", "TIM1_CH1"]),
            p("B15", "spi", &["PB15", "SPI2_MOSI"]),
            p("B14", "spi", &["PB14", "SPI2_MISO"]),
            p("B13", "spi", &["PB13", "SPI2_SCK"]),
            p("B12", "spi", &["PB12", "SPI2_NSS"]),
        ],
        ..Default::default()
    }
}

fn stm32_nucleo_f401() -> BoardInfo {
    BoardInfo {
        id: "stm32-nucleo-f401".into(), name: "Nucleo-F401RE".into(),
        mcu: "STM32F401RET6".into(), voltage: "3.3V".into(),
        digital_pins: 50, analog_pins: 16, flash_tool: "st-flash".into(),
        pins_left: vec![
            p("A0", "analog", &["PA0"]),
            p("A1", "analog", &["PA1"]),
            p("A2", "analog", &["PA4"]),
            p("A3", "analog", &["PB0"]),
            p("A4", "i2c", &["PC1"]),
            p("A5", "i2c", &["PC0"]),
            p("D0", "rx", &["PA3", "USART2_RX"]),
            p("D1", "tx", &["PA2", "USART2_TX"]),
            p("D2", "digital", &["PA10"]),
            p("D3", "digital", &["PB3", "PWM"]),
            p("D4", "digital", &["PB5"]),
            p("D5", "digital", &["PB4", "PWM"]),
            p("D6", "digital", &["PB10", "PWM"]),
            p("D7", "digital", &["PA8"]),
        ],
        pins_right: vec![
            p("D8", "digital", &["PA9"]),
            p("D9", "digital", &["PC7", "PWM"]),
            p("D10", "spi", &["PB6", "SPI1_CS"]),
            p("D11", "spi", &["PA7", "SPI1_MOSI"]),
            p("D12", "spi", &["PA6", "SPI1_MISO"]),
            p("D13", "spi", &["PA5", "SPI1_SCK", "LED"]),
            p("GND", "gnd", &["Ground"]),
            p("5V", "power", &["5V"]),
            p("3V3", "power", &["3.3V"]),
            p("SCL", "i2c", &["PB8", "I2C1_SCL"]),
            p("SDA", "i2c", &["PB9", "I2C1_SDA"]),
            p("AVDD", "power", &["Analog VDD"]),
            p("BOOT0", "digital", &["Boot0"]),
            p("RST", "digital", &["Reset"]),
        ],
        ..Default::default()
    }
}

fn stm32_nucleo_f411() -> BoardInfo {
    let mut b = stm32_nucleo_f401();
    b.id = "stm32-nucleo-f411".into();
    b.name = "Nucleo-F411RE".into();
    b.mcu = "STM32F411RET6".into();
    b
}

fn stm32_discovery_f407() -> BoardInfo {
    BoardInfo {
        id: "stm32-discovery-f407".into(), name: "STM32F407 Discovery".into(),
        mcu: "STM32F407VGT6".into(), voltage: "3.3V".into(),
        digital_pins: 80, analog_pins: 16, flash_tool: "st-flash".into(),
        pins_left: vec![
            p("3V3", "power", &["3.3V"]),
            p("GND", "gnd", &["Ground"]),
            p("PA0", "digital", &["Button", "WKUP"]),
            p("PA1", "analog", &["ADC1"]),
            p("PA2", "tx", &["USART2_TX"]),
            p("PA3", "rx", &["USART2_RX"]),
            p("PA4", "analog", &["DAC1"]),
            p("PA5", "spi", &["SPI1_SCK", "DAC2"]),
            p("PA6", "spi", &["SPI1_MISO"]),
            p("PA7", "spi", &["SPI1_MOSI"]),
            p("PB0", "analog", &["ADC8"]),
            p("PB1", "analog", &["ADC9"]),
            p("PB6", "i2c", &["I2C1_SCL"]),
            p("PB7", "i2c", &["I2C1_SDA"]),
            p("PB8", "digital", &["TIM4_CH3"]),
            p("PB9", "digital", &["TIM4_CH4"]),
        ],
        pins_right: vec![
            p("5V", "power", &["5V"]),
            p("GND", "gnd", &["Ground"]),
            p("PD12", "digital", &["Green LED", "PWM"]),
            p("PD13", "digital", &["Orange LED", "PWM"]),
            p("PD14", "digital", &["Red LED", "PWM"]),
            p("PD15", "digital", &["Blue LED", "PWM"]),
            p("PE0", "digital", &["MEMS INT1"]),
            p("PE1", "digital", &["MEMS INT2"]),
            p("PC0", "analog", &["ADC10"]),
            p("PC1", "analog", &["ADC11"]),
            p("PC2", "analog", &["ADC12"]),
            p("PC3", "analog", &["ADC13"]),
            p("PC6", "tx", &["USART6_TX"]),
            p("PC7", "rx", &["USART6_RX"]),
            p("PA9", "tx", &["USART1_TX", "USB_VBUS"]),
            p("PA10", "rx", &["USART1_RX"]),
        ],
        ..Default::default()
    }
}

// ══════════════════════════════════════════════════════════════════
//  RASPBERRY PI PICO
// ══════════════════════════════════════════════════════════════════

fn rpi_pico() -> BoardInfo {
    BoardInfo {
        id: "rpi-pico".into(), name: "Raspberry Pi Pico".into(),
        mcu: "RP2040".into(), voltage: "3.3V".into(),
        digital_pins: 26, analog_pins: 3, flash_tool: "picotool".into(),
        pins_left: vec![
            p("GP0", "tx", &["GPIO0", "UART0_TX", "I2C0_SDA"]),
            p("GP1", "rx", &["GPIO1", "UART0_RX", "I2C0_SCL"]),
            p("GND", "gnd", &["Ground"]),
            p("GP2", "i2c", &["GPIO2", "SPI0_SCK", "I2C1_SDA"]),
            p("GP3", "i2c", &["GPIO3", "SPI0_TX", "I2C1_SCL"]),
            p("GP4", "digital", &["GPIO4", "UART1_TX"]),
            p("GP5", "digital", &["GPIO5", "UART1_RX"]),
            p("GND", "gnd", &["Ground"]),
            p("GP6", "digital", &["GPIO6", "SPI0_SCK"]),
            p("GP7", "digital", &["GPIO7", "SPI0_TX"]),
            p("GP8", "digital", &["GPIO8", "UART1_TX"]),
            p("GP9", "digital", &["GPIO9", "UART1_RX"]),
            p("GND", "gnd", &["Ground"]),
            p("GP10", "spi", &["GPIO10", "SPI1_SCK"]),
            p("GP11", "spi", &["GPIO11", "SPI1_TX"]),
            p("GP12", "spi", &["GPIO12", "SPI1_RX"]),
            p("GP13", "spi", &["GPIO13", "SPI1_CS"]),
            p("GND", "gnd", &["Ground"]),
            p("GP14", "digital", &["GPIO14"]),
            p("GP15", "digital", &["GPIO15"]),
        ],
        pins_right: vec![
            p("VBUS", "power", &["USB 5V"]),
            p("VSYS", "power", &["1.8-5.5V"]),
            p("GND", "gnd", &["Ground"]),
            p("3V3_EN", "power", &["3V3 enable"]),
            p("3V3", "power", &["3.3V out"]),
            p("ADC_REF", "power", &["ADC reference"]),
            p("GP28", "analog", &["GPIO28", "ADC2"]),
            p("GND", "gnd", &["Ground"]),
            p("GP27", "analog", &["GPIO27", "ADC1"]),
            p("GP26", "analog", &["GPIO26", "ADC0"]),
            p("RUN", "digital", &["Reset"]),
            p("GP22", "digital", &["GPIO22"]),
            p("GND", "gnd", &["Ground"]),
            p("GP21", "digital", &["GPIO21", "I2C0_SCL"]),
            p("GP20", "digital", &["GPIO20", "I2C0_SDA"]),
            p("GP19", "digital", &["GPIO19", "SPI0_TX"]),
            p("GP18", "digital", &["GPIO18", "SPI0_SCK"]),
            p("GND", "gnd", &["Ground"]),
            p("GP17", "digital", &["GPIO17"]),
            p("GP16", "digital", &["GPIO16"]),
        ],
        ..Default::default()
    }
}

fn rpi_pico_w() -> BoardInfo {
    let mut b = rpi_pico();
    b.id = "rpi-pico-w".into();
    b.name = "Raspberry Pi Pico W".into();
    b.mcu = "RP2040 + CYW43439 WiFi/BT".into();
    b
}

fn rpi_pico2() -> BoardInfo {
    let mut b = rpi_pico();
    b.id = "rpi-pico2".into();
    b.name = "Raspberry Pi Pico 2".into();
    b.mcu = "RP2350".into();
    b.analog_pins = 4;
    b
}

// ══════════════════════════════════════════════════════════════════
//  TEENSY BOARDS
// ══════════════════════════════════════════════════════════════════

fn teensy_40() -> BoardInfo {
    BoardInfo {
        id: "teensy-40".into(), name: "Teensy 4.0".into(),
        mcu: "IMXRT1062 (ARM Cortex-M7 600MHz)".into(), voltage: "3.3V".into(),
        digital_pins: 40, analog_pins: 14, flash_tool: "teensy_loader_cli".into(),
        pins_left: vec![
            p("GND", "gnd", &["Ground"]),
            p("0", "rx", &["Serial1 RX", "PWM"]),
            p("1", "tx", &["Serial1 TX", "PWM"]),
            p("2", "digital", &["PWM"]),
            p("3", "digital", &["PWM"]),
            p("4", "digital", &["PWM"]),
            p("5", "digital", &["PWM"]),
            p("6", "digital", &["PWM"]),
            p("7", "rx", &["Serial5 RX", "PWM"]),
            p("8", "tx", &["Serial5 TX", "PWM"]),
            p("9", "digital", &["PWM"]),
            p("10", "spi", &["SPI_CS", "PWM"]),
            p("11", "spi", &["SPI_MOSI"]),
            p("12", "spi", &["SPI_MISO"]),
            p("3V3", "power", &["3.3V out"]),
            p("GND", "gnd", &["Ground"]),
        ],
        pins_right: vec![
            p("VIN", "power", &["5V input"]),
            p("GND", "gnd", &["Ground"]),
            p("3V3", "power", &["3.3V"]),
            p("23", "digital", &["PWM", "A9"]),
            p("22", "digital", &["PWM", "A8"]),
            p("21", "digital", &["A7"]),
            p("20", "digital", &["A6"]),
            p("19", "i2c", &["SCL", "A5"]),
            p("18", "i2c", &["SDA", "A4"]),
            p("17", "analog", &["A3"]),
            p("16", "analog", &["A2"]),
            p("15", "analog", &["A1"]),
            p("14", "analog", &["A0"]),
            p("13", "spi", &["SPI_SCK", "LED"]),
        ],
        ..Default::default()
    }
}

fn teensy_41() -> BoardInfo {
    let mut b = teensy_40();
    b.id = "teensy-41".into();
    b.name = "Teensy 4.1".into();
    b.digital_pins = 55;
    b.analog_pins = 18;
    b.pins_left.push(p("24", "digital", &["A10", "PWM"]));
    b.pins_left.push(p("25", "digital", &["A11", "PWM"]));
    b.pins_left.push(p("26", "analog", &["A12"]));
    b.pins_left.push(p("27", "analog", &["A13"]));
    b.pins_right.push(p("41", "analog", &["A17"]));
    b.pins_right.push(p("40", "analog", &["A16"]));
    b.pins_right.push(p("39", "analog", &["A15"]));
    b.pins_right.push(p("38", "analog", &["A14"]));
    b
}

fn teensy_32() -> BoardInfo {
    BoardInfo {
        id: "teensy-32".into(), name: "Teensy 3.2".into(),
        mcu: "MK20DX256 (ARM Cortex-M4 72MHz)".into(), voltage: "3.3V".into(),
        digital_pins: 34, analog_pins: 21, flash_tool: "teensy_loader_cli".into(),
        pins_left: vec![
            p("GND", "gnd", &["Ground"]),
            p("0", "rx", &["Serial1 RX", "PWM"]),
            p("1", "tx", &["Serial1 TX", "PWM"]),
            p("2", "digital", &["PWM"]),
            p("3", "digital", &["PWM", "CAN_TX"]),
            p("4", "digital", &["PWM", "CAN_RX"]),
            p("5", "digital", &["PWM"]),
            p("6", "digital", &["PWM"]),
            p("7", "rx", &["Serial3 RX"]),
            p("8", "tx", &["Serial3 TX"]),
            p("9", "digital", &["PWM"]),
            p("10", "spi", &["SPI_CS", "PWM"]),
            p("11", "spi", &["SPI_MOSI"]),
            p("12", "spi", &["SPI_MISO"]),
            p("3V3", "power", &["3.3V"]),
        ],
        pins_right: vec![
            p("VIN", "power", &["3.6-6V"]),
            p("AGND", "gnd", &["Analog GND"]),
            p("3V3", "power", &["3.3V"]),
            p("A10/23", "analog", &["DAC"]),
            p("A9/22", "analog", &["PWM"]),
            p("A8/21", "analog", &["PWM"]),
            p("A7/20", "analog", &["PWM"]),
            p("A6/19", "i2c", &["SCL0"]),
            p("A5/18", "i2c", &["SDA0"]),
            p("A4/17", "analog", &["Touch"]),
            p("A3/16", "analog", &["Touch"]),
            p("A2/15", "analog", &["Touch"]),
            p("A1/14", "analog", &["DAC ref"]),
            p("13", "spi", &["SPI_SCK", "LED"]),
        ],
        ..Default::default()
    }
}

// ══════════════════════════════════════════════════════════════════
//  ADAFRUIT BOARDS
// ══════════════════════════════════════════════════════════════════

fn adafruit_feather_m0() -> BoardInfo {
    BoardInfo {
        id: "adafruit-feather-m0".into(), name: "Adafruit Feather M0".into(),
        mcu: "SAMD21G18A".into(), voltage: "3.3V".into(),
        digital_pins: 20, analog_pins: 12, flash_tool: "bossac".into(),
        pins_left: vec![
            p("RST", "digital", &["Reset"]),
            p("3V3", "power", &["3.3V"]),
            p("AREF", "power", &["ADC ref"]),
            p("GND", "gnd", &["Ground"]),
            p("A0", "analog", &["DAC"]),
            p("A1", "analog", &["ADC"]),
            p("A2", "analog", &["ADC"]),
            p("A3", "analog", &["ADC"]),
            p("A4", "analog", &["ADC"]),
            p("A5", "analog", &["ADC"]),
            p("SCK", "spi", &["SPI SCK"]),
            p("MOSI", "spi", &["SPI MOSI"]),
            p("MISO", "spi", &["SPI MISO"]),
        ],
        pins_right: vec![
            p("BAT", "power", &["LiPo"]),
            p("EN", "power", &["Enable"]),
            p("USB", "power", &["USB 5V"]),
            p("D13", "digital", &["LED"]),
            p("D12", "digital", &[""]),
            p("D11", "digital", &["PWM"]),
            p("D10", "digital", &["PWM"]),
            p("D9", "digital", &["PWM"]),
            p("D6", "digital", &["PWM"]),
            p("D5", "digital", &["PWM"]),
            p("SCL", "i2c", &["I2C SCL"]),
            p("SDA", "i2c", &["I2C SDA"]),
            p("TX", "tx", &["Serial TX"]),
        ],
        ..Default::default()
    }
}

fn adafruit_feather_rp2040() -> BoardInfo {
    let mut b = adafruit_feather_m0();
    b.id = "adafruit-feather-rp2040".into();
    b.name = "Adafruit Feather RP2040".into();
    b.mcu = "RP2040".into();
    b.flash_tool = "picotool".into();
    b
}

fn adafruit_feather_esp32s3() -> BoardInfo {
    let mut b = adafruit_feather_m0();
    b.id = "adafruit-feather-esp32s3".into();
    b.name = "Adafruit Feather ESP32-S3".into();
    b.mcu = "ESP32-S3".into();
    b.flash_tool = "esptool.py".into();
    b
}

fn adafruit_qtpy_rp2040() -> BoardInfo {
    BoardInfo {
        id: "adafruit-qtpy-rp2040".into(), name: "Adafruit QT Py RP2040".into(),
        mcu: "RP2040".into(), voltage: "3.3V".into(),
        digital_pins: 11, analog_pins: 4, flash_tool: "picotool".into(),
        pins_left: vec![
            p("A0", "analog", &["GPIO29", "ADC3"]),
            p("A1", "analog", &["GPIO28", "ADC2"]),
            p("A2", "analog", &["GPIO27", "ADC1"]),
            p("A3", "analog", &["GPIO26", "ADC0"]),
            p("SDA", "i2c", &["GPIO24"]),
            p("SCL", "i2c", &["GPIO25"]),
            p("5V", "power", &["5V"]),
        ],
        pins_right: vec![
            p("TX", "tx", &["GPIO20"]),
            p("RX", "rx", &["GPIO5"]),
            p("SCK", "spi", &["GPIO6"]),
            p("MISO", "spi", &["GPIO4"]),
            p("MOSI", "spi", &["GPIO3"]),
            p("3V3", "power", &["3.3V"]),
            p("GND", "gnd", &["Ground"]),
        ],
        ..Default::default()
    }
}

fn adafruit_qtpy_esp32s3() -> BoardInfo {
    let mut b = adafruit_qtpy_rp2040();
    b.id = "adafruit-qtpy-esp32s3".into();
    b.name = "Adafruit QT Py ESP32-S3".into();
    b.mcu = "ESP32-S3".into();
    b.flash_tool = "esptool.py".into();
    b
}

// ══════════════════════════════════════════════════════════════════
//  SPARKFUN
// ══════════════════════════════════════════════════════════════════

fn sparkfun_pro_micro() -> BoardInfo {
    BoardInfo {
        id: "sparkfun-pro-micro".into(), name: "SparkFun Pro Micro".into(),
        mcu: "ATmega32U4".into(), voltage: "5V".into(),
        digital_pins: 18, analog_pins: 9, flash_tool: "avrdude".into(),
        pins_left: vec![
            p("TX", "tx", &["D1", "PD3"]),
            p("RX", "rx", &["D0", "PD2"]),
            p("GND", "gnd", &["Ground"]),
            p("GND", "gnd", &["Ground"]),
            p("2", "digital", &["SDA", "INT"]),
            p("3", "digital", &["SCL", "INT", "PWM"]),
            p("4", "digital", &["A6"]),
            p("5", "digital", &["PWM"]),
            p("6", "digital", &["A7", "PWM"]),
            p("7", "digital", &[""]),
            p("8", "digital", &["A8"]),
            p("9", "digital", &["A9", "PWM"]),
        ],
        pins_right: vec![
            p("RAW", "power", &["5-12V input"]),
            p("GND", "gnd", &["Ground"]),
            p("RST", "digital", &["Reset"]),
            p("VCC", "power", &["Regulated out"]),
            p("A3", "analog", &["D21"]),
            p("A2", "analog", &["D20"]),
            p("A1", "analog", &["D19"]),
            p("A0", "analog", &["D18"]),
            p("15", "spi", &["SCK"]),
            p("14", "spi", &["MISO"]),
            p("16", "spi", &["MOSI"]),
            p("10", "digital", &["A10", "PWM"]),
        ],
        ..Default::default()
    }
}

// ══════════════════════════════════════════════════════════════════
//  STM32 BLACK PILL
// ══════════════════════════════════════════════════════════════════

fn identify_blackpill_by_product(product: Option<&str>) -> BoardInfo {
    let p = product.unwrap_or("").to_lowercase();
    if p.contains("f401") { stm32_blackpill_f401() } else { stm32_blackpill_f411() }
}

fn stm32_blackpill_f411() -> BoardInfo {
    BoardInfo {
        id: "stm32-blackpill-f411".into(), name: "Black Pill STM32F411".into(),
        mcu: "STM32F411CEU6".into(), voltage: "3.3V".into(),
        digital_pins: 36, analog_pins: 16, flash_tool: "dfu-util".into(),
        pins_left: vec![
            p("VB", "power", &["VBAT"]),
            p("C13", "digital", &["PC13", "LED"]),
            p("C14", "digital", &["PC14"]),
            p("C15", "digital", &["PC15"]),
            p("A0", "analog", &["PA0", "ADC_CH0"]),
            p("A1", "analog", &["PA1", "ADC_CH1"]),
            p("A2", "analog", &["PA2", "USART2_TX"]),
            p("A3", "analog", &["PA3", "USART2_RX"]),
            p("A4", "analog", &["PA4", "SPI1_NSS"]),
            p("A5", "spi", &["PA5", "SPI1_SCK"]),
            p("A6", "spi", &["PA6", "SPI1_MISO"]),
            p("A7", "spi", &["PA7", "SPI1_MOSI"]),
            p("B0", "analog", &["PB0", "ADC_CH8"]),
            p("B1", "analog", &["PB1", "ADC_CH9"]),
            p("B2", "digital", &["PB2", "BOOT1"]),
            p("B10", "i2c", &["PB10", "I2C2_SCL"]),
            p("3V3", "power", &["3.3V"]),
            p("GND", "gnd", &["Ground"]),
            p("5V", "power", &["5V"]),
        ],
        pins_right: vec![
            p("3V3", "power", &["3.3V"]),
            p("GND", "gnd", &["Ground"]),
            p("B12", "spi", &["PB12", "SPI2_NSS"]),
            p("B13", "spi", &["PB13", "SPI2_SCK"]),
            p("B14", "spi", &["PB14", "SPI2_MISO"]),
            p("B15", "spi", &["PB15", "SPI2_MOSI"]),
            p("A8", "digital", &["PA8", "TIM1_CH1"]),
            p("A9", "tx", &["PA9", "USART1_TX"]),
            p("A10", "rx", &["PA10", "USART1_RX"]),
            p("A11", "digital", &["PA11", "USB_DM"]),
            p("A12", "digital", &["PA12", "USB_DP"]),
            p("A15", "digital", &["PA15"]),
            p("B3", "digital", &["PB3", "SPI1_SCK"]),
            p("B4", "digital", &["PB4", "SPI1_MISO"]),
            p("B5", "digital", &["PB5", "SPI1_MOSI"]),
            p("B6", "i2c", &["PB6", "I2C1_SCL"]),
            p("B7", "i2c", &["PB7", "I2C1_SDA"]),
            p("B8", "i2c", &["PB8", "I2C1_SCL"]),
            p("B9", "i2c", &["PB9", "I2C1_SDA"]),
        ],
        ..Default::default()
    }
}

fn stm32_blackpill_f401() -> BoardInfo {
    let mut b = stm32_blackpill_f411();
    b.id = "stm32-blackpill-f401".into();
    b.name = "Black Pill STM32F401".into();
    b.mcu = "STM32F401CCU6".into();
    b.analog_pins = 10;
    b
}

fn stm32_nucleo_l476() -> BoardInfo {
    let mut b = stm32_nucleo_f401();
    b.id = "stm32-nucleo-l476".into();
    b.name = "Nucleo-L476RG".into();
    b.mcu = "STM32L476RGT6".into();
    b
}

// ══════════════════════════════════════════════════════════════════
//  ESP-WROVER-KIT
// ══════════════════════════════════════════════════════════════════

fn esp_wrover_kit() -> BoardInfo {
    BoardInfo {
        id: "esp-wrover-kit".into(), name: "ESP-WROVER-KIT".into(),
        mcu: "ESP32-WROVER (8MB PSRAM)".into(), voltage: "3.3V".into(),
        digital_pins: 34, analog_pins: 18, flash_tool: "esptool.py".into(),
        pins_left: vec![
            p("3V3", "power", &["3.3V"]),
            p("EN", "digital", &["Enable/Reset"]),
            p("VP/36", "analog", &["GPIO36", "ADC1_CH0"]),
            p("VN/39", "analog", &["GPIO39", "ADC1_CH3"]),
            p("34", "analog", &["GPIO34", "ADC1_CH6"]),
            p("35", "analog", &["GPIO35", "ADC1_CH7"]),
            p("32", "analog", &["GPIO32", "ADC1_CH4"]),
            p("33", "analog", &["GPIO33", "ADC1_CH5"]),
            p("25", "analog", &["GPIO25", "DAC1"]),
            p("26", "analog", &["GPIO26", "DAC2"]),
            p("27", "digital", &["GPIO27"]),
            p("14", "digital", &["GPIO14", "JTAG_TMS"]),
            p("12", "digital", &["GPIO12", "JTAG_TDI"]),
            p("GND", "gnd", &["Ground"]),
            p("13", "digital", &["GPIO13", "JTAG_TCK"]),
        ],
        pins_right: vec![
            p("VIN", "power", &["5V"]),
            p("GND", "gnd", &["Ground"]),
            p("15", "digital", &["GPIO15", "JTAG_TDO"]),
            p("2", "digital", &["GPIO2", "LED"]),
            p("4", "digital", &["GPIO4"]),
            p("5", "spi", &["GPIO5", "VSPI_CS"]),
            p("18", "spi", &["GPIO18", "VSPI_CLK"]),
            p("19", "spi", &["GPIO19", "VSPI_MISO"]),
            p("21", "i2c", &["GPIO21", "SDA"]),
            p("22", "i2c", &["GPIO22", "SCL"]),
            p("23", "spi", &["GPIO23", "VSPI_MOSI"]),
            p("GND", "gnd", &["Ground"]),
            p("TX0", "tx", &["GPIO1", "UART0_TX"]),
            p("RX0", "rx", &["GPIO3", "UART0_RX"]),
            p("0", "digital", &["GPIO0", "Boot"]),
        ],
        ..Default::default()
    }
}

// ══════════════════════════════════════════════════════════════════
//  BBC MICRO:BIT V2
// ══════════════════════════════════════════════════════════════════

fn bbc_microbit_v2() -> BoardInfo {
    BoardInfo {
        id: "bbc-microbit-v2".into(), name: "BBC micro:bit V2".into(),
        mcu: "nRF52833".into(), voltage: "3.3V".into(),
        digital_pins: 19, analog_pins: 6, flash_tool: "uf2".into(),
        pins_left: vec![
            p("P0", "analog", &["Large pad", "ADC", "Touch"]),
            p("P1", "analog", &["Large pad", "ADC"]),
            p("P2", "analog", &["Large pad", "ADC"]),
            p("3V", "power", &["3V"]),
            p("GND", "gnd", &["Ground"]),
            p("P3", "analog", &["LED Col 1"]),
            p("P4", "analog", &["LED Col 2"]),
            p("P5", "digital", &["Button A"]),
            p("P6", "digital", &["LED Col 9"]),
            p("P7", "digital", &["LED Col 8"]),
        ],
        pins_right: vec![
            p("P8", "digital", &[""]),
            p("P9", "digital", &[""]),
            p("P10", "analog", &["LED Col 3"]),
            p("P11", "digital", &["Button B"]),
            p("P12", "digital", &[""]),
            p("P13", "spi", &["SCK"]),
            p("P14", "spi", &["MISO"]),
            p("P15", "spi", &["MOSI"]),
            p("P16", "digital", &[""]),
            p("P19", "i2c", &["SCL"]),
            p("P20", "i2c", &["SDA"]),
        ],
        ..Default::default()
    }
}

// ══════════════════════════════════════════════════════════════════
//  MORE ADAFRUIT
// ══════════════════════════════════════════════════════════════════

fn adafruit_trinket_m0() -> BoardInfo {
    BoardInfo {
        id: "adafruit-trinket-m0".into(), name: "Adafruit Trinket M0".into(),
        mcu: "ATSAMD21E18".into(), voltage: "3.3V".into(),
        digital_pins: 5, analog_pins: 5, flash_tool: "uf2".into(),
        pins_left: vec![
            p("BAT", "power", &["Battery"]),
            p("GND", "gnd", &["Ground"]),
            p("USB", "power", &["5V USB"]),
            p("D0", "analog", &["A0", "DAC", "SDA"]),
            p("D1", "analog", &["A1", "SCL"]),
        ],
        pins_right: vec![
            p("3V3", "power", &["3.3V"]),
            p("D4", "analog", &["A4", "TX"]),
            p("D3", "analog", &["A3", "RX", "SCK"]),
            p("D2", "analog", &["A2", "MISO"]),
            p("RST", "digital", &["Reset"]),
        ],
        ..Default::default()
    }
}

fn adafruit_itsybitsy_m4() -> BoardInfo {
    BoardInfo {
        id: "adafruit-itsybitsy-m4".into(), name: "Adafruit ItsyBitsy M4".into(),
        mcu: "ATSAMD51G19A".into(), voltage: "3.3V".into(),
        digital_pins: 23, analog_pins: 7, flash_tool: "uf2".into(),
        pins_left: vec![
            p("RST", "digital", &["Reset"]),
            p("3V3", "power", &["3.3V"]),
            p("AREF", "power", &["ADC ref"]),
            p("A0", "analog", &["DAC0"]),
            p("A1", "analog", &["DAC1"]),
            p("A2", "analog", &["ADC"]),
            p("A3", "analog", &["ADC"]),
            p("A4", "analog", &["ADC"]),
            p("A5", "analog", &["ADC"]),
            p("SCK", "spi", &["SPI SCK"]),
            p("MOSI", "spi", &["SPI MOSI"]),
            p("MISO", "spi", &["SPI MISO"]),
        ],
        pins_right: vec![
            p("BAT", "power", &["Battery"]),
            p("GND", "gnd", &["Ground"]),
            p("USB", "power", &["5V USB"]),
            p("D13", "digital", &["LED"]),
            p("D12", "digital", &[""]),
            p("D11", "digital", &["PWM"]),
            p("D10", "digital", &["PWM"]),
            p("D9", "digital", &["PWM"]),
            p("D7", "digital", &["PWM"]),
            p("D5", "digital", &["PWM"]),
            p("SCL", "i2c", &["I2C SCL"]),
            p("SDA", "i2c", &["I2C SDA"]),
        ],
        ..Default::default()
    }
}

fn adafruit_metro_m4() -> BoardInfo {
    BoardInfo {
        id: "adafruit-metro-m4".into(), name: "Adafruit Metro M4 Express".into(),
        mcu: "ATSAMD51J19A".into(), voltage: "3.3V".into(),
        digital_pins: 25, analog_pins: 8, flash_tool: "uf2".into(),
        pins_left: vec![
            p("IOREF", "power", &["3.3V ref"]),
            p("RST", "digital", &["Reset"]),
            p("3V3", "power", &["3.3V"]),
            p("5V", "power", &["5V"]),
            p("GND", "gnd", &["Ground"]),
            p("GND", "gnd", &["Ground"]),
            p("VIN", "power", &["7-12V"]),
            p("A0", "analog", &["DAC0"]),
            p("A1", "analog", &["DAC1"]),
            p("A2", "analog", &["ADC"]),
            p("A3", "analog", &["ADC"]),
            p("A4", "analog", &["ADC"]),
            p("A5", "analog", &["ADC"]),
            p("SDA", "i2c", &["I2C SDA"]),
            p("SCL", "i2c", &["I2C SCL"]),
        ],
        pins_right: vec![
            p("D13", "digital", &["LED", "SPI SCK"]),
            p("D12", "spi", &["MISO"]),
            p("D11", "spi", &["MOSI", "PWM"]),
            p("D10", "digital", &["PWM"]),
            p("D9", "digital", &["PWM"]),
            p("D8", "digital", &[""]),
            p("D7", "digital", &[""]),
            p("D6", "digital", &["PWM"]),
            p("D5", "digital", &["PWM"]),
            p("D4", "digital", &[""]),
            p("D3", "digital", &["PWM"]),
            p("D2", "digital", &[""]),
            p("TX", "tx", &["D1", "Serial TX"]),
            p("RX", "rx", &["D0", "Serial RX"]),
            p("NEOPIX", "digital", &["D40", "NeoPixel"]),
        ],
        ..Default::default()
    }
}

fn adafruit_itsybitsy_rp2040() -> BoardInfo {
    BoardInfo {
        id: "adafruit-itsybitsy-rp2040".into(), name: "Adafruit ItsyBitsy RP2040".into(),
        mcu: "RP2040".into(), voltage: "3.3V".into(),
        digital_pins: 23, analog_pins: 4, flash_tool: "uf2".into(),
        pins_left: vec![
            p("RST", "digital", &["Reset"]),
            p("3V3", "power", &["3.3V"]),
            p("AREF", "power", &["ADC ref"]),
            p("A0", "analog", &["GPIO26", "ADC0"]),
            p("A1", "analog", &["GPIO27", "ADC1"]),
            p("A2", "analog", &["GPIO28", "ADC2"]),
            p("A3", "analog", &["GPIO29", "ADC3"]),
            p("D24", "digital", &["GPIO24"]),
            p("D25", "digital", &["GPIO25"]),
            p("SCK", "spi", &["GPIO18"]),
            p("MOSI", "spi", &["GPIO19"]),
            p("MISO", "spi", &["GPIO20"]),
        ],
        pins_right: vec![
            p("BAT", "power", &["Battery"]),
            p("GND", "gnd", &["Ground"]),
            p("USB", "power", &["5V USB"]),
            p("D13", "digital", &["GPIO13", "LED"]),
            p("D12", "digital", &["GPIO12"]),
            p("D11", "digital", &["GPIO11"]),
            p("D10", "digital", &["GPIO10"]),
            p("D9", "digital", &["GPIO9"]),
            p("D7", "digital", &["GPIO7"]),
            p("D5", "digital", &["GPIO5"]),
            p("SCL", "i2c", &["GPIO3"]),
            p("SDA", "i2c", &["GPIO2"]),
        ],
        ..Default::default()
    }
}

// ══════════════════════════════════════════════════════════════════
//  WAVESHARE RP2040-ZERO
// ══════════════════════════════════════════════════════════════════

fn waveshare_rp2040_zero() -> BoardInfo {
    BoardInfo {
        id: "waveshare-rp2040-zero".into(), name: "Waveshare RP2040-Zero".into(),
        mcu: "RP2040".into(), voltage: "3.3V".into(),
        digital_pins: 20, analog_pins: 4, flash_tool: "uf2".into(),
        pins_left: vec![
            p("5V", "power", &["5V USB"]),
            p("GND", "gnd", &["Ground"]),
            p("3V3", "power", &["3.3V"]),
            p("GP29", "analog", &["GPIO29", "ADC3"]),
            p("GP28", "analog", &["GPIO28", "ADC2"]),
            p("GP27", "analog", &["GPIO27", "ADC1"]),
            p("GP26", "analog", &["GPIO26", "ADC0"]),
            p("GP15", "digital", &["GPIO15"]),
            p("GP14", "digital", &["GPIO14"]),
        ],
        pins_right: vec![
            p("GP0", "digital", &["GPIO0", "UART0_TX"]),
            p("GP1", "digital", &["GPIO1", "UART0_RX"]),
            p("GP2", "digital", &["GPIO2", "SPI0_SCK"]),
            p("GP3", "digital", &["GPIO3", "SPI0_TX"]),
            p("GP4", "i2c", &["GPIO4", "I2C0_SDA"]),
            p("GP5", "i2c", &["GPIO5", "I2C0_SCL"]),
            p("GP6", "digital", &["GPIO6"]),
            p("GP7", "digital", &["GPIO7"]),
            p("GP8", "digital", &["GPIO8"]),
        ],
        ..Default::default()
    }
}

// ══════════════════════════════════════════════════════════════════
//  LILYGO T-DISPLAY S3
// ══════════════════════════════════════════════════════════════════

fn lilygo_t_display_s3() -> BoardInfo {
    BoardInfo {
        id: "lilygo-t-display-s3".into(), name: "LilyGo T-Display S3".into(),
        mcu: "ESP32-S3 + 1.9\" TFT".into(), voltage: "3.3V".into(),
        digital_pins: 34, analog_pins: 12, flash_tool: "esptool.py".into(),
        pins_left: vec![
            p("3V3", "power", &["3.3V"]),
            p("GND", "gnd", &["Ground"]),
            p("43", "tx", &["GPIO43", "UART0_TX"]),
            p("44", "rx", &["GPIO44", "UART0_RX"]),
            p("18", "digital", &["GPIO18"]),
            p("17", "digital", &["GPIO17"]),
            p("21", "digital", &["GPIO21"]),
            p("16", "digital", &["GPIO16"]),
            p("1", "analog", &["GPIO1", "ADC1_CH0"]),
            p("2", "analog", &["GPIO2", "ADC1_CH1"]),
            p("3", "analog", &["GPIO3", "ADC1_CH2"]),
        ],
        pins_right: vec![
            p("5V", "power", &["5V"]),
            p("GND", "gnd", &["Ground"]),
            p("10", "digital", &["GPIO10"]),
            p("11", "digital", &["GPIO11"]),
            p("12", "digital", &["GPIO12"]),
            p("13", "digital", &["GPIO13"]),
            p("14", "digital", &["GPIO14"]),
            p("6", "analog", &["GPIO6", "ADC1_CH5"]),
            p("7", "analog", &["GPIO7", "ADC1_CH6"]),
            p("8", "i2c", &["GPIO8", "SDA"]),
            p("9", "i2c", &["GPIO9", "SCL"]),
        ],
        ..Default::default()
    }
}

// ══════════════════════════════════════════════════════════════════
//  PARTICLE PHOTON 2
// ══════════════════════════════════════════════════════════════════

fn particle_photon2() -> BoardInfo {
    BoardInfo {
        id: "particle-photon2".into(), name: "Particle Photon 2".into(),
        mcu: "RTL8721DM (Cortex-M33)".into(), voltage: "3.3V".into(),
        digital_pins: 20, analog_pins: 6, flash_tool: "particle-cli".into(),
        pins_left: vec![
            p("RST", "digital", &["Reset"]),
            p("3V3", "power", &["3.3V"]),
            p("MODE", "digital", &["Mode button"]),
            p("GND", "gnd", &["Ground"]),
            p("A0", "analog", &["ADC"]),
            p("A1", "analog", &["ADC"]),
            p("A2", "analog", &["ADC"]),
            p("A5", "analog", &["ADC", "SPI MOSI"]),
            p("D2", "digital", &["SDA"]),
            p("D3", "digital", &["SCL"]),
            p("D4", "digital", &[""]),
            p("D5", "digital", &[""]),
        ],
        pins_right: vec![
            p("VUSB", "power", &["USB 5V"]),
            p("EN", "power", &["Enable"]),
            p("LI+", "power", &["LiPo+"]),
            p("D8", "digital", &["SPI CS"]),
            p("D7", "digital", &["SPI SCK"]),
            p("D6", "digital", &["SPI MISO"]),
            p("A3", "analog", &["ADC"]),
            p("A4", "analog", &["ADC"]),
            p("RX", "rx", &["Serial RX"]),
            p("TX", "tx", &["Serial TX"]),
            p("D10", "digital", &[""]),
            p("D11", "digital", &[""]),
        ],
        ..Default::default()
    }
}

// ══════════════════════════════════════════════════════════════════
//  M5STACK CORE2
// ══════════════════════════════════════════════════════════════════

fn m5stack_core2() -> BoardInfo {
    BoardInfo {
        id: "m5stack-core2".into(), name: "M5Stack Core2".into(),
        mcu: "ESP32-D0WDQ6 + LCD + Touch".into(), voltage: "3.3V".into(),
        digital_pins: 15, analog_pins: 4, flash_tool: "esptool.py".into(),
        pins_left: vec![
            p("G32", "analog", &["GPIO32", "ADC1_CH4", "Port A"]),
            p("G33", "analog", &["GPIO33", "ADC1_CH5", "Port A"]),
            p("G26", "analog", &["GPIO26", "DAC2", "Port B"]),
            p("G36", "analog", &["GPIO36", "ADC1_CH0", "Port B"]),
            p("GND", "gnd", &["Ground"]),
            p("5V", "power", &["5V"]),
            p("3V3", "power", &["3.3V"]),
        ],
        pins_right: vec![
            p("G14", "digital", &["GPIO14", "Port C"]),
            p("G13", "digital", &["GPIO13", "Port C"]),
            p("G19", "spi", &["GPIO19", "MISO"]),
            p("G27", "digital", &["GPIO27"]),
            p("G25", "digital", &["GPIO25", "DAC1"]),
            p("GND", "gnd", &["Ground"]),
            p("G0", "digital", &["GPIO0"]),
        ],
        ..Default::default()
    }
}

// ══════════════════════════════════════════════════════════════════
//  FPGA BOARDS
// ══════════════════════════════════════════════════════════════════

fn icebreaker() -> BoardInfo {
    fpga_board(
        "icebreaker", "iCEBreaker", "iCE40UP5K", "ice40", "SG48",
        "3.3V", "openFPGALoader", 5280, 120, 39,
        vec![
            p("3V3", "power", &["3.3V"]),
            p("GND", "gnd", &["Ground"]),
            p("CLK", "fpga_clk", &["12 MHz oscillator"]),
            p("P2", "fpga_io", &["PMOD1A-1"]),
            p("P3", "fpga_io", &["PMOD1A-2"]),
            p("P4", "fpga_io", &["PMOD1A-3"]),
            p("P44", "fpga_io", &["PMOD1A-4"]),
            p("P46", "fpga_io", &["PMOD1A-7"]),
            p("P47", "fpga_io", &["PMOD1A-8"]),
            p("P48", "fpga_io", &["PMOD1A-9"]),
            p("P2", "fpga_io", &["PMOD1A-10"]),
            p("TCK", "jtag", &["JTAG Clock"]),
            p("TMS", "jtag", &["JTAG Mode Select"]),
        ],
        vec![
            p("P26", "fpga_io", &["PMOD1B-1", "LED_R"]),
            p("P27", "fpga_io", &["PMOD1B-2", "LED_G"]),
            p("P23", "fpga_io", &["PMOD1B-3"]),
            p("P25", "fpga_io", &["PMOD1B-4"]),
            p("P21", "fpga_io", &["PMOD1B-7"]),
            p("P19", "fpga_io", &["PMOD1B-8"]),
            p("P20", "fpga_io", &["PMOD1B-9"]),
            p("P18", "fpga_io", &["PMOD1B-10"]),
            p("P11", "fpga_io", &["LED_B", "LED_BUILTIN"]),
            p("P13", "fpga_io", &["BTN_N"]),
            p("TDI", "jtag", &["JTAG Data In"]),
            p("TDO", "jtag", &["JTAG Data Out"]),
        ],
    )
}

fn icestick() -> BoardInfo {
    fpga_board(
        "icestick", "iCEstick", "iCE40HX1K", "ice40", "TQ144",
        "3.3V", "openFPGALoader", 1280, 64, 96,
        vec![
            p("3V3", "power", &["3.3V"]),
            p("GND", "gnd", &["Ground"]),
            p("CLK", "fpga_clk", &["12 MHz oscillator"]),
            p("P44", "fpga_io", &["J1-3", "PMOD-1"]),
            p("P45", "fpga_io", &["J1-4", "PMOD-2"]),
            p("P47", "fpga_io", &["J1-5", "PMOD-3"]),
            p("P48", "fpga_io", &["J1-6", "PMOD-4"]),
            p("P56", "fpga_io", &["J1-7", "PMOD-7"]),
            p("P60", "fpga_io", &["J1-8", "PMOD-8"]),
            p("P61", "fpga_io", &["J1-9", "PMOD-9"]),
            p("P62", "fpga_io", &["J1-10", "PMOD-10"]),
        ],
        vec![
            p("P99", "fpga_io", &["LED_D1"]),
            p("P98", "fpga_io", &["LED_D2"]),
            p("P97", "fpga_io", &["LED_D3"]),
            p("P96", "fpga_io", &["LED_D4"]),
            p("P95", "fpga_io", &["LED_D5"]),
            p("P73", "fpga_io", &["J3-3"]),
            p("P74", "fpga_io", &["J3-4"]),
            p("P75", "fpga_io", &["J3-5"]),
            p("P76", "fpga_io", &["J3-6"]),
            p("P78", "fpga_io", &["J3-7"]),
        ],
    )
}

fn tinyfpga_bx() -> BoardInfo {
    fpga_board(
        "tinyfpga-bx", "TinyFPGA BX", "iCE40LP8K", "ice40", "CM81",
        "3.3V", "openFPGALoader", 7680, 128, 41,
        vec![
            p("GND", "gnd", &["Ground"]),
            p("3V3", "power", &["3.3V"]),
            p("P1", "fpga_io", &["A2"]),
            p("P2", "fpga_io", &["A1"]),
            p("P3", "fpga_io", &["B1"]),
            p("P4", "fpga_io", &["C2"]),
            p("P5", "fpga_io", &["C1"]),
            p("P6", "fpga_io", &["D2"]),
            p("P7", "fpga_io", &["D1"]),
            p("P8", "fpga_io", &["E2"]),
            p("P9", "fpga_io", &["E1"]),
            p("P10", "fpga_io", &["G2"]),
            p("P11", "fpga_io", &["H1"]),
            p("CLK", "fpga_clk", &["16 MHz oscillator"]),
        ],
        vec![
            p("P12", "fpga_io", &["J1"]),
            p("P13", "fpga_io", &["H2"]),
            p("P14", "fpga_io", &["H9"]),
            p("P15", "fpga_io", &["D9"]),
            p("P16", "fpga_io", &["D8"]),
            p("P17", "fpga_io", &["C9"]),
            p("P18", "fpga_io", &["A9"]),
            p("P19", "fpga_io", &["B8"]),
            p("P20", "fpga_io", &["A8"]),
            p("P21", "fpga_io", &["B7"]),
            p("P22", "fpga_io", &["A7"]),
            p("P23", "fpga_io", &["B6"]),
            p("P24", "fpga_io", &["A6"]),
            p("LED", "fpga_io", &["LED_BUILTIN", "B3"]),
        ],
    )
}

fn ulx3s_25f() -> BoardInfo {
    fpga_board(
        "ulx3s-25f", "ULX3S (25F)", "LFE5U-25F", "ecp5", "CABGA381",
        "3.3V", "openFPGALoader", 24000, 1008, 197,
        vec![
            p("3V3", "power", &["3.3V"]),
            p("GND", "gnd", &["Ground"]),
            p("CLK", "fpga_clk", &["25 MHz oscillator"]),
            p("GP0", "fpga_io", &["J1-3", "PMOD"]),
            p("GP1", "fpga_io", &["J1-4"]),
            p("GP2", "fpga_io", &["J1-5"]),
            p("GP3", "fpga_io", &["J1-6"]),
            p("GP4", "fpga_io", &["J1-7"]),
            p("GP5", "fpga_io", &["J1-8"]),
            p("GP6", "fpga_io", &["J1-9"]),
            p("GP7", "fpga_io", &["J1-10"]),
            p("GP8", "fpga_io", &["J2-3"]),
            p("GP9", "fpga_io", &["J2-4"]),
            p("GP10", "fpga_io", &["J2-5"]),
            p("GP11", "fpga_io", &["J2-6"]),
        ],
        vec![
            p("GP12", "fpga_io", &["J2-7"]),
            p("GP13", "fpga_io", &["J2-8"]),
            p("GP14", "fpga_io", &["J2-9"]),
            p("GP15", "fpga_io", &["J2-10"]),
            p("GP16", "fpga_io", &["WiFi GPIO0"]),
            p("GP17", "fpga_io", &["WiFi GPIO2"]),
            p("LED0", "fpga_io", &["LED_D0"]),
            p("LED1", "fpga_io", &["LED_D1"]),
            p("LED2", "fpga_io", &["LED_D2"]),
            p("LED3", "fpga_io", &["LED_D3"]),
            p("LED4", "fpga_io", &["LED_D4"]),
            p("LED5", "fpga_io", &["LED_D5"]),
            p("LED6", "fpga_io", &["LED_D6"]),
            p("LED7", "fpga_io", &["LED_D7"]),
        ],
    )
}

fn ulx3s_45f() -> BoardInfo {
    let mut b = ulx3s_25f();
    b.id = "ulx3s-45f".into();
    b.name = "ULX3S (45F)".into();
    b.mcu = "LFE5U-45F".into();
    b.fpga_device = Some("LFE5U-45F".into());
    b.lut_count = Some(44000);
    b.block_ram_kb = Some(1944);
    b
}

fn ulx3s_85f() -> BoardInfo {
    let mut b = ulx3s_25f();
    b.id = "ulx3s-85f".into();
    b.name = "ULX3S (85F)".into();
    b.mcu = "LFE5U-85F".into();
    b.fpga_device = Some("LFE5U-85F".into());
    b.lut_count = Some(84000);
    b.block_ram_kb = Some(3744);
    b
}

fn colorlight_i5() -> BoardInfo {
    fpga_board(
        "colorlight-i5", "Colorlight i5", "LFE5U-25F", "ecp5", "CABGA256",
        "3.3V", "openFPGALoader", 24000, 1008, 197,
        vec![
            p("3V3", "power", &["3.3V"]),
            p("GND", "gnd", &["Ground"]),
            p("CLK", "fpga_clk", &["25 MHz oscillator"]),
            p("P5_2", "fpga_io", &["J1-1"]),
            p("P5_3", "fpga_io", &["J1-2"]),
            p("P5_4", "fpga_io", &["J1-3"]),
            p("P5_5", "fpga_io", &["J1-4"]),
            p("P5_6", "fpga_io", &["J1-5"]),
            p("P5_7", "fpga_io", &["J1-6"]),
            p("P5_8", "fpga_io", &["J1-7"]),
            p("P5_9", "fpga_io", &["J1-8"]),
        ],
        vec![
            p("P6_2", "fpga_io", &["J2-1"]),
            p("P6_3", "fpga_io", &["J2-2"]),
            p("P6_4", "fpga_io", &["J2-3"]),
            p("P6_5", "fpga_io", &["J2-4"]),
            p("P6_6", "fpga_io", &["J2-5"]),
            p("P6_7", "fpga_io", &["J2-6"]),
            p("P6_8", "fpga_io", &["J2-7"]),
            p("P6_9", "fpga_io", &["J2-8"]),
        ],
    )
}

fn tang_nano_9k() -> BoardInfo {
    fpga_board(
        "tang-nano-9k", "Sipeed Tang Nano 9K", "GW1NR-9C", "gowin", "QFN88",
        "3.3V", "openFPGALoader", 8640, 468, 69,
        vec![
            p("5V", "power", &["5V USB"]),
            p("3V3", "power", &["3.3V"]),
            p("GND", "gnd", &["Ground"]),
            p("CLK", "fpga_clk", &["27 MHz oscillator"]),
            p("P10", "fpga_io", &["PIN10"]),
            p("P11", "fpga_io", &["PIN11"]),
            p("P13", "fpga_io", &["PIN13"]),
            p("P14", "fpga_io", &["PIN14"]),
            p("P15", "fpga_io", &["PIN15"]),
            p("P16", "fpga_io", &["PIN16"]),
            p("P17", "fpga_io", &["PIN17"]),
            p("P18", "fpga_io", &["PIN18"]),
            p("P19", "fpga_io", &["PIN19"]),
            p("P20", "fpga_io", &["PIN20"]),
        ],
        vec![
            p("P25", "fpga_io", &["PIN25"]),
            p("P26", "fpga_io", &["PIN26"]),
            p("P27", "fpga_io", &["PIN27"]),
            p("P28", "fpga_io", &["PIN28"]),
            p("P29", "fpga_io", &["PIN29"]),
            p("P30", "fpga_io", &["PIN30"]),
            p("LED0", "fpga_io", &["LED_BUILTIN"]),
            p("LED1", "fpga_io", &["LED1"]),
            p("LED2", "fpga_io", &["LED2"]),
            p("LED3", "fpga_io", &["LED3"]),
            p("LED4", "fpga_io", &["LED4"]),
            p("LED5", "fpga_io", &["LED5"]),
            p("BTN_A", "fpga_io", &["Button A"]),
            p("BTN_B", "fpga_io", &["Button B"]),
        ],
    )
}

fn alchitry_cu() -> BoardInfo {
    fpga_board(
        "alchitry-cu", "Alchitry Cu", "iCE40HX8K", "ice40", "CB132",
        "3.3V", "openFPGALoader", 7680, 128, 96,
        vec![
            p("3V3", "power", &["3.3V"]),
            p("GND", "gnd", &["Ground"]),
            p("CLK", "fpga_clk", &["100 MHz oscillator"]),
            p("A2", "fpga_io", &["Bank A-2"]),
            p("A3", "fpga_io", &["Bank A-3"]),
            p("A5", "fpga_io", &["Bank A-5"]),
            p("A6", "fpga_io", &["Bank A-6"]),
            p("A8", "fpga_io", &["Bank A-8"]),
            p("A9", "fpga_io", &["Bank A-9"]),
            p("A11", "fpga_io", &["Bank A-11"]),
            p("A12", "fpga_io", &["Bank A-12"]),
            p("A14", "fpga_io", &["Bank A-14"]),
        ],
        vec![
            p("B2", "fpga_io", &["Bank B-2"]),
            p("B3", "fpga_io", &["Bank B-3"]),
            p("B5", "fpga_io", &["Bank B-5"]),
            p("B6", "fpga_io", &["Bank B-6"]),
            p("B8", "fpga_io", &["Bank B-8"]),
            p("B9", "fpga_io", &["Bank B-9"]),
            p("B11", "fpga_io", &["Bank B-11"]),
            p("B12", "fpga_io", &["Bank B-12"]),
            p("LED0", "fpga_io", &["LED_BUILTIN"]),
            p("LED1", "fpga_io", &["LED1"]),
            p("RST", "fpga_io", &["Reset Button"]),
        ],
    )
}

// ══════════════════════════════════════════════════════════════════
//  Board list for `list_all_boards`
// ══════════════════════════════════════════════════════════════════

type BoardBuilder = fn() -> BoardInfo;

const ALL_BOARD_BUILDERS: &[BoardBuilder] = &[
    // Arduino
    arduino_uno,
    arduino_uno_r4_minima,
    arduino_uno_r4_wifi,
    arduino_uno_wifi_rev2,
    arduino_mega,
    arduino_mega_adk,
    arduino_nano,
    arduino_nano_every,
    arduino_nano_33_iot,
    arduino_nano_33_ble,
    arduino_nano_esp32,
    arduino_nano_rp2040,
    arduino_leonardo,
    arduino_micro,
    arduino_due,
    arduino_mkr_wifi_1010,
    arduino_mkr_zero,
    arduino_mkr1000,
    // Seeed Studio
    xiao_esp32c3,
    xiao_esp32s3,
    xiao_esp32s3_sense,
    xiao_esp32c6,
    xiao_samd21,
    xiao_rp2040,
    xiao_nrf52840,
    // ESP32
    esp32_devkit_v1,
    esp32_s3_devkit,
    esp32_s2_devkit,
    esp32_c3_devkit,
    esp32_c6_devkit,
    nodemcu_esp8266,
    wemos_d1_mini,
    // STM32
    stm32_bluepill,
    stm32_nucleo_f401,
    stm32_nucleo_f411,
    stm32_discovery_f407,
    // Raspberry Pi
    rpi_pico,
    rpi_pico_w,
    rpi_pico2,
    // Teensy
    teensy_40,
    teensy_41,
    teensy_32,
    // Adafruit
    adafruit_feather_m0,
    adafruit_feather_rp2040,
    adafruit_feather_esp32s3,
    adafruit_qtpy_rp2040,
    adafruit_qtpy_esp32s3,
    // SparkFun
    sparkfun_pro_micro,
    // STM32 Black Pill
    stm32_blackpill_f411,
    stm32_blackpill_f401,
    stm32_nucleo_l476,
    // ESP-WROVER-KIT
    esp_wrover_kit,
    // BBC
    bbc_microbit_v2,
    // More Adafruit
    adafruit_trinket_m0,
    adafruit_itsybitsy_m4,
    adafruit_metro_m4,
    adafruit_itsybitsy_rp2040,
    // Waveshare
    waveshare_rp2040_zero,
    // LilyGo
    lilygo_t_display_s3,
    // Particle
    particle_photon2,
    // M5Stack
    m5stack_core2,
    // FPGA
    icebreaker,
    icestick,
    tinyfpga_bx,
    ulx3s_25f,
    ulx3s_45f,
    ulx3s_85f,
    colorlight_i5,
    tang_nano_9k,
    alchitry_cu,
];
