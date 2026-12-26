// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

package atom

import (
	"context"
	"errors"
	"net/http"

	mgerrors "github.com/absmach/magistrala/pkg/errors"
	svcerr "github.com/absmach/magistrala/pkg/errors/service"
)

// Authorize returns nil when the caller may do action on object, and an error
// for Magistrala's APIs otherwise: "not allowed" is svcerr.ErrAuthorization,
// and no answer from Atom is svcerr.ErrUnavailable.
func (c *Client) Authorize(ctx context.Context, workspace, action string, object Object) error {
	allowed, err := c.Check(ctx, workspace, action, object)
	if err != nil {
		return ServiceError(err)
	}
	if !allowed {
		return svcerr.ErrAuthorization
	}
	return nil
}

// ServiceError turns what Atom answered into an error for Magistrala's APIs.
func ServiceError(err error) error {
	if errors.Is(err, ErrUnavailable) {
		return mgerrors.Wrap(svcerr.ErrUnavailable, err)
	}
	var answer Error
	if !errors.As(err, &answer) {
		return err
	}
	switch answer.StatusCode {
	case http.StatusBadRequest:
		return mgerrors.NewRequestErrorWithErr(answer.Message, err)
	case http.StatusUnauthorized:
		return mgerrors.Wrap(svcerr.ErrAuthentication, err)
	case http.StatusForbidden:
		return mgerrors.Wrap(svcerr.ErrAuthorization, err)
	case http.StatusNotFound:
		return mgerrors.Wrap(svcerr.ErrNotFound, err)
	case http.StatusConflict:
		return mgerrors.Wrap(svcerr.ErrConflict, err)
	default:
		return err
	}
}
