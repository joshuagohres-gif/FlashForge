use serde::Serialize;

#[derive(Debug, Serialize)]
pub struct PortInfo {
    pub name: String,
    pub port_type: String,
    pub manufacturer: Option<String>,
    pub product: Option<String>,
    pub serial_number: Option<String>,
    pub vid: Option<u16>,
    pub pid: Option<u16>,
}

#[tauri::command]
pub fn list_ports() -> Result<Vec<PortInfo>, String> {
    let ports = serialport::available_ports().map_err(|e| e.to_string())?;

    Ok(ports
        .into_iter()
        .map(|p| {
            let (port_type, manufacturer, product, serial_number, vid, pid) = match &p.port_type {
                serialport::SerialPortType::UsbPort(usb) => (
                    "USB".to_string(),
                    usb.manufacturer.clone(),
                    usb.product.clone(),
                    usb.serial_number.clone(),
                    Some(usb.vid),
                    Some(usb.pid),
                ),
                serialport::SerialPortType::PciPort => {
                    ("PCI".to_string(), None, None, None, None, None)
                }
                serialport::SerialPortType::BluetoothPort => {
                    ("Bluetooth".to_string(), None, None, None, None, None)
                }
                serialport::SerialPortType::Unknown => {
                    ("Unknown".to_string(), None, None, None, None, None)
                }
            };

            PortInfo {
                name: p.port_name,
                port_type,
                manufacturer,
                product,
                serial_number,
                vid,
                pid,
            }
        })
        .collect())
}

#[tauri::command]
pub fn port_info(port_name: String) -> Result<PortInfo, String> {
    let ports = serialport::available_ports().map_err(|e| e.to_string())?;

    ports
        .into_iter()
        .find(|p| p.port_name == port_name)
        .map(|p| {
            let (port_type, manufacturer, product, serial_number, vid, pid) = match &p.port_type {
                serialport::SerialPortType::UsbPort(usb) => (
                    "USB".to_string(),
                    usb.manufacturer.clone(),
                    usb.product.clone(),
                    usb.serial_number.clone(),
                    Some(usb.vid),
                    Some(usb.pid),
                ),
                _ => (format!("{:?}", p.port_type), None, None, None, None, None),
            };

            PortInfo {
                name: p.port_name,
                port_type,
                manufacturer,
                product,
                serial_number,
                vid,
                pid,
            }
        })
        .ok_or_else(|| format!("Port {} not found", port_name))
}
