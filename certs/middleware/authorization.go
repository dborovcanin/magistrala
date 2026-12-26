// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

package middleware

import (
	"context"

	"github.com/absmach/magistrala/certs"
	"github.com/absmach/magistrala/pkg/atom"
	"github.com/absmach/magistrala/pkg/authn"
)

var _ certs.Service = (*authorizationMiddleware)(nil)

type authorizationMiddleware struct {
	atom *atom.Client
	svc  certs.Service
}

// AuthorizationMiddleware decides about a certificate by the device it was
// issued to: whoever may read the device sees its certificates, and whoever may
// manage its credentials issues, renews and revokes them.
func AuthorizationMiddleware(client *atom.Client, svc certs.Service) certs.Service {
	return &authorizationMiddleware{atom: client, svc: svc}
}

func (am *authorizationMiddleware) RenewCert(ctx context.Context, session authn.Session, serialNumber string) (certs.Certificate, error) {
	if err := am.authorizeSerial(ctx, session, atom.ActionManageCredentials, serialNumber); err != nil {
		return certs.Certificate{}, err
	}
	return am.svc.RenewCert(ctx, session, serialNumber)
}

func (am *authorizationMiddleware) RevokeBySerial(ctx context.Context, session authn.Session, serialNumber string) error {
	if err := am.authorizeSerial(ctx, session, atom.ActionManageCredentials, serialNumber); err != nil {
		return err
	}
	return am.svc.RevokeBySerial(ctx, session, serialNumber)
}

func (am *authorizationMiddleware) RevokeAll(ctx context.Context, session authn.Session, entityID string) error {
	if err := am.authorize(ctx, session, atom.ActionManageCredentials, entityID); err != nil {
		return err
	}
	return am.svc.RevokeAll(ctx, session, entityID)
}

func (am *authorizationMiddleware) IssueCert(ctx context.Context, session authn.Session, entityID, ttl string, ipAddrs []string, options certs.SubjectOptions) (certs.Certificate, error) {
	if err := am.authorize(ctx, session, atom.ActionManageCredentials, entityID); err != nil {
		return certs.Certificate{}, err
	}
	return am.svc.IssueCert(ctx, session, entityID, ttl, ipAddrs, options)
}

func (am *authorizationMiddleware) IssueFromCSR(ctx context.Context, session authn.Session, entityID, ttl string, csr certs.CSR) (certs.Certificate, error) {
	if err := am.authorize(ctx, session, atom.ActionManageCredentials, entityID); err != nil {
		return certs.Certificate{}, err
	}
	return am.svc.IssueFromCSR(ctx, session, entityID, ttl, csr)
}

func (am *authorizationMiddleware) ViewCert(ctx context.Context, session authn.Session, serialNumber string) (certs.Certificate, error) {
	if err := am.authorizeSerial(ctx, session, atom.ActionRead, serialNumber); err != nil {
		return certs.Certificate{}, err
	}
	return am.svc.ViewCert(ctx, session, serialNumber)
}

// ListCerts names the devices to list. Without one in the request, these are
// all the devices of the workspace that the caller may read.
func (am *authorizationMiddleware) ListCerts(ctx context.Context, session authn.Session, pm certs.PageMetadata) (certs.CertificatePage, error) {
	if pm.EntityID != "" {
		if err := am.authorize(ctx, session, atom.ActionRead, pm.EntityID); err != nil {
			return certs.CertificatePage{}, err
		}
		pm.EntityIDs = []string{pm.EntityID}
		return am.svc.ListCerts(ctx, session, pm)
	}
	ids, err := am.atom.WithToken(session.Token).AuthorizedIDs(ctx, session.WorkspaceID, session.UserID, atom.ModelDevice, atom.ActionRead)
	if err != nil {
		return certs.CertificatePage{}, atom.ServiceError(err)
	}
	pm.EntityIDs = ids
	return am.svc.ListCerts(ctx, session, pm)
}

// The calls below have no session: they are public, as revocation lists are,
// or the API asks for the secret of the service.

func (am *authorizationMiddleware) GetEntityID(ctx context.Context, serialNumber string) (string, error) {
	return am.svc.GetEntityID(ctx, serialNumber)
}

func (am *authorizationMiddleware) OCSP(ctx context.Context, serialNumber string, ocspRequestDER []byte) ([]byte, error) {
	return am.svc.OCSP(ctx, serialNumber, ocspRequestDER)
}

func (am *authorizationMiddleware) GenerateCRL(ctx context.Context) ([]byte, error) {
	return am.svc.GenerateCRL(ctx)
}

func (am *authorizationMiddleware) RetrieveCAChain(ctx context.Context) (certs.Certificate, error) {
	return am.svc.RetrieveCAChain(ctx)
}

func (am *authorizationMiddleware) IssueFromCSRInternal(ctx context.Context, entityID, ttl string, csr certs.CSR) (certs.Certificate, error) {
	return am.svc.IssueFromCSRInternal(ctx, entityID, ttl, csr)
}

func (am *authorizationMiddleware) authorize(ctx context.Context, session authn.Session, action, deviceID string) error {
	device := atom.Object{Model: atom.ModelDevice, ID: deviceID}
	return am.atom.WithToken(session.Token).Authorize(ctx, session.WorkspaceID, action, device)
}

func (am *authorizationMiddleware) authorizeSerial(ctx context.Context, session authn.Session, action, serialNumber string) error {
	deviceID, err := am.svc.GetEntityID(ctx, serialNumber)
	if err != nil {
		return err
	}
	return am.authorize(ctx, session, action, deviceID)
}
