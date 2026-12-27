// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

package timescale_test

import (
	"context"
	"math"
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

// The API refuses such values. Should one get here all the same, it must not
// take the caller's scope away with it.
func TestReadByUnusableValueKeepsScope(t *testing.T) {
	chanID, mine, theirs := testsutil.GenerateUUID(t), testsutil.GenerateUUID(t), testsutil.GenerateUUID(t)
	now := float64(time.Now().Unix())
	require.NoError(t, twriter.New(db).ConsumeBlocking(context.Background(), []senml.Message{
		{Channel: chanID, Publisher: mine, Protocol: mqttProt, Name: "a", Time: now, Value: &v},
		{Channel: chanID, Publisher: theirs, Protocol: mqttProt, Name: "b", Time: now + 1, Value: &v},
	}))
	scope := &readers.DeviceScope{PublisherIDs: []string{mine}, SelfPublisherIDs: []string{mine}}
	for _, value := range []float64{math.NaN(), math.Inf(1), math.Inf(-1)} {
		page, err := treader.New(db).ReadAll(chanID, readers.PageMetadata{Limit: 10, Value: &value, DeviceScope: scope})
		require.NoError(t, err)
		assert.Empty(t, page.Messages, "value %v", value)
		assert.Zero(t, page.Total, "value %v", value)
	}
}
