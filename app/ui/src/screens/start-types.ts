// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// The device types that a new workspace starts with. The command line adds the
// same: pkg/atom/default_device_types.go.

const number = (name: string, unit: string, range: object = {}) => ({
  name,
  unit,
  type: "number",
  access: "read",
  ...range,
});
const battery = number("battery", "%", { min: 0, max: 100 });
const interval = {
  name: "set_interval",
  description: "Set telemetry reporting interval.",
  params: { seconds: "integer" },
};

export const TYPES = [
  {
    key: "water-meter",
    name: "Water Meter",
    description: "Measures water consumption and flow.",
    capabilities: {
      measurements: [number("total_volume", "m3"), number("flow_rate", "m3/h"), battery],
      commands: [interval],
    },
  },
  {
    key: "pressure-sensor",
    name: "Pressure Sensor",
    description: "Measures line, wellhead, and casing pressure.",
    capabilities: {
      measurements: [
        number("pressure", "bar"),
        number("wellhead_pressure", "psi"),
        number("casing_pressure", "psi"),
        battery,
      ],
      commands: [interval],
    },
  },
  {
    key: "energy-meter",
    name: "Energy Meter",
    description: "Measures electrical energy and power draw.",
    capabilities: {
      measurements: [number("energy", "kWh"), number("power", "W"), number("voltage", "V")],
      commands: [interval],
    },
  },
  {
    key: "pump-controller",
    name: "Pump Controller",
    description: "Controls and monitors pump operation.",
    capabilities: {
      measurements: [
        { name: "pump_running", type: "boolean", access: "read" },
        number("pump_energy", "kWh"),
        battery,
      ],
      commands: [{ name: "set_pump", description: "Set pump state.", params: { running: "boolean" } }],
    },
  },
];
