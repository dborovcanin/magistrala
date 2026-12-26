// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

package atom

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestNormalizeCapabilityDocument(t *testing.T) {
	low, high := 0.0, 100.0
	given := CapabilityDocument{
		Measurements: []Measurement{
			{Name: " temperature ", Unit: " Cel "},
			{Name: "level", Type: "int", Access: "RW", Min: &low, Max: &high, Required: true},
			{Name: "mode", Type: "text", Enum: []string{"auto", "manual"}},
		},
		Commands: []Command{{Name: "set_pump", Description: " Set it. ", Params: map[string]string{" running ": "bool"}}},
	}
	want := CapabilityDocument{
		Measurements: []Measurement{
			{Name: "temperature", Unit: "Cel", Type: ValueTypeNumber, Access: MeasurementAccessRead},
			{Name: "level", Type: ValueTypeInteger, Access: MeasurementAccessReadWrite, Min: &low, Max: &high, Required: true},
			{Name: "mode", Type: ValueTypeString, Access: MeasurementAccessRead, Enum: []string{"auto", "manual"}},
		},
		Commands: []Command{{Name: "set_pump", Description: "Set it.", Params: map[string]string{"running": ValueTypeBoolean}}},
	}
	once, err := normalizeCapabilityDocument(given)
	require.NoError(t, err)
	assert.Equal(t, want, once)
	twice, err := normalizeCapabilityDocument(once)
	require.NoError(t, err)
	assert.Equal(t, once, twice)
}

func TestNormalizeCapabilityDocumentRejects(t *testing.T) {
	low, high := 0.0, 100.0
	cases := map[string]CapabilityDocument{
		"measurement has no name":                    {Measurements: []Measurement{{Name: " "}}},
		`duplicate device type measurement "a"`:      {Measurements: []Measurement{{Name: "a"}, {Name: "a "}}},
		`unsupported value type "vector"`:            {Measurements: []Measurement{{Name: "a", Type: "vector"}}},
		`unsupported access "w"`:                     {Measurements: []Measurement{{Name: "a", Access: "w"}}},
		`measurement "a" has min above max`:          {Measurements: []Measurement{{Name: "a", Min: &high, Max: &low}}},
		`measurement "a" has enum but type "number"`: {Measurements: []Measurement{{Name: "a", Enum: []string{"x"}}}},
		"command has no name":                        {Commands: []Command{{}}},
		`duplicate device type command "a"`:          {Commands: []Command{{Name: "a"}, {Name: "a"}}},
		`command "a" has an unnamed parameter`:       {Commands: []Command{{Name: "a", Params: map[string]string{" ": "bool"}}}},
		`command "a" parameter "b"`:                  {Commands: []Command{{Name: "a", Params: map[string]string{"b": "vector"}}}},
	}
	for message, doc := range cases {
		_, err := normalizeCapabilityDocument(doc)
		assert.ErrorContains(t, err, message)
	}
}
