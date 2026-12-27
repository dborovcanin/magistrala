// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

package timescale_test

import (
	"context"
	"testing"
	"time"

	twriter "github.com/absmach/magistrala/consumers/writers/timescale"
	"github.com/absmach/magistrala/pkg/testsutil"
	"github.com/absmach/magistrala/pkg/transformers/senml"
	"github.com/absmach/magistrala/readers"
	treader "github.com/absmach/magistrala/readers/timescale"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// 0 and false are values like any other, and can be looked for.
func TestReadByZeroAndFalse(t *testing.T) {
	chanID, publisher := testsutil.GenerateUUID(t), testsutil.GenerateUUID(t)
	now := float64(time.Now().Unix())
	msg := func(i int, value *float64, boolValue *bool) senml.Message {
		return senml.Message{
			Channel: chanID, Publisher: publisher, Protocol: mqttProt, Name: "reading",
			Time: now + float64(i), Value: value, BoolValue: boolValue,
		}
	}
	below, zero, above := msg(0, new(-1.5), nil), msg(1, new(0.0), nil), msg(2, new(1.5), nil)
	off, on := msg(3, nil, new(false)), msg(4, nil, new(true))
	all := []senml.Message{below, zero, above, off, on}
	require.NoError(t, twriter.New(db).ConsumeBlocking(context.Background(), all))

	cases := []struct {
		desc     string
		pageMeta readers.PageMetadata
		expected []senml.Message
	}{
		{"no value is no filter", readers.PageMetadata{}, all},
		{"zero", readers.PageMetadata{Value: new(0.0)}, []senml.Message{zero}},
		{"above zero", readers.PageMetadata{Value: new(0.0), Comparator: readers.GreaterThanKey}, []senml.Message{above}},
		{"zero at most", readers.PageMetadata{Value: new(0.0), Comparator: readers.LowerThanEqualKey}, []senml.Message{below, zero}},
		{"off", readers.PageMetadata{BoolValue: new(false)}, []senml.Message{off}},
		{"on", readers.PageMetadata{BoolValue: new(true)}, []senml.Message{on}},
	}
	for _, tc := range cases {
		t.Run(tc.desc, func(t *testing.T) {
			tc.pageMeta.Limit = 10
			page, err := treader.New(db).ReadAll(chanID, tc.pageMeta)
			require.NoError(t, err)
			assert.ElementsMatch(t, fromSenml(tc.expected), page.Messages)
			assert.Equal(t, uint64(len(tc.expected)), page.Total)
		})
	}
}
