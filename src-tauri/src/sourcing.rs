use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct ComponentSource {
    pub component_id: String,
    pub component_name: String,
    pub category: String,
    pub suppliers: Vec<SupplierListing>,
}

#[derive(Debug, Clone, Serialize)]
pub struct SupplierListing {
    pub supplier: String,
    pub url: String,
    pub price_usd: Option<f64>,
    pub in_stock: bool,
    pub part_number: Option<String>,
}

/// Build sourcing info for a list of component IDs
#[tauri::command]
pub fn source_components(component_ids: Vec<String>) -> Vec<ComponentSource> {
    component_ids
        .iter()
        .filter_map(|id| get_sourcing_data(id))
        .collect()
}

fn get_sourcing_data(id: &str) -> Option<ComponentSource> {
    let (name, category, suppliers) = match id {
        // ── Boards ──
        "esp32-devkit-v1" => ("ESP32 DevKit V1", "Board", vec![
            sl("Amazon", "https://www.amazon.com/s?k=ESP32+DevKit+V1", Some(8.99), "B0C8YQ54H7"),
            sl("DigiKey", "https://www.digikey.com/en/products/filter/rf-evaluation-and-development-kits-boards/854?s=esp32+devkit", Some(10.00), "1965-ESP32-DEVKITC-32E"),
            sl("AliExpress", "https://www.aliexpress.com/w/wholesale-esp32-devkit-v1.html", Some(3.50), ""),
        ]),
        "xiao-esp32s3" | "xiao-esp32s3-sense" => ("Seeed XIAO ESP32S3", "Board", vec![
            sl("Seeed Studio", "https://www.seeedstudio.com/XIAO-ESP32S3-p-5627.html", Some(7.49), "113991114"),
            sl("DigiKey", "https://www.digikey.com/en/products/detail/seeed-technology/113991114/18555862", Some(7.49), "113991114"),
            sl("Mouser", "https://www.mouser.com/ProductDetail/Seeed-Studio/113991114", Some(7.49), "713-113991114"),
        ]),
        "arduino-uno" => ("Arduino Uno R3", "Board", vec![
            sl("Arduino Store", "https://store.arduino.cc/products/arduino-uno-rev3", Some(27.60), "A000066"),
            sl("Amazon", "https://www.amazon.com/s?k=Arduino+Uno+R3", Some(23.00), "A000066"),
            sl("DigiKey", "https://www.digikey.com/en/products/detail/arduino/A000066/2784006", Some(27.60), "A000066"),
        ]),
        "arduino-nano" => ("Arduino Nano", "Board", vec![
            sl("Arduino Store", "https://store.arduino.cc/products/arduino-nano", Some(24.90), "A000005"),
            sl("Amazon", "https://www.amazon.com/s?k=Arduino+Nano", Some(20.00), ""),
            sl("AliExpress", "https://www.aliexpress.com/w/wholesale-arduino-nano.html", Some(3.00), ""),
        ]),
        "rpi-pico" | "rpi-pico-w" => ("Raspberry Pi Pico", "Board", vec![
            sl("Raspberry Pi", "https://www.raspberrypi.com/products/raspberry-pi-pico/", Some(4.00), "SC0915"),
            sl("DigiKey", "https://www.digikey.com/en/products/detail/raspberry-pi/SC0915/13624793", Some(4.00), "SC0915"),
            sl("Adafruit", "https://www.adafruit.com/product/4864", Some(4.00), "4864"),
        ]),
        "stm32-bluepill" => ("STM32 Blue Pill", "Board", vec![
            sl("Amazon", "https://www.amazon.com/s?k=STM32F103C8T6+Blue+Pill", Some(5.99), ""),
            sl("AliExpress", "https://www.aliexpress.com/w/wholesale-stm32-blue-pill.html", Some(2.50), ""),
        ]),

        // ── Sensors ──
        "dht11" => ("DHT11 Temperature Sensor", "Sensor", vec![
            sl("Amazon", "https://www.amazon.com/s?k=DHT11+sensor+module", Some(5.99), ""),
            sl("Adafruit", "https://www.adafruit.com/product/386", Some(5.00), "386"),
            sl("AliExpress", "https://www.aliexpress.com/w/wholesale-dht11.html", Some(1.00), ""),
        ]),
        "dht22" => ("DHT22 Temperature Sensor", "Sensor", vec![
            sl("Amazon", "https://www.amazon.com/s?k=DHT22+AM2302", Some(9.99), ""),
            sl("Adafruit", "https://www.adafruit.com/product/385", Some(9.95), "385"),
            sl("AliExpress", "https://www.aliexpress.com/w/wholesale-dht22.html", Some(2.50), ""),
        ]),
        "bme280" => ("BME280 Sensor", "Sensor", vec![
            sl("Amazon", "https://www.amazon.com/s?k=BME280+I2C", Some(8.99), ""),
            sl("Adafruit", "https://www.adafruit.com/product/2652", Some(14.95), "2652"),
            sl("SparkFun", "https://www.sparkfun.com/products/13676", Some(19.95), "SEN-13676"),
            sl("AliExpress", "https://www.aliexpress.com/w/wholesale-bme280.html", Some(2.00), ""),
        ]),
        "mpu6050" => ("MPU6050 IMU", "Sensor", vec![
            sl("Amazon", "https://www.amazon.com/s?k=MPU6050+module", Some(6.99), ""),
            sl("Adafruit", "https://www.adafruit.com/product/3886", Some(6.95), "3886"),
            sl("AliExpress", "https://www.aliexpress.com/w/wholesale-mpu6050.html", Some(1.50), ""),
        ]),
        "max30102" => ("MAX30102 Pulse Oximeter", "Sensor", vec![
            sl("Amazon", "https://www.amazon.com/s?k=MAX30102", Some(7.99), ""),
            sl("SparkFun", "https://www.sparkfun.com/products/16474", Some(13.95), "SEN-16474"),
            sl("AliExpress", "https://www.aliexpress.com/w/wholesale-max30102.html", Some(2.00), ""),
        ]),
        "hcsr04" => ("HC-SR04 Ultrasonic", "Sensor", vec![
            sl("Amazon", "https://www.amazon.com/s?k=HC-SR04", Some(5.99), ""),
            sl("AliExpress", "https://www.aliexpress.com/w/wholesale-hc-sr04.html", Some(0.80), ""),
        ]),
        "ssd1306" => ("SSD1306 OLED 0.96\"", "Display", vec![
            sl("Amazon", "https://www.amazon.com/s?k=SSD1306+OLED+0.96", Some(6.99), ""),
            sl("Adafruit", "https://www.adafruit.com/product/326", Some(17.50), "326"),
            sl("AliExpress", "https://www.aliexpress.com/w/wholesale-ssd1306+oled.html", Some(1.50), ""),
        ]),
        "ds3231" => ("DS3231 RTC", "RTC", vec![
            sl("Amazon", "https://www.amazon.com/s?k=DS3231+RTC+module", Some(5.99), ""),
            sl("Adafruit", "https://www.adafruit.com/product/3013", Some(13.95), "3013"),
            sl("AliExpress", "https://www.aliexpress.com/w/wholesale-ds3231.html", Some(1.00), ""),
        ]),
        "ws2812b" => ("WS2812B NeoPixel Strip", "LED", vec![
            sl("Amazon", "https://www.amazon.com/s?k=WS2812B+LED+strip", Some(12.99), ""),
            sl("Adafruit", "https://www.adafruit.com/product/1138", Some(24.95), "1138"),
            sl("AliExpress", "https://www.aliexpress.com/w/wholesale-ws2812b.html", Some(3.00), ""),
        ]),
        "rc522" => ("RC522 RFID Reader", "RFID", vec![
            sl("Amazon", "https://www.amazon.com/s?k=RC522+RFID", Some(6.99), ""),
            sl("AliExpress", "https://www.aliexpress.com/w/wholesale-rc522.html", Some(1.50), ""),
        ]),
        "l298n" => ("L298N Motor Driver", "Motor Driver", vec![
            sl("Amazon", "https://www.amazon.com/s?k=L298N+motor+driver", Some(6.99), ""),
            sl("AliExpress", "https://www.aliexpress.com/w/wholesale-l298n.html", Some(1.50), ""),
        ]),
        "servo" => ("SG90 Servo Motor", "Actuator", vec![
            sl("Amazon", "https://www.amazon.com/s?k=SG90+servo", Some(5.99), ""),
            sl("Adafruit", "https://www.adafruit.com/product/169", Some(5.95), "169"),
            sl("AliExpress", "https://www.aliexpress.com/w/wholesale-sg90+servo.html", Some(1.00), ""),
        ]),
        "relay-1ch" => ("1-Channel Relay Module", "Relay", vec![
            sl("Amazon", "https://www.amazon.com/s?k=1+channel+relay+module", Some(5.99), ""),
            sl("AliExpress", "https://www.aliexpress.com/w/wholesale-1+channel+relay.html", Some(0.50), ""),
        ]),
        "ads1115" => ("ADS1115 16-bit ADC", "ADC", vec![
            sl("Amazon", "https://www.amazon.com/s?k=ADS1115", Some(7.99), ""),
            sl("Adafruit", "https://www.adafruit.com/product/1085", Some(14.95), "1085"),
            sl("AliExpress", "https://www.aliexpress.com/w/wholesale-ads1115.html", Some(1.50), ""),
        ]),
        "sd-card" => ("SD Card Module", "Storage", vec![
            sl("Amazon", "https://www.amazon.com/s?k=micro+SD+card+module+SPI", Some(5.99), ""),
            sl("AliExpress", "https://www.aliexpress.com/w/wholesale-micro+sd+card+module.html", Some(0.50), ""),
        ]),

        // ── FPGA Boards ──
        "icebreaker" => ("iCEBreaker FPGA", "FPGA Board", vec![
            sl("1BitSquared", "https://1bitsquared.com/products/icebreaker", Some(69.00), "iCEBreaker"),
            sl("Crowd Supply", "https://www.crowdsupply.com/1bitsquared/icebreaker-fpga", Some(69.00), ""),
            sl("DigiKey", "https://www.digikey.com/en/products/detail/1bitsquared/ICE40UP5K-B-EVN-1BITSQUARED/16378066", Some(69.00), ""),
        ]),
        "icestick" => ("Lattice iCEstick", "FPGA Board", vec![
            sl("Lattice", "https://www.latticesemi.com/icestick", Some(29.90), "ICE40HX1K-STICK-EVN"),
            sl("DigiKey", "https://www.digikey.com/en/products/detail/lattice-semiconductor/ICE40HX1K-STICK-EVN/4289604", Some(29.90), "ICE40HX1K-STICK-EVN"),
            sl("Mouser", "https://www.mouser.com/ProductDetail/Lattice-Semiconductor/ICE40HX1K-STICK-EVN", Some(29.90), "842-ICE40HX1K-STK-EV"),
        ]),
        "tinyfpga-bx" => ("TinyFPGA BX", "FPGA Board", vec![
            sl("Crowd Supply", "https://www.crowdsupply.com/tinyfpga/tinyfpga-bx", Some(38.00), ""),
            sl("DigiKey", "https://www.digikey.com/en/products/result?keywords=TinyFPGA+BX", Some(38.00), ""),
        ]),
        "ulx3s-25f" | "ulx3s-45f" | "ulx3s-85f" => ("ULX3S FPGA Board", "FPGA Board", vec![
            sl("Crowd Supply", "https://www.crowdsupply.com/radiona/ulx3s", Some(99.00), ""),
            sl("Mouser", "https://www.mouser.com/Search/Refine?Keyword=ULX3S", None, ""),
        ]),
        "colorlight-i5" => ("Colorlight i5", "FPGA Board", vec![
            sl("AliExpress", "https://www.aliexpress.com/w/wholesale-colorlight-i5.html", Some(15.00), ""),
        ]),
        "tang-nano-9k" => ("Sipeed Tang Nano 9K", "FPGA Board", vec![
            sl("Sipeed", "https://wiki.sipeed.com/hardware/en/tang/Tang-Nano-9K/Nano-9K.html", Some(13.90), ""),
            sl("AliExpress", "https://www.aliexpress.com/w/wholesale-tang-nano-9k.html", Some(13.90), ""),
            sl("DigiKey", "https://www.digikey.com/en/products/result?keywords=tang+nano+9k", Some(16.90), ""),
        ]),
        "alchitry-cu" => ("Alchitry Cu FPGA", "FPGA Board", vec![
            sl("SparkFun", "https://www.sparkfun.com/products/16526", Some(49.95), "DEV-16526"),
            sl("DigiKey", "https://www.digikey.com/en/products/result?keywords=alchitry+cu", Some(49.95), ""),
        ]),

        // Generic fallback: search Amazon/AliExpress by name
        other => {
            let name = other.replace('-', " ");
            let search = other.replace('-', "+");
            return Some(ComponentSource {
                component_id: other.to_string(),
                component_name: name.clone(),
                category: "Component".into(),
                suppliers: vec![
                    sl("Amazon", &format!("https://www.amazon.com/s?k={}", search), None, ""),
                    sl("AliExpress", &format!("https://www.aliexpress.com/w/wholesale-{}.html", search), None, ""),
                    sl("DigiKey", &format!("https://www.digikey.com/en/products/result?keywords={}", search), None, ""),
                    sl("Mouser", &format!("https://www.mouser.com/Search/Refine?Keyword={}", search), None, ""),
                ],
            });
        }
    };

    Some(ComponentSource {
        component_id: id.to_string(),
        component_name: name.to_string(),
        category: category.to_string(),
        suppliers,
    })
}

fn sl(supplier: &str, url: &str, price: Option<f64>, part: &str) -> SupplierListing {
    SupplierListing {
        supplier: supplier.to_string(),
        url: url.to_string(),
        price_usd: price,
        in_stock: true,
        part_number: if part.is_empty() { None } else { Some(part.to_string()) },
    }
}
