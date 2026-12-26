// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// Package retry repeats what fails while something else is still starting.
package retry

import (
	"context"
	"time"
)

const (
	firstWait = 500 * time.Millisecond
	maxWait   = 15 * time.Second
)

// Until calls try until it succeeds or ctx ends, and waits longer after each
// failure. Failed, unless nil, is told of every failure and the wait after it.
// It returns an error only when ctx ended first: the last one try returned.
func Until(ctx context.Context, try func() error, failed func(err error, wait time.Duration)) error {
	for wait := firstWait; ; wait = min(2*wait, maxWait) {
		err := try()
		if err == nil {
			return nil
		}
		if failed != nil {
			failed(err, wait)
		}
		timer := time.NewTimer(wait)
		select {
		case <-ctx.Done():
			timer.Stop()
			return err
		case <-timer.C:
		}
	}
}
