use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct ModuleInfo {
    pub id: String,
    pub name: String,
    pub category: String,
    pub voltage: String,
    pub description: String,
    pub pins: Vec<ModulePin>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ModulePin {
    pub label: String,
    pub pin_type: String, // power, gnd, digital, analog, i2c, spi, tx, rx
    pub description: String,
}

fn mp(label: &str, pin_type: &str, desc: &str) -> ModulePin {
    ModulePin {
        label: label.into(),
        pin_type: pin_type.into(),
        description: desc.into(),
    }
}

#[tauri::command]
pub fn list_modules() -> Vec<ModuleInfo> {
    vec![
        // ── Temperature / Humidity ──
        ModuleInfo {
            id: "dht11".into(), name: "DHT11".into(),
            category: "Temperature / Humidity".into(),
            voltage: "3.3-5V".into(),
            description: "Basic digital temperature & humidity sensor".into(),
            pins: vec![
                mp("VCC", "power", "3.3-5V"),
                mp("DATA", "digital", "Digital data (needs 10K pullup)"),
                mp("GND", "gnd", "Ground"),
            ],
        },
        ModuleInfo {
            id: "dht22".into(), name: "DHT22 / AM2302".into(),
            category: "Temperature / Humidity".into(),
            voltage: "3.3-5V".into(),
            description: "Precision digital temperature & humidity sensor".into(),
            pins: vec![
                mp("VCC", "power", "3.3-5V"),
                mp("DATA", "digital", "Digital data (needs 10K pullup)"),
                mp("GND", "gnd", "Ground"),
            ],
        },
        ModuleInfo {
            id: "bme280".into(), name: "BME280".into(),
            category: "Temperature / Humidity".into(),
            voltage: "3.3V".into(),
            description: "Temp, humidity, pressure via I2C (addr 0x76/0x77)".into(),
            pins: vec![
                mp("VCC", "power", "3.3V"),
                mp("GND", "gnd", "Ground"),
                mp("SCL", "i2c", "I2C Clock"),
                mp("SDA", "i2c", "I2C Data"),
            ],
        },
        ModuleInfo {
            id: "bmp280".into(), name: "BMP280".into(),
            category: "Temperature / Humidity".into(),
            voltage: "3.3V".into(),
            description: "Temp & barometric pressure via I2C".into(),
            pins: vec![
                mp("VCC", "power", "3.3V"),
                mp("GND", "gnd", "Ground"),
                mp("SCL", "i2c", "I2C Clock"),
                mp("SDA", "i2c", "I2C Data"),
            ],
        },
        ModuleInfo {
            id: "ds18b20".into(), name: "DS18B20".into(),
            category: "Temperature / Humidity".into(),
            voltage: "3.3-5V".into(),
            description: "Waterproof 1-Wire temperature sensor".into(),
            pins: vec![
                mp("VCC", "power", "3.3-5V"),
                mp("DATA", "digital", "1-Wire data (needs 4.7K pullup)"),
                mp("GND", "gnd", "Ground"),
            ],
        },
        ModuleInfo {
            id: "sht31".into(), name: "SHT31".into(),
            category: "Temperature / Humidity".into(),
            voltage: "3.3V".into(),
            description: "High-accuracy temp & humidity via I2C".into(),
            pins: vec![
                mp("VCC", "power", "3.3V"),
                mp("GND", "gnd", "Ground"),
                mp("SCL", "i2c", "I2C Clock"),
                mp("SDA", "i2c", "I2C Data"),
            ],
        },

        // ── Motion / IMU ──
        ModuleInfo {
            id: "mpu6050".into(), name: "MPU6050".into(),
            category: "Motion / IMU".into(),
            voltage: "3.3V".into(),
            description: "6-axis accelerometer + gyroscope via I2C".into(),
            pins: vec![
                mp("VCC", "power", "3.3V"),
                mp("GND", "gnd", "Ground"),
                mp("SCL", "i2c", "I2C Clock"),
                mp("SDA", "i2c", "I2C Data"),
                mp("INT", "digital", "Interrupt output"),
            ],
        },
        ModuleInfo {
            id: "adxl345".into(), name: "ADXL345".into(),
            category: "Motion / IMU".into(),
            voltage: "3.3V".into(),
            description: "3-axis accelerometer via I2C/SPI".into(),
            pins: vec![
                mp("VCC", "power", "3.3V"),
                mp("GND", "gnd", "Ground"),
                mp("SCL", "i2c", "I2C Clock / SPI SCK"),
                mp("SDA", "i2c", "I2C Data / SPI MOSI"),
                mp("CS", "spi", "SPI Chip Select"),
            ],
        },

        // ── Light ──
        ModuleInfo {
            id: "bh1750".into(), name: "BH1750".into(),
            category: "Light".into(),
            voltage: "3.3V".into(),
            description: "Digital ambient light sensor via I2C".into(),
            pins: vec![
                mp("VCC", "power", "3.3V"),
                mp("GND", "gnd", "Ground"),
                mp("SCL", "i2c", "I2C Clock"),
                mp("SDA", "i2c", "I2C Data"),
            ],
        },
        ModuleInfo {
            id: "photoresistor".into(), name: "Photoresistor (LDR)".into(),
            category: "Light".into(),
            voltage: "3.3-5V".into(),
            description: "Analog light-dependent resistor".into(),
            pins: vec![
                mp("VCC", "power", "3.3-5V"),
                mp("AO", "analog", "Analog output"),
                mp("GND", "gnd", "Ground"),
            ],
        },

        // ── Distance ──
        ModuleInfo {
            id: "hcsr04".into(), name: "HC-SR04".into(),
            category: "Distance".into(),
            voltage: "5V".into(),
            description: "Ultrasonic distance sensor (2-400cm)".into(),
            pins: vec![
                mp("VCC", "power", "5V"),
                mp("TRIG", "digital", "Trigger input"),
                mp("ECHO", "digital", "Echo output (3.3V boards need divider)"),
                mp("GND", "gnd", "Ground"),
            ],
        },
        ModuleInfo {
            id: "vl53l0x".into(), name: "VL53L0X".into(),
            category: "Distance".into(),
            voltage: "3.3-5V".into(),
            description: "ToF laser distance sensor via I2C (30-1000mm)".into(),
            pins: vec![
                mp("VCC", "power", "3.3-5V"),
                mp("GND", "gnd", "Ground"),
                mp("SCL", "i2c", "I2C Clock"),
                mp("SDA", "i2c", "I2C Data"),
            ],
        },

        // ── Display ──
        ModuleInfo {
            id: "ssd1306".into(), name: "SSD1306 OLED 0.96\"".into(),
            category: "Display".into(),
            voltage: "3.3-5V".into(),
            description: "128x64 OLED display via I2C (addr 0x3C)".into(),
            pins: vec![
                mp("VCC", "power", "3.3-5V"),
                mp("GND", "gnd", "Ground"),
                mp("SCL", "i2c", "I2C Clock"),
                mp("SDA", "i2c", "I2C Data"),
            ],
        },
        ModuleInfo {
            id: "lcd1602-i2c".into(), name: "LCD 1602 I2C".into(),
            category: "Display".into(),
            voltage: "5V".into(),
            description: "16x2 character LCD with I2C backpack".into(),
            pins: vec![
                mp("VCC", "power", "5V"),
                mp("GND", "gnd", "Ground"),
                mp("SCL", "i2c", "I2C Clock"),
                mp("SDA", "i2c", "I2C Data"),
            ],
        },
        ModuleInfo {
            id: "st7735".into(), name: "ST7735 TFT 1.8\"".into(),
            category: "Display".into(),
            voltage: "3.3V".into(),
            description: "128x160 color TFT via SPI".into(),
            pins: vec![
                mp("VCC", "power", "3.3V"),
                mp("GND", "gnd", "Ground"),
                mp("SCK", "spi", "SPI Clock"),
                mp("MOSI", "spi", "SPI Data In"),
                mp("CS", "spi", "Chip Select"),
                mp("DC", "digital", "Data/Command"),
                mp("RST", "digital", "Reset"),
                mp("BL", "digital", "Backlight"),
            ],
        },

        // ── Communication ──
        ModuleInfo {
            id: "nrf24l01".into(), name: "NRF24L01".into(),
            category: "Communication".into(),
            voltage: "3.3V".into(),
            description: "2.4GHz wireless transceiver via SPI".into(),
            pins: vec![
                mp("VCC", "power", "3.3V only!"),
                mp("GND", "gnd", "Ground"),
                mp("CE", "digital", "Chip Enable"),
                mp("CSN", "spi", "SPI Chip Select"),
                mp("SCK", "spi", "SPI Clock"),
                mp("MOSI", "spi", "SPI Data In"),
                mp("MISO", "spi", "SPI Data Out"),
                mp("IRQ", "digital", "Interrupt (optional)"),
            ],
        },
        ModuleInfo {
            id: "hc05".into(), name: "HC-05 Bluetooth".into(),
            category: "Communication".into(),
            voltage: "3.3-5V".into(),
            description: "Bluetooth SPP serial module".into(),
            pins: vec![
                mp("VCC", "power", "3.3-5V"),
                mp("GND", "gnd", "Ground"),
                mp("TX", "tx", "UART TX (connect to RX)"),
                mp("RX", "rx", "UART RX (connect to TX, 3.3V level!)"),
            ],
        },
        ModuleInfo {
            id: "gps-neo6m".into(), name: "GPS NEO-6M".into(),
            category: "Communication".into(),
            voltage: "3.3-5V".into(),
            description: "GPS receiver module with UART".into(),
            pins: vec![
                mp("VCC", "power", "3.3-5V"),
                mp("GND", "gnd", "Ground"),
                mp("TX", "tx", "UART TX"),
                mp("RX", "rx", "UART RX"),
            ],
        },

        // ── Relay / Actuator ──
        ModuleInfo {
            id: "relay-1ch".into(), name: "Relay Module 1-CH".into(),
            category: "Relay / Actuator".into(),
            voltage: "5V".into(),
            description: "Single-channel relay (active LOW)".into(),
            pins: vec![
                mp("VCC", "power", "5V"),
                mp("GND", "gnd", "Ground"),
                mp("IN", "digital", "Control input (active LOW)"),
            ],
        },
        ModuleInfo {
            id: "servo".into(), name: "Servo Motor (SG90)".into(),
            category: "Relay / Actuator".into(),
            voltage: "5V".into(),
            description: "Micro servo motor, PWM controlled".into(),
            pins: vec![
                mp("VCC", "power", "5V (separate supply recommended)"),
                mp("GND", "gnd", "Ground"),
                mp("SIG", "digital", "PWM signal"),
            ],
        },
        ModuleInfo {
            id: "l298n".into(), name: "L298N Motor Driver".into(),
            category: "Relay / Actuator".into(),
            voltage: "5-35V".into(),
            description: "Dual H-bridge DC motor driver".into(),
            pins: vec![
                mp("VCC", "power", "5V logic"),
                mp("GND", "gnd", "Ground"),
                mp("IN1", "digital", "Motor A direction 1"),
                mp("IN2", "digital", "Motor A direction 2"),
                mp("ENA", "digital", "Motor A enable (PWM)"),
                mp("IN3", "digital", "Motor B direction 1"),
                mp("IN4", "digital", "Motor B direction 2"),
                mp("ENB", "digital", "Motor B enable (PWM)"),
            ],
        },

        // ── LED ──
        ModuleInfo {
            id: "ws2812b".into(), name: "WS2812B NeoPixel Strip".into(),
            category: "LED".into(),
            voltage: "5V".into(),
            description: "Addressable RGB LED strip".into(),
            pins: vec![
                mp("VCC", "power", "5V"),
                mp("GND", "gnd", "Ground"),
                mp("DIN", "digital", "Data input"),
            ],
        },
        ModuleInfo {
            id: "rgb-led".into(), name: "RGB LED (Common Cathode)".into(),
            category: "LED".into(),
            voltage: "3.3-5V".into(),
            description: "Common cathode RGB LED".into(),
            pins: vec![
                mp("R", "digital", "Red (with resistor)"),
                mp("GND", "gnd", "Common cathode"),
                mp("G", "digital", "Green (with resistor)"),
                mp("B", "digital", "Blue (with resistor)"),
            ],
        },

        // ── Input ──
        ModuleInfo {
            id: "rotary-encoder".into(), name: "Rotary Encoder (KY-040)".into(),
            category: "Input".into(),
            voltage: "3.3-5V".into(),
            description: "Rotary encoder with push button".into(),
            pins: vec![
                mp("VCC", "power", "3.3-5V"),
                mp("GND", "gnd", "Ground"),
                mp("CLK", "digital", "Clock / A"),
                mp("DT", "digital", "Data / B"),
                mp("SW", "digital", "Switch (active LOW)"),
            ],
        },
        ModuleInfo {
            id: "potentiometer".into(), name: "Potentiometer".into(),
            category: "Input".into(),
            voltage: "3.3-5V".into(),
            description: "Analog rotary potentiometer".into(),
            pins: vec![
                mp("VCC", "power", "3.3-5V"),
                mp("SIG", "analog", "Wiper (analog output)"),
                mp("GND", "gnd", "Ground"),
            ],
        },
        ModuleInfo {
            id: "push-button".into(), name: "Push Button".into(),
            category: "Input".into(),
            voltage: "3.3-5V".into(),
            description: "Momentary push button".into(),
            pins: vec![
                mp("SIG", "digital", "Signal (needs pullup/pulldown)"),
                mp("GND", "gnd", "Ground"),
            ],
        },

        // ── Environmental / Gas ──
        ModuleInfo {
            id: "mq2".into(), name: "MQ-2 Gas Sensor".into(),
            category: "Environmental".into(),
            voltage: "5V".into(),
            description: "Combustible gas / smoke sensor".into(),
            pins: vec![
                mp("VCC", "power", "5V"),
                mp("GND", "gnd", "Ground"),
                mp("AO", "analog", "Analog output"),
                mp("DO", "digital", "Digital output (threshold)"),
            ],
        },
        ModuleInfo {
            id: "soil-moisture".into(), name: "Soil Moisture Sensor".into(),
            category: "Environmental".into(),
            voltage: "3.3-5V".into(),
            description: "Capacitive soil moisture sensor".into(),
            pins: vec![
                mp("VCC", "power", "3.3-5V"),
                mp("GND", "gnd", "Ground"),
                mp("AO", "analog", "Analog output"),
            ],
        },
        ModuleInfo {
            id: "pir".into(), name: "PIR Motion Sensor (HC-SR501)".into(),
            category: "Environmental".into(),
            voltage: "5V".into(),
            description: "Passive infrared motion detector".into(),
            pins: vec![
                mp("VCC", "power", "5V"),
                mp("OUT", "digital", "Digital output (HIGH on motion)"),
                mp("GND", "gnd", "Ground"),
            ],
        },

        // ── Audio ──
        ModuleInfo {
            id: "buzzer".into(), name: "Passive Buzzer".into(),
            category: "Audio".into(),
            voltage: "3.3-5V".into(),
            description: "Passive piezo buzzer (needs PWM tone)".into(),
            pins: vec![
                mp("SIG", "digital", "PWM signal"),
                mp("GND", "gnd", "Ground"),
            ],
        },
        ModuleInfo {
            id: "max9814".into(), name: "MAX9814 Microphone".into(),
            category: "Audio".into(),
            voltage: "3.3-5V".into(),
            description: "Electret mic with auto gain".into(),
            pins: vec![
                mp("VCC", "power", "3.3-5V"),
                mp("GND", "gnd", "Ground"),
                mp("OUT", "analog", "Analog audio output"),
            ],
        },

        // ── Power / Current ──
        ModuleInfo {
            id: "ina219".into(), name: "INA219".into(),
            category: "Power / Current".into(),
            voltage: "3.3-5V".into(),
            description: "I2C current & voltage monitor".into(),
            pins: vec![
                mp("VCC", "power", "3.3-5V"),
                mp("GND", "gnd", "Ground"),
                mp("SCL", "i2c", "I2C Clock"),
                mp("SDA", "i2c", "I2C Data"),
            ],
        },

        // ── Biometric ──
        ModuleInfo {
            id: "max30102".into(), name: "MAX30102".into(),
            category: "Biometric".into(),
            voltage: "3.3V".into(),
            description: "Pulse oximeter & heart rate sensor via I2C".into(),
            pins: vec![
                mp("VCC", "power", "3.3V"),
                mp("GND", "gnd", "Ground"),
                mp("SCL", "i2c", "I2C Clock"),
                mp("SDA", "i2c", "I2C Data"),
                mp("INT", "digital", "Interrupt output"),
            ],
        },

        // ── SD / Storage ──
        ModuleInfo {
            id: "sd-card".into(), name: "SD Card Module".into(),
            category: "Storage".into(),
            voltage: "3.3-5V".into(),
            description: "MicroSD card reader via SPI".into(),
            pins: vec![
                mp("VCC", "power", "3.3-5V"),
                mp("GND", "gnd", "Ground"),
                mp("CS", "spi", "Chip Select"),
                mp("SCK", "spi", "SPI Clock"),
                mp("MOSI", "spi", "SPI Data In"),
                mp("MISO", "spi", "SPI Data Out"),
            ],
        },

        // ── Camera ──
        ModuleInfo {
            id: "ov2640".into(), name: "OV2640 Camera".into(),
            category: "Camera".into(), voltage: "3.3V".into(),
            description: "2MP camera (typically on-board for ESP32-CAM)".into(),
            pins: vec![mp("VCC","power","3.3V"),mp("GND","gnd","Ground"),mp("SCL","i2c","SCCB Clock"),mp("SDA","i2c","SCCB Data")],
        },

        // ════════════════════════════════════════════════════════════
        //  NEW MODULES (113 additional)
        // ════════════════════════════════════════════════════════════

        // ── Temperature / Humidity (new) ──
        m("tmp36","TMP36","Temperature / Humidity","3.3-5V","Analog temperature sensor, no calibration needed",&[mp("VCC","power","3.3-5V"),mp("VOUT","analog","10mV/°C output"),mp("GND","gnd","Ground")]),
        m("lm35","LM35","Temperature / Humidity","4-30V","Analog temperature sensor, 10mV/°C linear output",&[mp("VCC","power","4-30V"),mp("VOUT","analog","10mV/°C output"),mp("GND","gnd","Ground")]),
        m("aht20","AHT20","Temperature / Humidity","3.3V","High-precision I2C temp & humidity sensor (0x38)",&[mp("VCC","power","3.3V"),mp("GND","gnd","Ground"),mp("SCL","i2c","I2C Clock"),mp("SDA","i2c","I2C Data")]),
        m("hdc1080","HDC1080","Temperature / Humidity","3.3V","Low-power I2C temp & humidity, ±2% RH accuracy",&[mp("VCC","power","3.3V"),mp("GND","gnd","Ground"),mp("SCL","i2c","I2C Clock"),mp("SDA","i2c","I2C Data")]),
        m("mcp9808","MCP9808","Temperature / Humidity","3.3V","±0.5°C I2C temperature sensor with alert pin",&[mp("VCC","power","3.3V"),mp("GND","gnd","Ground"),mp("SCL","i2c","I2C Clock"),mp("SDA","i2c","I2C Data"),mp("ALERT","digital","Alert output")]),

        // ── Motion / IMU (new) ──
        m("bmi160","BMI160","Motion / IMU","3.3V","Low-power 6-axis IMU via I2C/SPI",&[mp("VCC","power","3.3V"),mp("GND","gnd","Ground"),mp("SCL","i2c","I2C Clock"),mp("SDA","i2c","I2C Data"),mp("CS","spi","SPI CS"),mp("INT1","digital","Interrupt 1"),mp("INT2","digital","Interrupt 2")]),
        m("lsm6ds3","LSM6DS3","Motion / IMU","3.3V","6-axis IMU with FIFO via I2C/SPI",&[mp("VCC","power","3.3V"),mp("GND","gnd","Ground"),mp("SCL","i2c","I2C Clock"),mp("SDA","i2c","I2C Data"),mp("CS","spi","SPI CS"),mp("INT1","digital","Interrupt 1"),mp("INT2","digital","Interrupt 2")]),
        m("bno055","BNO055","Motion / IMU","3.3V","9-axis absolute orientation IMU with sensor fusion via I2C",&[mp("VCC","power","3.3V"),mp("GND","gnd","Ground"),mp("SCL","i2c","I2C Clock"),mp("SDA","i2c","I2C Data"),mp("INT","digital","Interrupt"),mp("RST","digital","Reset")]),
        m("icm20948","ICM-20948","Motion / IMU","3.3V","9-axis IMU (accel+gyro+mag) via I2C/SPI",&[mp("VCC","power","3.3V"),mp("GND","gnd","Ground"),mp("SCL","i2c","I2C Clock"),mp("SDA","i2c","I2C Data"),mp("CS","spi","SPI CS"),mp("INT","digital","Interrupt")]),

        // ── Pressure ──
        m("ms5611","MS5611","Pressure","3.3V","High-resolution barometric pressure via I2C/SPI",&[mp("VCC","power","3.3V"),mp("GND","gnd","Ground"),mp("SCL","i2c","I2C Clock"),mp("SDA","i2c","I2C Data"),mp("CS","spi","SPI CS")]),
        m("lps22hb","LPS22HB","Pressure","3.3V","260-1260 hPa pressure sensor via I2C/SPI",&[mp("VCC","power","3.3V"),mp("GND","gnd","Ground"),mp("SCL","i2c","I2C Clock"),mp("SDA","i2c","I2C Data"),mp("CS","spi","SPI CS"),mp("INT","digital","Data-ready")]),

        // ── Magnetometer ──
        m("qmc5883l","QMC5883L","Magnetometer","3.3V","3-axis magnetometer/compass via I2C (0x0D)",&[mp("VCC","power","3.3V"),mp("GND","gnd","Ground"),mp("SCL","i2c","I2C Clock"),mp("SDA","i2c","I2C Data"),mp("DRDY","digital","Data ready")]),
        m("hmc5883l","HMC5883L","Magnetometer","3.3V","3-axis digital compass via I2C (0x1E)",&[mp("VCC","power","3.3V"),mp("GND","gnd","Ground"),mp("SCL","i2c","I2C Clock"),mp("SDA","i2c","I2C Data"),mp("DRDY","digital","Data ready")]),
        m("lis3mdl","LIS3MDL","Magnetometer","3.3V","Ultra-low-power 3-axis magnetometer via I2C/SPI",&[mp("VCC","power","3.3V"),mp("GND","gnd","Ground"),mp("SCL","i2c","I2C Clock"),mp("SDA","i2c","I2C Data"),mp("CS","spi","SPI CS"),mp("INT","digital","Interrupt"),mp("DRDY","digital","Data ready")]),

        // ── Color / Light (new) ──
        m("tcs34725","TCS34725","Color / Light","3.3V","RGB color sensor with IR filter via I2C (0x29)",&[mp("VCC","power","3.3V"),mp("GND","gnd","Ground"),mp("SCL","i2c","I2C Clock"),mp("SDA","i2c","I2C Data"),mp("INT","digital","Threshold alert"),mp("LED","digital","White LED control")]),
        m("apds9960","APDS-9960","Color / Light","3.3V","RGB, proximity, light and gesture sensor via I2C",&[mp("VCC","power","3.3V"),mp("GND","gnd","Ground"),mp("SCL","i2c","I2C Clock"),mp("SDA","i2c","I2C Data"),mp("INT","digital","Interrupt")]),
        m("veml6070","VEML6070","Color / Light","3.3V","UV-A light sensor via I2C",&[mp("VCC","power","3.3V"),mp("GND","gnd","Ground"),mp("SCL","i2c","I2C Clock"),mp("SDA","i2c","I2C Data")]),
        m("veml6075","VEML6075","Color / Light","3.3V","UVA/UVB sensor, calculates UV Index via I2C",&[mp("VCC","power","3.3V"),mp("GND","gnd","Ground"),mp("SCL","i2c","I2C Clock"),mp("SDA","i2c","I2C Data")]),
        m("ml8511","ML8511","Color / Light","3.3V","Analog UV intensity sensor (280-390nm)",&[mp("VCC","power","3.3V"),mp("GND","gnd","Ground"),mp("OUT","analog","UV intensity"),mp("EN","digital","Enable")]),

        // ── Distance (new) ──
        m("gp2y0a21","GP2Y0A21","Distance","5V","IR analog distance sensor (10-80cm)",&[mp("VCC","power","5V"),mp("GND","gnd","Ground"),mp("VOUT","analog","Distance voltage")]),
        m("rcwl0516","RCWL-0516","Distance","4-28V","Microwave Doppler radar motion sensor, 5-7m",&[mp("VIN","power","4-28V"),mp("GND","gnd","Ground"),mp("OUT","digital","HIGH on motion"),mp("3V3","power","3.3V output")]),
        m("jsn-sr04t","JSN-SR04T","Distance","5V","Waterproof ultrasonic distance sensor (20-450cm)",&[mp("VCC","power","5V"),mp("GND","gnd","Ground"),mp("TRIG","digital","Trigger"),mp("ECHO","digital","Echo")]),
        m("vl53l1x","VL53L1X","Distance","3.3V","Long-range ToF distance sensor up to 4m via I2C",&[mp("VCC","power","3.3V"),mp("GND","gnd","Ground"),mp("SCL","i2c","I2C Clock"),mp("SDA","i2c","I2C Data"),mp("INT","digital","Interrupt"),mp("XSHUT","digital","Shutdown")]),

        // ── Display (new) ──
        m("st7789","ST7789 TFT","Display","3.3V","240x240 color TFT via SPI",&[mp("VCC","power","3.3V"),mp("GND","gnd","Ground"),mp("SCK","spi","SPI Clock"),mp("MOSI","spi","SPI Data"),mp("CS","spi","Chip Select"),mp("DC","digital","Data/Command"),mp("RST","digital","Reset")]),
        m("ili9341","ILI9341 TFT","Display","3.3V","240x320 color TFT via SPI with touch support",&[mp("VCC","power","3.3V"),mp("GND","gnd","Ground"),mp("SCK","spi","SPI Clock"),mp("MOSI","spi","SPI Data In"),mp("MISO","spi","SPI Data Out"),mp("CS","spi","TFT CS"),mp("DC","digital","Data/Command"),mp("RST","digital","Reset"),mp("T_CS","spi","Touch CS"),mp("T_IRQ","digital","Touch interrupt")]),
        m("max7219","MAX7219 LED Matrix","Display","5V","SPI-controlled 8x8 LED matrix driver",&[mp("VCC","power","5V"),mp("GND","gnd","Ground"),mp("DIN","spi","SPI Data"),mp("CS","spi","Chip Select"),mp("CLK","spi","SPI Clock")]),
        m("tm1637","TM1637 7-Segment","Display","3.3-5V","4-digit 7-segment display, 2-wire interface",&[mp("VCC","power","3.3-5V"),mp("GND","gnd","Ground"),mp("CLK","digital","Clock"),mp("DIO","digital","Data I/O")]),
        m("epaper-29","E-Paper 2.9\"","Display","3.3V","296x128 e-ink display via SPI, ultra-low power hold",&[mp("VCC","power","3.3V"),mp("GND","gnd","Ground"),mp("SCK","spi","SPI Clock"),mp("MOSI","spi","SPI Data"),mp("CS","spi","Chip Select"),mp("DC","digital","Data/Command"),mp("RST","digital","Reset"),mp("BUSY","digital","Busy indicator")]),
        m("lcd2004-i2c","LCD 2004 I2C","Display","5V","20x4 character LCD with I2C backpack",&[mp("VCC","power","5V"),mp("GND","gnd","Ground"),mp("SCL","i2c","I2C Clock"),mp("SDA","i2c","I2C Data")]),

        // ── Motor Drivers ──
        m("drv8825","DRV8825 Stepper Driver","Motor Driver","8.2-45V","Microstepping stepper driver, up to 2.5A/phase",&[mp("VMOT","power","8.2-45V motor"),mp("GND","gnd","Ground"),mp("SLP","digital","Sleep"),mp("RST","digital","Reset"),mp("STEP","digital","Step pulse"),mp("DIR","digital","Direction"),mp("EN","digital","Enable"),mp("M0","digital","Microstep 0"),mp("M1","digital","Microstep 1"),mp("M2","digital","Microstep 2")]),
        m("a4988","A4988 Stepper Driver","Motor Driver","8-35V","Microstepping stepper driver, up to 2A/phase",&[mp("VMOT","power","8-35V motor"),mp("GND","gnd","Ground"),mp("SLP","digital","Sleep"),mp("RST","digital","Reset"),mp("STEP","digital","Step pulse"),mp("DIR","digital","Direction"),mp("EN","digital","Enable"),mp("MS1","digital","Microstep 1"),mp("MS2","digital","Microstep 2"),mp("MS3","digital","Microstep 3")]),
        m("tb6612","TB6612FNG","Motor Driver","4.5-13.5V","Dual H-bridge motor driver, 1.2A/ch",&[mp("VCC","power","3.3-5V logic"),mp("VM","power","4.5-13.5V motor"),mp("GND","gnd","Ground"),mp("AIN1","digital","Motor A in 1"),mp("AIN2","digital","Motor A in 2"),mp("PWMA","digital","Motor A PWM"),mp("BIN1","digital","Motor B in 1"),mp("BIN2","digital","Motor B in 2"),mp("PWMB","digital","Motor B PWM"),mp("STBY","digital","Standby")]),
        m("uln2003","ULN2003 Stepper Board","Motor Driver","5V","Darlington array for 28BYJ-48 stepper",&[mp("VCC","power","5V"),mp("GND","gnd","Ground"),mp("IN1","digital","Coil 1"),mp("IN2","digital","Coil 2"),mp("IN3","digital","Coil 3"),mp("IN4","digital","Coil 4")]),

        // ── Motors ──
        m("28byj48","28BYJ-48 Stepper","Motor","5V","5V unipolar 4-phase stepper (use with ULN2003)",&[mp("BLUE","digital","Coil 1"),mp("PINK","digital","Coil 2"),mp("YELLOW","digital","Coil 3"),mp("ORANGE","digital","Coil 4"),mp("RED","power","5V common")]),
        m("dc-motor","DC Motor (Generic)","Motor","3-12V","Brushed DC motor, requires H-bridge driver",&[mp("M+","power","Motor +"),mp("M-","gnd","Motor -")]),

        // ── Relay (new) ──
        m("relay-2ch","Relay Module 2-CH","Relay / Actuator","5V","Dual-channel relay (active LOW)",&[mp("VCC","power","5V"),mp("GND","gnd","Ground"),mp("IN1","digital","Channel 1"),mp("IN2","digital","Channel 2")]),
        m("relay-4ch","Relay Module 4-CH","Relay / Actuator","5V","Quad-channel relay (active LOW)",&[mp("VCC","power","5V"),mp("GND","gnd","Ground"),mp("IN1","digital","Channel 1"),mp("IN2","digital","Channel 2"),mp("IN3","digital","Channel 3"),mp("IN4","digital","Channel 4")]),
        m("ssr-40da","SSR-40DA Solid State Relay","Relay / Actuator","3-32V","40A solid-state relay, DC to AC",&[mp("DC+","digital","Control +"),mp("DC-","gnd","Control -")]),

        // ── LED (new) ──
        m("sk6812","SK6812 RGBW Strip","LED","5V","Addressable RGBW LED strip, NeoPixel-compatible",&[mp("VCC","power","5V"),mp("GND","gnd","Ground"),mp("DIN","digital","Data input")]),
        m("apa102","APA102 DotStar Strip","LED","5V","Addressable RGB LED strip with SPI interface",&[mp("VCC","power","5V"),mp("GND","gnd","Ground"),mp("DAT","spi","Data"),mp("CLK","spi","Clock")]),
        m("single-led","Single LED","LED","3.3-5V","Generic single-color LED",&[mp("A","digital","Anode (with resistor)"),mp("K","gnd","Cathode")]),

        // ── Touch / Input ──
        m("ttp223","TTP223 Touch Sensor","Touch / Input","2.0-5.5V","Single-channel capacitive touch switch",&[mp("VCC","power","2.0-5.5V"),mp("GND","gnd","Ground"),mp("SIG","digital","HIGH when touched")]),
        m("mpr121","MPR121 Touch Controller","Touch / Input","3.3V","12-channel capacitive touch via I2C",&[mp("VCC","power","3.3V"),mp("GND","gnd","Ground"),mp("SCL","i2c","I2C Clock"),mp("SDA","i2c","I2C Data"),mp("IRQ","digital","Interrupt")]),

        // ── Input (new) ──
        m("joystick","Joystick Module (KY-023)","Input","3.3-5V","Dual-axis analog joystick with push button",&[mp("VCC","power","3.3-5V"),mp("GND","gnd","Ground"),mp("VRX","analog","X-axis"),mp("VRY","analog","Y-axis"),mp("SW","digital","Push button")]),
        m("keypad-4x4","4x4 Matrix Keypad","Input","3.3-5V","16-key membrane keypad",&[mp("R1","digital","Row 1"),mp("R2","digital","Row 2"),mp("R3","digital","Row 3"),mp("R4","digital","Row 4"),mp("C1","digital","Col 1"),mp("C2","digital","Col 2"),mp("C3","digital","Col 3"),mp("C4","digital","Col 4")]),
        m("keypad-4x3","4x3 Matrix Keypad","Input","3.3-5V","12-key membrane keypad (0-9,*,#)",&[mp("R1","digital","Row 1"),mp("R2","digital","Row 2"),mp("R3","digital","Row 3"),mp("R4","digital","Row 4"),mp("C1","digital","Col 1"),mp("C2","digital","Col 2"),mp("C3","digital","Col 3")]),
        m("tilt-switch","Tilt Switch (KY-020)","Input","3.3-5V","Ball tilt switch module",&[mp("VCC","power","3.3-5V"),mp("GND","gnd","Ground"),mp("SIG","digital","HIGH when tilted")]),
        m("hall-effect","Hall Effect Sensor (KY-003)","Input","3.3-5V","Digital magnetic field switch",&[mp("VCC","power","3.3-5V"),mp("GND","gnd","Ground"),mp("SIG","digital","LOW when magnet present")]),
        m("reed-switch","Reed Switch Module","Input","3.3-5V","Magnetically actuated switch for doors/windows",&[mp("VCC","power","3.3-5V"),mp("GND","gnd","Ground"),mp("SIG","digital","LOW when magnet present")]),
        m("vibration-sw420","SW-420 Vibration Sensor","Input","3.3-5V","Vibration sensor with adjustable threshold",&[mp("VCC","power","3.3-5V"),mp("GND","gnd","Ground"),mp("DO","digital","HIGH on vibration")]),

        // ── Weight / Force ──
        m("hx711","HX711 Load Cell Amp","Weight / Force","3.3-5V","24-bit ADC amplifier for load cells",&[mp("VCC","power","3.3-5V"),mp("GND","gnd","Ground"),mp("DT","digital","Data out"),mp("SCK","digital","Clock")]),
        m("fsr402","FSR402 Force Sensor","Weight / Force","3.3-5V","Force-sensitive resistor (1-100N)",&[mp("SIG","analog","Analog output"),mp("GND","gnd","Ground")]),

        // ── Power / Current (new) ──
        m("acs712-5a","ACS712 5A Current Sensor","Power / Current","5V","Hall-effect current sensor, 5A range",&[mp("VCC","power","5V"),mp("GND","gnd","Ground"),mp("OUT","analog","Analog output (2.5V=0A)")]),
        m("acs712-20a","ACS712 20A Current Sensor","Power / Current","5V","Hall-effect current sensor, 20A range",&[mp("VCC","power","5V"),mp("GND","gnd","Ground"),mp("OUT","analog","Analog output (2.5V=0A)")]),
        m("ina226","INA226","Power / Current","3.3V","I2C high-side current, voltage & power monitor",&[mp("VCC","power","3.3V"),mp("GND","gnd","Ground"),mp("SCL","i2c","I2C Clock"),mp("SDA","i2c","I2C Data"),mp("ALERT","digital","Alert output")]),
        m("voltage-divider","Voltage Divider Module","Power / Current","25V max","Resistive divider for reading up to 25V on ADC",&[mp("VIN","analog","Voltage input"),mp("GND","gnd","Ground"),mp("VOUT","analog","Scaled output")]),
        m("buck-mp1584","MP1584 Buck Converter","Power / Current","4.5-28V","Adjustable step-down regulator, 3A",&[mp("VIN","power","4.5-28V"),mp("GND","gnd","Ground"),mp("VOUT","power","Regulated output")]),
        m("boost-mt3608","MT3608 Boost Converter","Power / Current","2-24V","Adjustable step-up regulator, 2A",&[mp("VIN","power","2-24V"),mp("GND","gnd","Ground"),mp("VOUT","power","Boosted output")]),
        m("tp4056","TP4056 LiPo Charger","Power / Current","5V","Single-cell Li-Ion/LiPo charger with protection",&[mp("VIN","power","5V USB"),mp("GND","gnd","Ground"),mp("BAT+","power","Battery +"),mp("BAT-","gnd","Battery -"),mp("OUT+","power","Protected output +"),mp("OUT-","gnd","Protected output -")]),

        // ── RFID ──
        m("rc522","RC522 RFID Reader","RFID","3.3V","13.56MHz MIFARE RFID reader/writer via SPI",&[mp("VCC","power","3.3V"),mp("GND","gnd","Ground"),mp("SCK","spi","SPI Clock"),mp("MOSI","spi","SPI Data In"),mp("MISO","spi","SPI Data Out"),mp("CS","spi","Chip Select"),mp("RST","digital","Reset")]),
        m("pn532","PN532 NFC/RFID","RFID","3.3V","13.56MHz NFC/RFID module, I2C/SPI/UART",&[mp("VCC","power","3.3V"),mp("GND","gnd","Ground"),mp("SCL","i2c","I2C Clock"),mp("SDA","i2c","I2C Data"),mp("IRQ","digital","Interrupt"),mp("RST","digital","Reset")]),

        // ── IR ──
        m("tsop4838","TSOP4838 IR Receiver","IR","3.3-5V","38kHz IR receiver for remote control",&[mp("VCC","power","3.3-5V"),mp("GND","gnd","Ground"),mp("OUT","digital","Demodulated output")]),
        m("ir-transmitter","IR Transmitter (KY-005)","IR","3.3-5V","940nm IR LED for sending remote signals",&[mp("VCC","power","3.3-5V"),mp("GND","gnd","Ground"),mp("SIG","digital","IR LED drive")]),
        m("tcrt5000","TCRT5000 IR Reflective","IR","3.3-5V","IR line follower / object detection sensor",&[mp("VCC","power","3.3-5V"),mp("GND","gnd","Ground"),mp("AO","analog","Analog output"),mp("DO","digital","Digital threshold")]),

        // ── Water / Liquid ──
        m("water-flow-yfs201","YF-S201 Water Flow","Water / Liquid","5V","Hall-effect water flow sensor, 1-30 L/min",&[mp("VCC","power","5V"),mp("GND","gnd","Ground"),mp("OUT","digital","Pulse output")]),
        m("rain-sensor","Rain / Water Sensor","Water / Liquid","3.3-5V","Resistive rain and water detection",&[mp("VCC","power","3.3-5V"),mp("GND","gnd","Ground"),mp("AO","analog","Analog output"),mp("DO","digital","Digital threshold")]),
        m("water-level","Water Level Sensor","Water / Liquid","3.3-5V","Resistive water level detection for tanks",&[mp("VCC","power","3.3-5V"),mp("GND","gnd","Ground"),mp("SIG","analog","Analog output")]),

        // ── Audio (new) ──
        m("inmp441","INMP441 I2S Mic","Audio","3.3V","Omnidirectional I2S MEMS digital microphone",&[mp("VCC","power","3.3V"),mp("GND","gnd","Ground"),mp("WS","digital","I2S Word Select"),mp("SCK","digital","I2S Bit Clock"),mp("SD","digital","I2S Data"),mp("L/R","digital","Channel select")]),
        m("max98357","MAX98357A I2S Amp","Audio","3.3V","I2S mono 3.2W class-D amplifier for speakers",&[mp("VCC","power","3.3-5V"),mp("GND","gnd","Ground"),mp("LRC","digital","I2S Word Select"),mp("BCLK","digital","I2S Bit Clock"),mp("DIN","digital","I2S Data"),mp("GAIN","digital","Gain select"),mp("SD","digital","Shutdown")]),
        m("dfplayer","DFPlayer Mini","Audio","3.3-5V","MP3/WAV player with microSD and UART control",&[mp("VCC","power","3.3-5V"),mp("GND","gnd","Ground"),mp("TX","tx","UART TX"),mp("RX","rx","UART RX"),mp("BUSY","digital","LOW when playing")]),
        m("sound-ky037","KY-037 Sound Sensor","Audio","3.3-5V","Electret mic with analog and threshold output",&[mp("VCC","power","3.3-5V"),mp("GND","gnd","Ground"),mp("AO","analog","Analog audio"),mp("DO","digital","Sound threshold")]),

        // ── RTC ──
        m("ds3231","DS3231 RTC","RTC","3.3-5V","Accurate I2C real-time clock with TCXO and battery backup",&[mp("VCC","power","3.3-5V"),mp("GND","gnd","Ground"),mp("SCL","i2c","I2C Clock"),mp("SDA","i2c","I2C Data"),mp("SQW","digital","Square wave / interrupt"),mp("32K","digital","32kHz output")]),
        m("ds1307","DS1307 RTC","RTC","5V","I2C real-time clock with 56-byte NV RAM",&[mp("VCC","power","5V"),mp("GND","gnd","Ground"),mp("SCL","i2c","I2C Clock"),mp("SDA","i2c","I2C Data"),mp("SQW","digital","Square wave")]),

        // ── Storage (new) ──
        m("at24c256","AT24C256 EEPROM","Storage","3.3-5V","256Kbit (32KB) I2C EEPROM",&[mp("VCC","power","3.3-5V"),mp("GND","gnd","Ground"),mp("SCL","i2c","I2C Clock"),mp("SDA","i2c","I2C Data"),mp("WP","digital","Write protect")]),

        // ── DAC / ADC ──
        m("mcp4725","MCP4725 DAC","DAC","3.3-5V","12-bit single-channel I2C DAC with EEPROM",&[mp("VCC","power","3.3-5V"),mp("GND","gnd","Ground"),mp("SCL","i2c","I2C Clock"),mp("SDA","i2c","I2C Data"),mp("VOUT","analog","DAC output")]),
        m("ads1115","ADS1115 16-bit ADC","ADC","3.3-5V","4-channel 16-bit I2C ADC with PGA",&[mp("VCC","power","3.3-5V"),mp("GND","gnd","Ground"),mp("SCL","i2c","I2C Clock"),mp("SDA","i2c","I2C Data"),mp("ALRT","digital","Alert output"),mp("A0","analog","Input 0"),mp("A1","analog","Input 1"),mp("A2","analog","Input 2"),mp("A3","analog","Input 3")]),
        m("mcp3008","MCP3008 8-CH ADC","ADC","3.3-5V","8-channel 10-bit SPI ADC",&[mp("VCC","power","3.3-5V"),mp("GND","gnd","Ground"),mp("CS","spi","Chip Select"),mp("CLK","spi","SPI Clock"),mp("MOSI","spi","SPI Data In"),mp("MISO","spi","SPI Data Out")]),

        // ── Interface / Expansion ──
        m("level-shifter-4ch","4-CH Level Shifter","Interface","1.8-5V","Bidirectional 4-channel voltage level translator",&[mp("VCCA","power","Low voltage side"),mp("VCCB","power","High voltage side"),mp("GND","gnd","Ground"),mp("A1","digital","Low-side 1"),mp("A2","digital","Low-side 2"),mp("A3","digital","Low-side 3"),mp("A4","digital","Low-side 4"),mp("B1","digital","High-side 1"),mp("B2","digital","High-side 2"),mp("B3","digital","High-side 3"),mp("B4","digital","High-side 4")]),
        m("cd74hc4067","CD74HC4067 16-CH Mux","Interface","3.3-5V","16-channel analog/digital multiplexer",&[mp("VCC","power","3.3-5V"),mp("GND","gnd","Ground"),mp("SIG","analog","Common I/O"),mp("EN","digital","Enable"),mp("S0","digital","Select 0"),mp("S1","digital","Select 1"),mp("S2","digital","Select 2"),mp("S3","digital","Select 3")]),
        m("74hc595","74HC595 Shift Register","Interface","3.3-5V","8-bit serial-in, parallel-out GPIO expansion",&[mp("VCC","power","3.3-5V"),mp("GND","gnd","Ground"),mp("DS","spi","Serial data"),mp("SH_CP","spi","Shift clock"),mp("ST_CP","spi","Latch clock"),mp("MR","digital","Master reset"),mp("OE","digital","Output enable")]),
        m("pca9685","PCA9685 PWM Driver","Interface","3.3-5V","16-channel 12-bit I2C PWM/servo driver",&[mp("VCC","power","3.3-5V"),mp("GND","gnd","Ground"),mp("SCL","i2c","I2C Clock"),mp("SDA","i2c","I2C Data"),mp("OE","digital","Output enable"),mp("V+","power","Servo power")]),
        m("mcp23017","MCP23017 GPIO Expander","Interface","3.3-5V","16-bit I2C GPIO expander, 8 addresses",&[mp("VCC","power","3.3-5V"),mp("GND","gnd","Ground"),mp("SCL","i2c","I2C Clock"),mp("SDA","i2c","I2C Data"),mp("INTA","digital","Port A interrupt"),mp("INTB","digital","Port B interrupt")]),
        m("opto-pc817","PC817 Optocoupler","Interface","3.3-5V","Single-channel optocoupler for isolation",&[mp("VCC","power","Input side"),mp("GND","gnd","Ground"),mp("IN","digital","Control input"),mp("OUT","digital","Isolated output")]),

        // ── GPS (new) ──
        m("neo-m8n","NEO-M8N GPS","GPS","3.3V","u-blox M8 GPS with compass via UART/I2C",&[mp("VCC","power","3.3V"),mp("GND","gnd","Ground"),mp("TX","tx","UART TX"),mp("RX","rx","UART RX"),mp("PPS","digital","Pulse-per-second")]),
        m("bn-880","BN-880 GPS + Compass","GPS","3.3-5V","GPS (NEO-M8N) + compass module",&[mp("VCC","power","3.3-5V"),mp("GND","gnd","Ground"),mp("TX","tx","GPS TX"),mp("RX","rx","GPS RX"),mp("SCL","i2c","Compass SCL"),mp("SDA","i2c","Compass SDA")]),

        // ── LoRa ──
        m("sx1276","SX1276 LoRa","LoRa","3.3V","Long-range 868/915MHz LoRa transceiver via SPI",&[mp("VCC","power","3.3V"),mp("GND","gnd","Ground"),mp("SCK","spi","SPI Clock"),mp("MOSI","spi","SPI Data In"),mp("MISO","spi","SPI Data Out"),mp("CS","spi","Chip Select"),mp("RST","digital","Reset"),mp("DIO0","digital","IRQ")]),
        m("rfm95w","RFM95W LoRa","LoRa","3.3V","HopeRF 868/915MHz LoRa module, +20dBm",&[mp("VCC","power","3.3V"),mp("GND","gnd","Ground"),mp("SCK","spi","SPI Clock"),mp("MOSI","spi","SPI Data In"),mp("MISO","spi","SPI Data Out"),mp("NSS","spi","Chip Select"),mp("RST","digital","Reset"),mp("DIO0","digital","Interrupt")]),

        // ── Ethernet ──
        m("w5500","W5500 Ethernet","Ethernet","3.3V","Hardwired TCP/IP SPI Ethernet with MAC/PHY",&[mp("VCC","power","3.3V"),mp("GND","gnd","Ground"),mp("SCK","spi","SPI Clock"),mp("MOSI","spi","SPI Data In"),mp("MISO","spi","SPI Data Out"),mp("CS","spi","Chip Select"),mp("INT","digital","Interrupt"),mp("RST","digital","Reset")]),
        m("enc28j60","ENC28J60 Ethernet","Ethernet","3.3V","SPI Ethernet controller with 10BASE-T PHY",&[mp("VCC","power","3.3V"),mp("GND","gnd","Ground"),mp("SCK","spi","SPI Clock"),mp("MOSI","spi","SPI Data In"),mp("MISO","spi","SPI Data Out"),mp("CS","spi","Chip Select"),mp("INT","digital","Interrupt"),mp("RST","digital","Reset")]),

        // ── CAN Bus ──
        m("mcp2515","MCP2515 CAN Bus","CAN Bus","5V","SPI CAN controller with TJA1050 transceiver",&[mp("VCC","power","5V"),mp("GND","gnd","Ground"),mp("SCK","spi","SPI Clock"),mp("MOSI","spi","SPI Data In"),mp("MISO","spi","SPI Data Out"),mp("CS","spi","Chip Select"),mp("INT","digital","Interrupt")]),

        // ── Communication (new) ──
        m("hm10","HM-10 BLE Module","Communication","3.3V","Bluetooth 4.0 BLE UART module",&[mp("VCC","power","3.3V"),mp("GND","gnd","Ground"),mp("TX","tx","UART TX"),mp("RX","rx","UART RX"),mp("STATE","digital","Connection state")]),
        m("esp01","ESP-01 WiFi Module","Communication","3.3V","ESP8266 WiFi module with AT command UART",&[mp("VCC","power","3.3V"),mp("GND","gnd","Ground"),mp("TX","tx","UART TX"),mp("RX","rx","UART RX"),mp("CH_PD","power","Chip enable"),mp("GPIO0","digital","Boot / GPIO"),mp("GPIO2","digital","GPIO"),mp("RST","digital","Reset")]),

        // ── Camera (new) ──
        m("ov7670","OV7670 VGA Camera","Camera","3.3V","640x480 VGA camera with parallel data interface",&[mp("VCC","power","3.3V"),mp("GND","gnd","Ground"),mp("SIOC","i2c","SCCB Clock"),mp("SIOD","i2c","SCCB Data"),mp("XCLK","digital","External clock"),mp("PCLK","digital","Pixel clock"),mp("HREF","digital","H-reference"),mp("VSYNC","digital","V-sync")]),

        // ── Barcode / QR ──
        m("gm65","GM65 Barcode/QR Scanner","Barcode / QR","3.3-5V","1D/2D barcode and QR scanner with UART",&[mp("VCC","power","3.3-5V"),mp("GND","gnd","Ground"),mp("TX","tx","Barcode data"),mp("RX","rx","Commands"),mp("TRIG","digital","Hardware trigger")]),

        // ── Biometric (new) ──
        m("r307","R307 Fingerprint Sensor","Biometric","3.3-5V","Optical fingerprint reader with UART",&[mp("VCC","power","3.3-5V"),mp("GND","gnd","Ground"),mp("TX","tx","UART TX"),mp("RX","rx","UART RX"),mp("WAKEUP","digital","Finger detect")]),
        m("max30100","MAX30100","Biometric","3.3V","Pulse oximetry and heart-rate sensor via I2C",&[mp("VCC","power","3.3V"),mp("GND","gnd","Ground"),mp("SCL","i2c","I2C Clock"),mp("SDA","i2c","I2C Data"),mp("INT","digital","Interrupt")]),

        // ── Gas / Environmental (new) ──
        m("mq3","MQ-3 Alcohol Sensor","Environmental","5V","Alcohol / ethanol vapor sensor",&[mp("VCC","power","5V"),mp("GND","gnd","Ground"),mp("AO","analog","Analog output"),mp("DO","digital","Digital threshold")]),
        m("mq4","MQ-4 Natural Gas Sensor","Environmental","5V","Methane / natural gas sensor",&[mp("VCC","power","5V"),mp("GND","gnd","Ground"),mp("AO","analog","Analog output"),mp("DO","digital","Digital threshold")]),
        m("mq5","MQ-5 LPG / Gas Sensor","Environmental","5V","LPG, natural gas, coal gas sensor",&[mp("VCC","power","5V"),mp("GND","gnd","Ground"),mp("AO","analog","Analog output"),mp("DO","digital","Digital threshold")]),
        m("mq6","MQ-6 LPG Sensor","Environmental","5V","Butane / propane gas sensor",&[mp("VCC","power","5V"),mp("GND","gnd","Ground"),mp("AO","analog","Analog output"),mp("DO","digital","Digital threshold")]),
        m("mq7","MQ-7 CO Sensor","Environmental","5V","Carbon monoxide gas sensor",&[mp("VCC","power","5V"),mp("GND","gnd","Ground"),mp("AO","analog","Analog output"),mp("DO","digital","Digital threshold")]),
        m("mq8","MQ-8 Hydrogen Sensor","Environmental","5V","Hydrogen gas sensor",&[mp("VCC","power","5V"),mp("GND","gnd","Ground"),mp("AO","analog","Analog output"),mp("DO","digital","Digital threshold")]),
        m("mq9","MQ-9 CO / Combustible","Environmental","5V","Carbon monoxide + combustible gas sensor",&[mp("VCC","power","5V"),mp("GND","gnd","Ground"),mp("AO","analog","Analog output"),mp("DO","digital","Digital threshold")]),
        m("mq135","MQ-135 Air Quality","Environmental","5V","Ammonia, benzene, CO2-proxy air quality sensor",&[mp("VCC","power","5V"),mp("GND","gnd","Ground"),mp("AO","analog","Analog output"),mp("DO","digital","Digital threshold")]),
        m("ccs811","CCS811 Air Quality","Environmental","3.3V","I2C eCO2 and TVOC sensor for indoor air quality",&[mp("VCC","power","3.3V"),mp("GND","gnd","Ground"),mp("SCL","i2c","I2C Clock"),mp("SDA","i2c","I2C Data"),mp("INT","digital","Interrupt"),mp("WAKE","digital","Wake (pull LOW)")]),
        m("sgp30","SGP30","Environmental","3.3V","I2C TVOC and eCO2 multi-pixel gas sensor",&[mp("VCC","power","3.3V"),mp("GND","gnd","Ground"),mp("SCL","i2c","I2C Clock"),mp("SDA","i2c","I2C Data")]),
        m("bme680","BME680","Environmental","3.3V","Temp, humidity, pressure, VOC gas index via I2C/SPI",&[mp("VCC","power","3.3V"),mp("GND","gnd","Ground"),mp("SCL","i2c","I2C Clock"),mp("SDA","i2c","I2C Data"),mp("CS","spi","SPI CS")]),
        m("flame-sensor","Flame Sensor Module","Environmental","3.3-5V","IR flame detector (760-1100nm)",&[mp("VCC","power","3.3-5V"),mp("GND","gnd","Ground"),mp("AO","analog","Analog output"),mp("DO","digital","Digital threshold")]),

        // ── FPGA Peripherals ──
        ModuleInfo {
            id: "pmod-gpio".into(), name: "PMOD GPIO".into(),
            category: "FPGA Peripherals".into(),
            voltage: "3.3V".into(),
            description: "8-pin GPIO PMOD interface".into(),
            pins: vec![
                mp("P1", "fpga_io", "PMOD pin 1"),
                mp("P2", "fpga_io", "PMOD pin 2"),
                mp("P3", "fpga_io", "PMOD pin 3"),
                mp("P4", "fpga_io", "PMOD pin 4"),
                mp("VCC", "power", "3.3V"),
                mp("GND", "gnd", "Ground"),
                mp("P7", "fpga_io", "PMOD pin 7"),
                mp("P8", "fpga_io", "PMOD pin 8"),
                mp("P9", "fpga_io", "PMOD pin 9"),
                mp("P10", "fpga_io", "PMOD pin 10"),
                mp("VCC2", "power", "3.3V"),
                mp("GND2", "gnd", "Ground"),
            ],
        },
        ModuleInfo {
            id: "pmod-spi".into(), name: "PMOD SPI".into(),
            category: "FPGA Peripherals".into(),
            voltage: "3.3V".into(),
            description: "SPI interface PMOD module".into(),
            pins: vec![
                mp("CS", "fpga_io", "Chip select"),
                mp("MOSI", "fpga_io", "Master out / slave in"),
                mp("MISO", "fpga_io", "Master in / slave out"),
                mp("SCK", "fpga_io", "SPI clock"),
                mp("VCC", "power", "3.3V"),
                mp("GND", "gnd", "Ground"),
            ],
        },
        ModuleInfo {
            id: "pmod-i2c".into(), name: "PMOD I2C".into(),
            category: "FPGA Peripherals".into(),
            voltage: "3.3V".into(),
            description: "I2C interface PMOD module".into(),
            pins: vec![
                mp("SCL", "fpga_io", "I2C clock"),
                mp("SDA", "fpga_io", "I2C data"),
                mp("VCC", "power", "3.3V"),
                mp("GND", "gnd", "Ground"),
            ],
        },
        ModuleInfo {
            id: "pmod-oled".into(), name: "PMOD OLED".into(),
            category: "FPGA Peripherals".into(),
            voltage: "3.3V".into(),
            description: "128x32 OLED display PMOD (SPI)".into(),
            pins: vec![
                mp("CS", "fpga_io", "Chip select"),
                mp("MOSI", "fpga_io", "SPI data"),
                mp("SCK", "fpga_io", "SPI clock"),
                mp("DC", "fpga_io", "Data/command select"),
                mp("RES", "fpga_io", "Reset"),
                mp("VBAT", "fpga_io", "Battery power control"),
                mp("VDD", "power", "3.3V"),
                mp("GND", "gnd", "Ground"),
            ],
        },
        ModuleInfo {
            id: "pmod-dac".into(), name: "PMOD DAC".into(),
            category: "FPGA Peripherals".into(),
            voltage: "3.3V".into(),
            description: "Digital-to-analog converter PMOD (SPI)".into(),
            pins: vec![
                mp("CS", "fpga_io", "Chip select"),
                mp("DIN", "fpga_io", "SPI data in"),
                mp("SCK", "fpga_io", "SPI clock"),
                mp("LDAC", "fpga_io", "Latch DAC"),
                mp("VCC", "power", "3.3V"),
                mp("GND", "gnd", "Ground"),
            ],
        },
        ModuleInfo {
            id: "jtag-debugger".into(), name: "JTAG Debugger".into(),
            category: "FPGA Peripherals".into(),
            voltage: "3.3V".into(),
            description: "JTAG debug interface".into(),
            pins: vec![
                mp("TCK", "jtag", "JTAG clock"),
                mp("TMS", "jtag", "JTAG mode select"),
                mp("TDI", "jtag", "JTAG data in"),
                mp("TDO", "jtag", "JTAG data out"),
                mp("VCC", "power", "3.3V"),
                mp("GND", "gnd", "Ground"),
            ],
        },
        ModuleInfo {
            id: "ext-clock-osc".into(), name: "External Clock Oscillator".into(),
            category: "FPGA Peripherals".into(),
            voltage: "3.3V".into(),
            description: "External clock oscillator module".into(),
            pins: vec![
                mp("CLK_OUT", "fpga_clk", "Clock output"),
                mp("EN", "fpga_io", "Enable"),
                mp("VCC", "power", "3.3V"),
                mp("GND", "gnd", "Ground"),
            ],
        },
        ModuleInfo {
            id: "lvds-transceiver".into(), name: "LVDS Transceiver".into(),
            category: "FPGA Peripherals".into(),
            voltage: "3.3V".into(),
            description: "LVDS differential signaling transceiver".into(),
            pins: vec![
                mp("D+", "fpga_diff", "Differential positive"),
                mp("D-", "fpga_diff", "Differential negative"),
                mp("EN", "fpga_io", "Enable"),
                mp("DIR", "fpga_io", "Direction control"),
                mp("VCC", "power", "3.3V"),
                mp("GND", "gnd", "Ground"),
            ],
        },
    ]
}

// Helper for compact module definitions
fn m(id: &str, name: &str, cat: &str, volt: &str, desc: &str, pins: &[ModulePin]) -> ModuleInfo {
    ModuleInfo {
        id: id.into(), name: name.into(), category: cat.into(),
        voltage: volt.into(), description: desc.into(),
        pins: pins.to_vec(),
    }
}
