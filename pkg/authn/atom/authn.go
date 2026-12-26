// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

package atom

import (
	"context"

	atomcore "github.com/absmach/magistrala/pkg/atom"
	"github.com/absmach/magistrala/pkg/authn"
	"github.com/absmach/magistrala/pkg/errors"
	svcerr "github.com/absmach/magistrala/pkg/errors/service"
)

type authentication struct {
	verifier *atomcore.TokenVerifier
}

var _ authn.Authentication = (*authentication)(nil)

// NewAuthentication checks tokens with the Atom that the environment names.
func NewAuthentication() authn.Authentication {
	return New(atomcore.LoadConfig())
}

// New checks tokens with the Atom that cfg names.
func New(cfg atomcore.Config) authn.Authentication {
	return authentication{verifier: atomcore.NewTokenVerifier(cfg)}
}

func (a authentication) Authenticate(ctx context.Context, token string) (authn.Session, error) {
	claims, err := a.verifier.VerifyTokenClaims(ctx, token)
	if errors.Contains(err, atomcore.ErrUnavailable) {
		return authn.Session{}, errors.Wrap(svcerr.ErrUnavailable, err)
	}
	if err != nil {
		return authn.Session{}, errors.Wrap(svcerr.ErrAuthentication, err)
	}
	return authn.Session{
		Type:        authn.AccessToken,
		UserID:      claims.SubjectID,
		WorkspaceID: claims.TenantID,
		Role:        authn.UserRole,
		Verified:    true,
		Token:       token,
	}, nil
}
