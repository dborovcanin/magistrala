// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

package middleware

import (
	"context"

	"github.com/absmach/magistrala/bootstrap"
	"github.com/absmach/magistrala/pkg/atom"
	"github.com/absmach/magistrala/pkg/authn"
)

var _ bootstrap.Service = (*authorizationMiddleware)(nil)

type authorizationMiddleware struct {
	svc  bootstrap.Service
	atom *atom.Client
}

// AuthorizationMiddleware lets only those manage enrollments and profiles who
// may do so in the workspace. An enrollment holds the keys of a device, so
// seeing one takes the same right as changing one.
//
// It decides about the workspace alone. The service finds nothing outside the
// workspace of the session, which keeps the ids of another one out of reach.
func AuthorizationMiddleware(svc bootstrap.Service, client *atom.Client) bootstrap.Service {
	return &authorizationMiddleware{svc: svc, atom: client}
}

func (am *authorizationMiddleware) authorize(ctx context.Context, session authn.Session) error {
	workspace := atom.Object{Model: atom.ModelWorkspace, ID: session.WorkspaceID}
	return am.atom.WithToken(session.Token).Authorize(ctx, session.WorkspaceID, atom.ActionManageEnrollments, workspace)
}

func (am *authorizationMiddleware) Add(ctx context.Context, session authn.Session, token string, cfg bootstrap.Config) (bootstrap.Config, error) {
	if err := am.authorize(ctx, session); err != nil {
		return bootstrap.Config{}, err
	}
	return am.svc.Add(ctx, session, token, cfg)
}

func (am *authorizationMiddleware) View(ctx context.Context, session authn.Session, id string) (bootstrap.Config, error) {
	if err := am.authorize(ctx, session); err != nil {
		return bootstrap.Config{}, err
	}
	return am.svc.View(ctx, session, id)
}

func (am *authorizationMiddleware) Update(ctx context.Context, session authn.Session, cfg bootstrap.Config) error {
	if err := am.authorize(ctx, session); err != nil {
		return err
	}
	return am.svc.Update(ctx, session, cfg)
}

func (am *authorizationMiddleware) UpdateCert(ctx context.Context, session authn.Session, id, clientCert, clientKey, caCert string) (bootstrap.Config, error) {
	if err := am.authorize(ctx, session); err != nil {
		return bootstrap.Config{}, err
	}
	return am.svc.UpdateCert(ctx, session, id, clientCert, clientKey, caCert)
}

func (am *authorizationMiddleware) List(ctx context.Context, session authn.Session, filter bootstrap.Filter, offset, limit uint64) (bootstrap.ConfigsPage, error) {
	if err := am.authorize(ctx, session); err != nil {
		return bootstrap.ConfigsPage{}, err
	}
	return am.svc.List(ctx, session, filter, offset, limit)
}

func (am *authorizationMiddleware) Remove(ctx context.Context, session authn.Session, id string) error {
	if err := am.authorize(ctx, session); err != nil {
		return err
	}
	return am.svc.Remove(ctx, session, id)
}

// IssueBootstrapChallenge starts the proof that Bootstrap checks.
func (am *authorizationMiddleware) IssueBootstrapChallenge(ctx context.Context, externalID string) (bootstrap.BootstrapChallengeResponse, error) {
	return am.svc.IssueBootstrapChallenge(ctx, externalID)
}

// Bootstrap is for devices, which have no session yet. They prove who they are with
// the key of their enrollment.
func (am *authorizationMiddleware) Bootstrap(ctx context.Context, externalID string, proof bootstrap.DeviceBootstrapProof) (bootstrap.Config, error) {
	return am.svc.Bootstrap(ctx, externalID, proof)
}

func (am *authorizationMiddleware) EnableConfig(ctx context.Context, session authn.Session, id string) (bootstrap.Config, error) {
	if err := am.authorize(ctx, session); err != nil {
		return bootstrap.Config{}, err
	}
	return am.svc.EnableConfig(ctx, session, id)
}

func (am *authorizationMiddleware) DisableConfig(ctx context.Context, session authn.Session, id string) (bootstrap.Config, error) {
	if err := am.authorize(ctx, session); err != nil {
		return bootstrap.Config{}, err
	}
	return am.svc.DisableConfig(ctx, session, id)
}

func (am *authorizationMiddleware) CreateProfile(ctx context.Context, session authn.Session, p bootstrap.Profile) (bootstrap.Profile, error) {
	if err := am.authorize(ctx, session); err != nil {
		return bootstrap.Profile{}, err
	}
	return am.svc.CreateProfile(ctx, session, p)
}

func (am *authorizationMiddleware) ViewProfile(ctx context.Context, session authn.Session, profileID string) (bootstrap.Profile, error) {
	if err := am.authorize(ctx, session); err != nil {
		return bootstrap.Profile{}, err
	}
	return am.svc.ViewProfile(ctx, session, profileID)
}

func (am *authorizationMiddleware) UpdateProfile(ctx context.Context, session authn.Session, p bootstrap.Profile) (bootstrap.Profile, error) {
	if err := am.authorize(ctx, session); err != nil {
		return bootstrap.Profile{}, err
	}
	return am.svc.UpdateProfile(ctx, session, p)
}

func (am *authorizationMiddleware) ListProfiles(ctx context.Context, session authn.Session, offset, limit uint64, name string) (bootstrap.ProfilesPage, error) {
	if err := am.authorize(ctx, session); err != nil {
		return bootstrap.ProfilesPage{}, err
	}
	return am.svc.ListProfiles(ctx, session, offset, limit, name)
}

func (am *authorizationMiddleware) DeleteProfile(ctx context.Context, session authn.Session, profileID string) error {
	if err := am.authorize(ctx, session); err != nil {
		return err
	}
	return am.svc.DeleteProfile(ctx, session, profileID)
}

func (am *authorizationMiddleware) AssignProfile(ctx context.Context, session authn.Session, configID, profileID string) error {
	if err := am.authorize(ctx, session); err != nil {
		return err
	}
	return am.svc.AssignProfile(ctx, session, configID, profileID)
}

func (am *authorizationMiddleware) BindResources(ctx context.Context, session authn.Session, token, configID string, bindings []bootstrap.BindingRequest) error {
	if err := am.authorize(ctx, session); err != nil {
		return err
	}
	return am.svc.BindResources(ctx, session, token, configID, bindings)
}

func (am *authorizationMiddleware) ListBindings(ctx context.Context, session authn.Session, configID string) ([]bootstrap.BindingSnapshot, error) {
	if err := am.authorize(ctx, session); err != nil {
		return nil, err
	}
	return am.svc.ListBindings(ctx, session, configID)
}

func (am *authorizationMiddleware) RefreshBindings(ctx context.Context, session authn.Session, token, configID string) error {
	if err := am.authorize(ctx, session); err != nil {
		return err
	}
	return am.svc.RefreshBindings(ctx, session, token, configID)
}
