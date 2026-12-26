// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

package retry_test

import (
	"context"
	"errors"
	"testing"
	"testing/synctest"
	"time"

	"github.com/absmach/magistrala/pkg/retry"
	"github.com/stretchr/testify/assert"
)

var errDown = errors.New("down")

func TestUntilWaitsLongerAfterEachFailure(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var waits []time.Duration
		left := 7
		err := retry.Until(t.Context(), func() error {
			if left == 0 {
				return nil
			}
			left--
			return errDown
		}, func(err error, wait time.Duration) {
			assert.ErrorIs(t, err, errDown)
			waits = append(waits, wait)
		})
		assert.NoError(t, err)
		assert.Equal(t, []time.Duration{
			500 * time.Millisecond, time.Second, 2 * time.Second, 4 * time.Second,
			8 * time.Second, 15 * time.Second, 15 * time.Second,
		}, waits)
	})
}

func TestUntilStopsWithItsContext(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		ctx, cancel := context.WithTimeout(t.Context(), 3*time.Second)
		defer cancel()
		calls := 0
		err := retry.Until(ctx, func() error { calls++; return errDown }, nil)
		assert.ErrorIs(t, err, errDown)
		assert.Equal(t, 3, calls)
	})
}
