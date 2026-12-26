// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

package atom

type defaultDeviceType struct {
	deviceType   DeviceType
	capabilities CapabilityDocument
}

// defaultDeviceTypes is the small catalogue every workspace starts with.
func defaultDeviceTypes() []defaultDeviceType {
	return []defaultDeviceType{
		defaultType("water-meter", "Water Meter", "Measures water consumption and flow.", measurements(
			numberMeasurement("total_volume", "m3"),
			numberMeasurement("flow_rate", "m3/h"),
			numberMeasurement("battery", "%", withRange(0, 100)),
		), intervalCommand()),
		defaultType("pressure-sensor", "Pressure Sensor", "Measures line, wellhead, and casing pressure.", measurements(
			numberMeasurement("pressure", "bar"),
			numberMeasurement("wellhead_pressure", "psi"),
			numberMeasurement("casing_pressure", "psi"),
			numberMeasurement("battery", "%", withRange(0, 100)),
		), intervalCommand()),
		defaultType("energy-meter", "Energy Meter", "Measures electrical energy and power draw.", measurements(
			numberMeasurement("energy", "kWh"),
			numberMeasurement("power", "W"),
			numberMeasurement("voltage", "V"),
		), intervalCommand()),
		defaultType("pump-controller", "Pump Controller", "Controls and monitors pump operation.", measurements(
			booleanMeasurement("pump_running"),
			numberMeasurement("pump_energy", "kWh"),
			numberMeasurement("battery", "%", withRange(0, 100)),
		), command("set_pump", "Set pump state.", map[string]string{"running": ValueTypeBoolean})),
	}
}

func defaultType(key, name, description string, measurements []Measurement, commands ...Command) defaultDeviceType {
	return defaultDeviceType{
		deviceType:   DeviceType{Key: key, Name: name, Description: description, Status: DeviceTypeStatusActive},
		capabilities: CapabilityDocument{Measurements: measurements, Commands: commands},
	}
}

func measurements(measurements ...Measurement) []Measurement {
	return measurements
}

type measurementOption func(*Measurement)

func numberMeasurement(name, unit string, opts ...measurementOption) Measurement {
	measurement := Measurement{Name: name, Unit: unit, Type: ValueTypeNumber, Access: MeasurementAccessRead}
	for _, opt := range opts {
		opt(&measurement)
	}
	return measurement
}

func booleanMeasurement(name string) Measurement {
	return Measurement{Name: name, Type: ValueTypeBoolean, Access: MeasurementAccessRead}
}

func withRange(min, max float64) measurementOption {
	return func(measurement *Measurement) {
		measurement.Min = &min
		measurement.Max = &max
	}
}

func command(name, description string, params map[string]string) Command {
	return Command{Name: name, Description: description, Params: params}
}

func intervalCommand() Command {
	return command("set_interval", "Set telemetry reporting interval.", map[string]string{"seconds": ValueTypeInteger})
}
