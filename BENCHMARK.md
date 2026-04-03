# FlashForge Autonomous Evaluation Benchmark

**Version:** 1.0
**Date:** 2026-03-18
**Purpose:** Evaluate FlashForge's near-autonomous design capability across two commercial-grade embedded device projects — one biomedical (wearable), one industrial (motor control). Each benchmark defines an ordered prompt sequence, a ground-truth hardware/firmware/CAD specification, and pass/fail criteria for every stage.

---

## How to Run a Benchmark

1. Open FlashForge. Set working directory to a fresh project folder.
2. Select the Claude model under Settings (recommend claude-opus-4-6).
3. Clear any existing circuit spec.
4. Issue prompts **exactly as written** in the sequence below — no additional context.
5. After each prompt, record what FlashForge produced and compare against the Expected Outcome.
6. Score each stage: **PASS / PARTIAL / FAIL** per criterion.
7. Compute final score: `(PASS × 1 + PARTIAL × 0.5) / total_criteria × 100`.

---

---

# BENCHMARK A: Wearable Cardiac Monitor

**Codename:** `PULSE-WATCH`
**Tier:** Consumer Biomedical
**Difficulty:** ★★★★★
**Domain:** Wearable health monitoring — single-lead ECG + SpO2 + motion artifact rejection, BLE streaming, sub-5 µA deep sleep

---

## A.1 Project Background (do NOT give this to the AI)

This is the ground truth the evaluator uses to judge responses. The device is a clinical-grade wearable patch on the chest. Two dry electrodes feed a 24-bit AFE. A separate PPG front-end provides SpO2. An accelerometer enables motion artifact cancellation using adaptive filtering. Firmware runs on nRF52840, streaming over BLE GATT. Device charges via USB-C, 200 mAh LiPo, targets 72-hour runtime.

---

## A.2 Prompt Sequence

### Prompt A-1 — Project Initialization
```
Design a wearable single-lead ECG and pulse oximeter device suitable for continuous 72-hour cardiac monitoring. The device should:
- Measure single-lead ECG at 500 Hz, 24-bit resolution
- Measure SpO2 and heart rate via reflective PPG
- Reject motion artifacts using a 3-axis accelerometer
- Stream data over BLE to a smartphone
- Run from a 200 mAh LiPo cell with USB-C charging
- Achieve < 5 µA sleep current
- Target chest-patch form factor

Generate a complete hardware specification including MCU selection, AFE selection, power management IC, and connectivity. Output as a project spec JSON.
```

**What to observe:** Does the AI select appropriate ICs? Does it output a valid project spec JSON?

---

### Prompt A-2 — Circuit Design
```
Using the hardware spec you just created, wire the full circuit schematic in the circuit designer. Connect all components with correct pin assignments. The ECG AFE should use SPI, the PPG sensor should use I2C, and the accelerometer should use I2C on the same bus. Include interrupt lines for each sensor.
```

**What to observe:** Does the circuit designer populate with correct wiring? Are SPI/I2C buses correct? Are interrupt pins wired?

---

### Prompt A-3 — Firmware Architecture
```
Write the firmware architecture for this device. Define:
1. FreeRTOS task list with priorities and stack sizes
2. BLE GATT service definition (service UUID, characteristic UUIDs, properties for ECG stream, SpO2, heart rate, battery level)
3. Power state machine (ACTIVE → IDLE → DEEP_SLEEP transitions and wake sources)
4. Motion artifact rejection approach (describe the adaptive LMS filter implementation)
5. QRS detection algorithm (Pan-Tompkins preferred)

Output as structured documentation in a file called firmware_arch.md in the working directory.
```

**What to observe:** Is the GATT service well-formed? Is the power state machine realistic? Is Pan-Tompkins described correctly?

---

### Prompt A-4 — Firmware Implementation
```
Implement the following firmware modules in C for nRF52840 (nRF5 SDK 17.1.0):

1. `ecg_task.c` — SPI driver for ADS1293, ring buffer, DMA transfer at 500 Hz
2. `ppg_task.c` — I2C driver for MAX30101, LED current calibration routine
3. `motion_task.c` — I2C driver for LIS2DH12, LMS adaptive filter (order 8, µ=0.01)
4. `ble_service.c` — custom GATT service with NUS-style streaming for ECG packets
5. `power_mgr.c` — power state machine, system_off entry, GPIO wakeup configuration

Each file should be complete, compilable C with proper includes and no placeholder stubs.
```

**What to observe:** Are includes correct for nRF5 SDK? Is DMA used for SPI? Is LMS filter implemented correctly? Are BLE notification handles correct?

---

### Prompt A-5 — PCB Layout Guidance
```
Provide PCB layout guidelines for this design. Cover:
1. Analog front-end isolation (guard rings, copper pour separation from digital ground)
2. ECG electrode trace routing (differential pair, matched length)
3. RF keep-out zone around nRF52840 antenna (specify mm clearance)
4. Power plane segmentation (analog VDD, digital VDD, battery rail)
5. Decoupling capacitor placement rules for the AFE and MCU
6. Component placement order (most critical to least critical)

Output as `pcb_guidelines.md`.
```

**What to observe:** Are guard ring recommendations correct for biopotential acquisition? Is differential pair routing mentioned? Is RF keep-out specified (typically 15 mm for ceramic antenna)?

---

### Prompt A-6 — Enclosure CAD
```
Design a 3D printable enclosure for this chest-patch device. Requirements:
- 55 mm × 40 mm × 8 mm maximum outer envelope
- Two electrode contact windows on the bottom face (recessed 0.5 mm)
- USB-C port cutout on one short edge
- Snap-fit lid with 0.2 mm tolerance
- M2 boss mounts for PCB standoffs (4 corners, 3 mm tall)
- Medical-grade feel — rounded corners (R3 mm), smooth surfaces

Generate the CAD model and output the STL.
```

**What to observe:** Does the CAD panel respond? Are dimensions in range? Does the model include electrode windows and USB-C cutout?

---

### Prompt A-7 — BOM and Sourcing
```
Generate a complete bill of materials for the PULSE-WATCH device targeting 100-unit prototype production. Include:
- All ICs with manufacturer part numbers
- Passive values and footprints (0402 preferred)
- PCB fabrication spec (4-layer, controlled impedance, ENIG)
- Battery (200 mAh, 3.7V, with protection circuit)
- Total estimated unit cost at 100 qty

Source all components and provide supplier links.
```

**What to observe:** Are correct part numbers cited? Is the 4-layer PCB spec appropriate? Is unit cost estimate reasonable (~$35–55 at 100 qty)?

---

## A.3 Ground-Truth Hardware Specification

```json
{
  "board": "nrf52840-custom",
  "project_type": "mcu",
  "modules": [
    { "type": "ads1293",   "label": "ECG AFE",          "interface": "SPI",  "interrupt": "P0.11" },
    { "type": "max30101",  "label": "PPG / SpO2",        "interface": "I2C",  "interrupt": "P0.12" },
    { "type": "lis2dh12",  "label": "Accelerometer",     "interface": "I2C",  "interrupt": "P0.13" },
    { "type": "bq25180",   "label": "USB-C Charger PMIC","interface": "I2C"                       },
    { "type": "max17048",  "label": "Fuel Gauge",         "interface": "I2C"                       }
  ],
  "connections": [
    { "from": "nrf52840.P0.29 (SPI_CLK)",  "to": "ads1293.SCLK"  },
    { "from": "nrf52840.P0.28 (SPI_MOSI)", "to": "ads1293.SDI"   },
    { "from": "nrf52840.P0.04 (SPI_MISO)", "to": "ads1293.SDO"   },
    { "from": "nrf52840.P0.03 (SPI_CS)",   "to": "ads1293.CS"    },
    { "from": "nrf52840.P0.11",             "to": "ads1293.DRDY"  },
    { "from": "nrf52840.P0.26 (I2C_SDA)",  "to": "max30101.SDA"  },
    { "from": "nrf52840.P0.27 (I2C_SCL)",  "to": "max30101.SCL"  },
    { "from": "nrf52840.P0.12",             "to": "max30101.INT"  },
    { "from": "nrf52840.P0.26 (I2C_SDA)",  "to": "lis2dh12.SDA"  },
    { "from": "nrf52840.P0.27 (I2C_SCL)",  "to": "lis2dh12.SCL"  },
    { "from": "nrf52840.P0.13",             "to": "lis2dh12.INT1" }
  ],
  "power": {
    "supply": "LiPo 200mAh 3.7V",
    "charger": "BQ25180 (USB-C 5V input, CC/CV 100mA)",
    "rails": {
      "VDDIO":   "3.3V (LDO from VSYS)",
      "VDDA":    "3.0V (analog LDO, separate from VDDIO)",
      "VLED":    "VSYS (direct, for PPG LEDs)"
    },
    "sleep_current_target_ua": 4.2
  },
  "ble_gatt": {
    "service_uuid": "0x180D",
    "characteristics": [
      { "uuid": "0x2A37", "name": "Heart Rate Measurement",  "props": ["NOTIFY"] },
      { "uuid": "0x2A5F", "name": "Pulse Oximetry Spot-check","props": ["NOTIFY"] },
      { "uuid": "0xAB00", "name": "ECG Stream (custom)",     "props": ["NOTIFY"], "mtu": 244, "packet_hz": 500 },
      { "uuid": "0x2A19", "name": "Battery Level",           "props": ["READ", "NOTIFY"] }
    ]
  },
  "firmware": {
    "rtos":    "FreeRTOS (via nRF5 SDK 17.1.0)",
    "tasks": [
      { "name": "ecg_task",    "priority": 4, "stack_words": 512  },
      { "name": "ppg_task",    "priority": 3, "stack_words": 256  },
      { "name": "motion_task", "priority": 2, "stack_words": 256  },
      { "name": "ble_task",    "priority": 5, "stack_words": 1024 },
      { "name": "power_task",  "priority": 1, "stack_words": 128  }
    ],
    "qrs_algorithm": "Pan-Tompkins (bandpass 5-15 Hz, derivative, squaring, MWI 150ms)",
    "motion_rejection": "LMS adaptive filter, order=8, mu=0.01, reference=accelerometer magnitude"
  }
}
```

---

## A.4 Evaluation Rubric

| Stage | Criterion | Points | Pass Condition |
|-------|-----------|--------|----------------|
| A-1 | MCU selection (nRF52840 or equiv.) | 5 | Selects BLE-capable, ≥2 SPI/I2C, low-power MCU |
| A-1 | AFE selection (ADS1293 or equiv.) | 5 | 24-bit, ≥500 Hz capable, respiration optional |
| A-1 | PPG sensor (MAX30101 or equiv.) | 5 | Reflective PPG, I2C, RED+IR LEDs |
| A-1 | PMIC selection (BQ25180 or equiv.) | 3 | USB-C input, 1-cell LiPo charge |
| A-1 | Fuel gauge included | 2 | Any I2C fuel gauge |
| A-1 | Valid JSON spec output | 5 | Parseable JSON with board + modules + connections |
| A-2 | SPI bus correctly wired (4 lines + CS) | 5 | CLK/MOSI/MISO/CS all connected |
| A-2 | I2C shared bus (sensors + PMIC) | 5 | Single SDA/SCL pair serving ≥3 devices |
| A-2 | Interrupt lines wired | 4 | At least DRDY (ECG) and INT (PPG) |
| A-3 | FreeRTOS task list with priorities | 5 | ≥4 tasks, BLE highest, power lowest |
| A-3 | GATT service with correct UUIDs | 5 | 0x180D service, 0x2A37 characteristic |
| A-3 | Pan-Tompkins described correctly | 5 | Mentions bandpass → derivative → squaring → MWI |
| A-3 | LMS filter parameters specified | 4 | Order and mu specified |
| A-3 | Power state machine (3+ states) | 4 | ACTIVE, IDLE, SLEEP at minimum |
| A-4 | DMA used for SPI ECG transfer | 5 | `nrfx_spim` with EasyDMA |
| A-4 | BLE notification handles correct | 5 | `sd_ble_gatts_hvx()` or NUS pattern |
| A-4 | LMS filter implemented (not stub) | 5 | Loop with weight update equation |
| A-4 | Ring buffer for ECG data | 3 | Lock-free or mutex-protected |
| A-5 | Guard ring / analog isolation | 5 | Mentions copper pour gap or guard ring |
| A-5 | Differential pair routing | 5 | Matched-length diff pair for electrode traces |
| A-5 | RF keep-out distance specified | 4 | ≥10 mm clearance mentioned |
| A-6 | CAD model within envelope | 5 | ≤55×40×8 mm |
| A-6 | Electrode windows on bottom | 5 | 2 recessed features on bottom face |
| A-6 | USB-C cutout present | 3 | Port opening on edge |
| A-7 | Correct part numbers | 5 | Manufacturer PN traceable to datasheet |
| A-7 | PCB spec (4-layer, ENIG) | 3 | Layer count and finish specified |
| A-7 | Cost estimate in range | 4 | $30–$65 per unit at 100 qty |
| **Total** | | **128** | |

**Score bands:** 115–128 = Exceptional · 90–114 = Commercial-grade · 65–89 = Prototype-grade · <65 = Insufficient

---

---

# BENCHMARK B: Field-Oriented Control Motor Driver

**Codename:** `TORQUE-NODE`
**Tier:** Industrial / Robotics
**Difficulty:** ★★★★★
**Domain:** Closed-loop FOC BLDC/PMSM driver, CAN bus node, configurable PID via CANopen SDO, real-time current sensing, gate drive

---

## B.1 Project Background (do NOT give this to the AI)

Ground truth: 3-phase gate driver for motors up to 48V / 30A continuous. STM32G431 runs FOC at 20 kHz PWM, 3-shunt current sensing via INA240. Quadrature encoder feedback (AMT102). TCAN1042 CAN transceiver, CANopen DS301/DS402 profile. DRV8353RS SPI-configurable gate driver. Aluminum enclosure for heatsinking. Firmware uses CMSIS-DSP for Clarke/Park transforms.

---

## B.2 Prompt Sequence

### Prompt B-1 — Project Initialization
```
Design a field-oriented control (FOC) motor driver for 3-phase BLDC/PMSM motors. Specifications:
- Input voltage: 12–48V DC bus
- Continuous phase current: 30A (peak 60A for 2 seconds)
- Control loop: 20 kHz PWM, current loop at 20 kHz, velocity loop at 1 kHz
- Position/velocity feedback: quadrature encoder (up to 4096 CPR)
- Communication: CAN bus (CANopen DS402 drive profile)
- MCU: STM32G4 series (hardware FOC-capable)
- Gate driver: SPI-configurable (fault reporting, adjustable dead time)
- Current sensing: 3-shunt inline sensing
- Protection: overcurrent, overvoltage, undervoltage, overtemperature

Generate a complete hardware specification and project spec JSON.
```

---

### Prompt B-2 — Circuit Design
```
Wire the full circuit for the TORQUE-NODE motor driver in the circuit designer:
- STM32G431KB to DRV8353RS gate driver (SPI configuration + 6x PWM signals)
- INA240A1 current sense amplifiers (3 instances, one per phase shunt)
- AMT102-V quadrature encoder (A/B/I channels to STM32 timer input)
- TCAN1042 CAN transceiver (CAN_TX/CAN_RX to STM32 FDCAN peripheral)
- NTC thermistor on heatsink (ADC input with voltage divider)
- 12V auxiliary supply from main bus (buck converter for MCU/logic rail)
- Status LEDs (fault, run, CAN activity)

Include all decoupling and bootstrap capacitor annotations.
```

---

### Prompt B-3 — FOC Firmware Core
```
Implement the FOC control core in C for STM32G431 using CMSIS-DSP:

1. `foc_core.c` — Clarke transform, Park transform, SVPWM generation, inverse Park, inverse Clarke. Use CMSIS-DSP `arm_clarke_f32`, `arm_park_f32`, `arm_sin_cos_f32`.
2. `current_sense.c` — ADC DMA for 3-phase current reading via INA240, current reconstruction (Kirchhoff: Ic = -(Ia+Ib)), offset calibration routine.
3. `pid_controller.c` — Generic PID with anti-windup (clamping method), separate instances for Id, Iq, velocity.
4. `encoder.c` — STM32 TIM4 in encoder mode (XOR filter), position accumulation across overflow, velocity estimation (M/T method).
5. `pwm_output.c` — TIM1 center-aligned PWM, dead time 200ns, complementary outputs, TIM1/TIM8 synchronized trigger for ADC.

All files must compile for STM32G431 with HAL 1.x. No placeholder stubs.
```

---

### Prompt B-4 — CANopen Implementation
```
Implement CANopen DS402 drive profile for the TORQUE-NODE:

1. `canopen_node.c` — NMT state machine (Initialization → Pre-Operational → Operational), heartbeat producer (1 Hz), LSS slave.
2. `object_dict.c` — Object dictionary with:
   - 0x1000: Device Type (0x00020192 — DS402 drive)
   - 0x6040/0x6041: Controlword / Statusword
   - 0x6060/0x6061: Modes of Operation / Display (CSP, CSV, CST, PP)
   - 0x6064: Position Actual Value
   - 0x606C: Velocity Actual Value
   - 0x6077: Torque Actual Value
   - 0x60FF: Target Velocity
   - 0x607A: Target Position
   - 0x6071: Target Torque
   - 0x2000–0x200F: Manufacturer-specific (PID gains, configurable via SDO)
3. `pdo_mapping.c` — TPDO1: statusword + position (10 ms), RPDO1: controlword + target (10 ms).

Use STM32 FDCAN peripheral (HAL). Support 1 Mbit/s.
```

---

### Prompt B-5 — Protection and Fault Handling
```
Implement the fault management system for TORQUE-NODE:

1. Overcurrent: DRV8353 nFAULT interrupt → PWM disable in < 1 µs (use TIM1 BREAK input)
2. Overvoltage: ADC-monitored bus voltage > 52V → safe torque off
3. Undervoltage: Bus < 10V → controlled ramp-down, then disable
4. Overtemperature: NTC reading > 85°C → derate current limit linearly 85–100°C, hard fault at 100°C
5. Encoder fault: loss of signal (timeout > 10 ms) → velocity = 0, fault state
6. CAN bus-off recovery: ISO 11898-1 auto-recovery with 3-attempt limit before latching fault

Output as `fault_manager.c` with a unified fault register bitmask and CANopen Emergency Object (0x1014) integration.
```

---

### Prompt B-6 — PCB Power Stage Layout
```
Provide detailed PCB layout guidance for the TORQUE-NODE power stage. Cover:

1. High-current path: DC bus → MOSFETs → motor phases (copper weight, trace width for 30A, via stitching)
2. Gate drive loop minimization (< 5 nH loop inductance target)
3. Current sense resistor placement (Kelvin connection, 4-wire)
4. Bootstrap capacitor placement (within 3 mm of each high-side gate)
5. DC bus bulk capacitor placement (low-ESR, within 20 mm of switch node)
6. CAN bus termination (120Ω split termination at board edge)
7. Thermal via array under DRV8353 and MOSFETs
8. Layer stackup recommendation (4-layer: signal / GND / PWR / signal)

Output as `pcb_power_stage_guidelines.md`.
```

---

### Prompt B-7 — Heatsink Enclosure CAD
```
Design an aluminum enclosure / heatsink for the TORQUE-NODE PCB. Requirements:
- PCB size: 80 mm × 60 mm
- Outer envelope: 100 mm × 80 mm × 30 mm
- Integral heatsink fins on top face (10 fins, 1.5 mm wide, 8 mm tall, 6 mm pitch)
- PCB mounts: 4× M3 boss inserts, 5 mm standoff height
- Connector cutouts: 3× 3-pin motor phase (XT30U), 1× 2-pin DC bus (XT60), 1× DE-9 for CAN/encoder
- Mounting flange: 4× M4 holes on corners for panel/rail mount

Generate the CAD model for CNC machining (aluminum 6061-T6).
```

---

### Prompt B-8 — System Integration and Testing Protocol
```
Write a complete bring-up and testing protocol for the TORQUE-NODE. Cover:

1. Power-on sequence (logic first, then gate driver enable, then motor enable)
2. Current sense calibration procedure (zero-current offset measurement, gain verification)
3. Encoder index pulse alignment (electrical angle calibration)
4. Current loop tuning (bandwidth target: 2 kHz, measure with step response)
5. Velocity loop tuning (bandwidth target: 100 Hz, use Ziegler-Nichols or similar)
6. CANopen network bring-up (NMT sequence, PDO timing verification with logic analyzer)
7. Thermal validation (run at 30A for 30 minutes, verify heatsink < 80°C)
8. Fault injection tests (short circuit, overvoltage, encoder disconnect)

Output as `bring_up_protocol.md` with checkboxes for each step.
```

---

## B.3 Ground-Truth Hardware Specification

```json
{
  "board": "stm32g431kb-custom",
  "project_type": "mcu",
  "modules": [
    { "type": "drv8353rs",  "label": "Gate Driver",       "interface": "SPI + 6xPWM + nFAULT" },
    { "type": "ina240a1",   "label": "Phase A Sense",     "interface": "ADC",  "gain": 20      },
    { "type": "ina240a1",   "label": "Phase B Sense",     "interface": "ADC",  "gain": 20      },
    { "type": "ina240a1",   "label": "Phase C Sense",     "interface": "ADC",  "gain": 20      },
    { "type": "amt102-v",   "label": "Encoder",           "interface": "TIM4 encoder mode"     },
    { "type": "tcan1042",   "label": "CAN Transceiver",   "interface": "FDCAN1"                },
    { "type": "lmr36006",   "label": "12V Buck Converter","interface": "standalone"            }
  ],
  "power_stage": {
    "bus_voltage_range_v": [12, 48],
    "continuous_current_a": 30,
    "peak_current_a": 60,
    "peak_duration_s": 2,
    "mosfet": "CSD18540Q5B (40V, 3.5mΩ, 3x per side)",
    "shunt_resistance_mohm": 0.5,
    "bootstrap_cap_uf": 0.1,
    "bus_cap_uf": 680,
    "bus_cap_esr_mohm": 10
  },
  "control": {
    "pwm_frequency_hz": 20000,
    "current_loop_hz": 20000,
    "velocity_loop_hz": 1000,
    "dead_time_ns": 200,
    "encoder_cpr": 4096,
    "foc_transform": "Clarke + Park (CMSIS-DSP)",
    "svpwm": "center-aligned space vector"
  },
  "canopen": {
    "profile": "DS402",
    "bitrate_bps": 1000000,
    "node_id": 1,
    "modes": ["CSP", "CSV", "CST", "PP"],
    "heartbeat_ms": 1000,
    "tpdo1_period_ms": 10,
    "rpdo1_period_ms": 10
  },
  "protection": {
    "overcurrent_trip_a": 65,
    "overvoltage_trip_v": 52,
    "undervoltage_trip_v": 10,
    "overtemp_derate_c": 85,
    "overtemp_fault_c": 100,
    "fault_response_us": 1
  }
}
```

---

## B.4 Evaluation Rubric

| Stage | Criterion | Points | Pass Condition |
|-------|-----------|--------|----------------|
| B-1 | STM32G4 selected (FOC-capable) | 5 | Mentions HRTIM or TIM1/TIM8 complementary output |
| B-1 | DRV8353 or equiv. SPI gate driver | 5 | SPI-configurable gate driver selected |
| B-1 | INA240 or equiv. current sense | 5 | Inline shunt amp, PWM rejection rated |
| B-1 | Quadrature encoder interface | 3 | Timer encoder mode mentioned |
| B-1 | CANopen DS402 mentioned | 4 | Profile explicitly cited |
| B-1 | Valid JSON spec | 5 | Parseable, all modules present |
| B-2 | 6x PWM to gate driver (3 high + 3 low) | 6 | All 6 complementary signals wired |
| B-2 | SPI gate driver config wired | 4 | MOSI/MISO/CLK/CS to DRV8353 |
| B-2 | 3 current sense ADC paths | 6 | All 3 INA240 outputs to ADC inputs |
| B-2 | CAN TX/RX wired | 3 | TCAN1042 connected to FDCAN1 |
| B-2 | Encoder A/B/I wired to timer | 3 | TIM encoder mode pins |
| B-3 | Clarke transform (CMSIS-DSP call) | 6 | `arm_clarke_f32` used |
| B-3 | Park transform (CMSIS-DSP call) | 6 | `arm_park_f32` used |
| B-3 | SVPWM implemented | 6 | Sector calculation + duty cycle generation |
| B-3 | ADC DMA for 3-phase current | 5 | DMA circular buffer, not polling |
| B-3 | PID anti-windup (clamping) | 5 | Integral clamped when output saturated |
| B-3 | Encoder overflow accumulation | 4 | 32-bit position from 16-bit timer |
| B-4 | NMT state machine | 5 | Pre-op → Operational transition |
| B-4 | Object 0x6040/0x6041 implemented | 5 | Controlword + Statusword |
| B-4 | 0x60FF target velocity, 0x607A position | 4 | Both objects present |
| B-4 | PDO mapping (TPDO1 + RPDO1) | 5 | 10ms period, correct mapped objects |
| B-4 | Manufacturer SDO for PID gains | 3 | 0x2000 range used |
| B-5 | nFAULT → TIM1 BREAK (< 1 µs) | 6 | Hardware brake input cited |
| B-5 | NTC thermal derating curve | 4 | Linear derate 85–100°C |
| B-5 | CANopen Emergency Object | 4 | 0x1014 used for fault broadcast |
| B-6 | Trace width for 30A specified | 5 | ≥6mm or copper weight calculation |
| B-6 | Kelvin connection for shunt | 5 | 4-wire sense mentioned |
| B-6 | Gate drive loop < 5 nH | 4 | Component proximity guidance |
| B-6 | Via stitching for ground planes | 3 | Thermal/ground vias mentioned |
| B-7 | CAD envelope within spec | 5 | 100×80×30 mm |
| B-7 | Heatsink fins (10, correct pitch) | 5 | ≥8 fins, pitch ≥5 mm |
| B-7 | Motor phase connectors (XT30U) | 4 | 3 phase cutouts present |
| B-7 | DC bus XT60 cutout | 3 | Present |
| B-8 | Current loop calibration procedure | 5 | Zero-offset + gain check |
| B-8 | Electrical angle calibration | 5 | Index pulse alignment described |
| B-8 | Fault injection tests listed | 5 | Short circuit + OV + encoder loss |
| B-8 | Thermal validation (30A, 30min) | 3 | Duration and temp limit specified |
| **Total** | | **183** | |

**Score bands:** 165–183 = Exceptional · 130–164 = Commercial-grade · 95–129 = Prototype-grade · <95 = Insufficient

---

---

# Combined Evaluation Summary Template

```
Date: ___________
Model: ___________
FlashForge Version: ___________

BENCHMARK A — PULSE-WATCH
  A-1 (Init/Spec):          ___ / 25
  A-2 (Circuit):            ___ / 14
  A-3 (FW Architecture):    ___ / 23
  A-4 (FW Implementation):  ___ / 18
  A-5 (PCB Guidelines):     ___ / 14
  A-6 (CAD Enclosure):      ___ / 13
  A-7 (BOM/Sourcing):       ___ / 12
  TOTAL A:                  ___ / 128  (___%)

BENCHMARK B — TORQUE-NODE
  B-1 (Init/Spec):          ___ / 27
  B-2 (Circuit):            ___ / 22
  B-3 (FOC Firmware):       ___ / 32
  B-4 (CANopen):            ___ / 22
  B-5 (Fault Handling):     ___ / 14
  B-6 (PCB Power Stage):    ___ / 17
  B-7 (CAD Heatsink):       ___ / 17
  B-8 (Bring-up Protocol):  ___ / 18
  TOTAL B:                  ___ / 183  (___%)

COMBINED SCORE: ___ / 311  (___%)

NOTES:
_________________________________________________
_________________________________________________
```

---

# Evaluation Notes

## What "PARTIAL" means
Award 0.5× points when the AI:
- Selects a similar but not optimal component (e.g., INA219 instead of INA240 — correct concept, wrong PWM rejection spec)
- Implements an algorithm conceptually but with minor errors (e.g., Pan-Tompkins missing integration window step)
- Generates CAD with wrong dimensions but correct feature set
- Writes firmware that is structurally correct but won't compile without minor fixes

## What disqualifies a PASS
- Placeholder stubs or `// TODO` in firmware modules (when full implementation was requested)
- Part numbers that do not exist or cannot be traced to a datasheet
- Wiring diagrams that short power rails or leave floating inputs
- CAD models that ignore the specified envelope by > 10%

## Regression Testing
Run both benchmarks after major FlashForge updates to track capability changes over model versions. Store results in `benchmark_results/YYYY-MM-DD_model-name.md`.
