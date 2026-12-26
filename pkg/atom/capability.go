// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

package atom

import (
	"errors"
	"fmt"
	"slices"
	"strings"
)

// Value types a measurement or command parameter may take. A declaration may
// also use the shorthand that normalizeValueType knows.
const (
	ValueTypeNumber  = "number"
	ValueTypeInteger = "integer"
	ValueTypeString  = "string"
	ValueTypeBoolean = "boolean"
)

// Measurement access. It is advisory: nothing enforces it.
const (
	MeasurementAccessRead      = "r"
	MeasurementAccessReadWrite = "rw"
)

// Measurement is one value a device of a given type reports.
type Measurement struct {
	Name string `json:"name"`
	Unit string `json:"unit,omitempty"`
	// Access is "r", the default, or "rw".
	Access string `json:"access,omitempty"`
	// Type is a ValueType, ValueTypeNumber when empty.
	Type     string   `json:"type,omitempty"`
	Required bool     `json:"required,omitempty"`
	Min      *float64 `json:"min,omitempty"`
	Max      *float64 `json:"max,omitempty"`
	Enum     []string `json:"enum,omitempty"`
}

// Command is one instruction a device of a given type accepts. Declaring one
// does not route it.
type Command struct {
	Name        string `json:"name"`
	Description string `json:"description,omitempty"`
	// Params maps the name of a parameter to its ValueType.
	Params map[string]string `json:"params,omitempty"`
}

// CapabilityDocument is what a version of a device type declares. It describes
// messages: nothing checks them, or a device, against it.
type CapabilityDocument struct {
	Measurements []Measurement `json:"measurements,omitempty"`
	Commands     []Command     `json:"commands,omitempty"`
}

// normalizeCapabilityDocument fills in defaults and rejects declarations that
// say nothing useful. Doing it twice changes nothing.
func normalizeCapabilityDocument(doc CapabilityDocument) (CapabilityDocument, error) {
	var out CapabilityDocument

	seen := make(map[string]struct{}, len(doc.Measurements))
	for _, measurement := range doc.Measurements {
		name := strings.TrimSpace(measurement.Name)
		if name == "" {
			return CapabilityDocument{}, errors.New("device type measurement has no name")
		}
		if _, duplicate := seen[name]; duplicate {
			return CapabilityDocument{}, fmt.Errorf("duplicate device type measurement %q", name)
		}
		seen[name] = struct{}{}

		declared := strings.TrimSpace(measurement.Type)
		if declared == "" {
			declared = ValueTypeNumber
		}
		valueType, err := normalizeValueType(declared)
		if err != nil {
			return CapabilityDocument{}, fmt.Errorf("measurement %q: %w", name, err)
		}
		access, err := normalizeAccess(measurement.Access)
		if err != nil {
			return CapabilityDocument{}, fmt.Errorf("measurement %q: %w", name, err)
		}
		if measurement.Min != nil && measurement.Max != nil && *measurement.Min > *measurement.Max {
			return CapabilityDocument{}, fmt.Errorf("measurement %q has min above max", name)
		}
		if len(measurement.Enum) > 0 && valueType != ValueTypeString {
			return CapabilityDocument{}, fmt.Errorf("measurement %q has enum but type %q, want %q", name, valueType, ValueTypeString)
		}

		out.Measurements = append(out.Measurements, Measurement{
			Name:     name,
			Unit:     strings.TrimSpace(measurement.Unit),
			Access:   access,
			Type:     valueType,
			Required: measurement.Required,
			Min:      copyFloat(measurement.Min),
			Max:      copyFloat(measurement.Max),
			Enum:     slices.Clone(measurement.Enum),
		})
	}

	seen = make(map[string]struct{}, len(doc.Commands))
	for _, command := range doc.Commands {
		name := strings.TrimSpace(command.Name)
		if name == "" {
			return CapabilityDocument{}, errors.New("device type command has no name")
		}
		if _, duplicate := seen[name]; duplicate {
			return CapabilityDocument{}, fmt.Errorf("duplicate device type command %q", name)
		}
		seen[name] = struct{}{}

		var params map[string]string
		if len(command.Params) > 0 {
			params = make(map[string]string, len(command.Params))
			for param, declared := range command.Params {
				param = strings.TrimSpace(param)
				if param == "" {
					return CapabilityDocument{}, fmt.Errorf("command %q has an unnamed parameter", name)
				}
				valueType, err := normalizeValueType(declared)
				if err != nil {
					return CapabilityDocument{}, fmt.Errorf("command %q parameter %q: %w", name, param, err)
				}
				params[param] = valueType
			}
		}

		out.Commands = append(out.Commands, Command{
			Name:        name,
			Description: strings.TrimSpace(command.Description),
			Params:      params,
		})
	}

	return out, nil
}

func normalizeValueType(valueType string) (string, error) {
	switch strings.ToLower(strings.TrimSpace(valueType)) {
	case ValueTypeNumber, "float", "double":
		return ValueTypeNumber, nil
	case ValueTypeInteger, "int":
		return ValueTypeInteger, nil
	case ValueTypeString, "text":
		return ValueTypeString, nil
	case ValueTypeBoolean, "bool":
		return ValueTypeBoolean, nil
	default:
		return "", fmt.Errorf("unsupported value type %q", valueType)
	}
}

func normalizeAccess(access string) (string, error) {
	switch strings.ToLower(strings.TrimSpace(access)) {
	case "", MeasurementAccessRead:
		return MeasurementAccessRead, nil
	case MeasurementAccessReadWrite:
		return MeasurementAccessReadWrite, nil
	default:
		return "", fmt.Errorf("unsupported access %q, want %q or %q", access, MeasurementAccessRead, MeasurementAccessReadWrite)
	}
}

func copyFloat(v *float64) *float64 {
	if v == nil {
		return nil
	}
	out := *v
	return &out
}
