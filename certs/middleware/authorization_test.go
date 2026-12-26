// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

package middleware_test

import (
	"context"
	"net/http"
	"testing"

	"github.com/absmach/magistrala/certs"
	"github.com/absmach/magistrala/certs/middleware"
	"github.com/absmach/magistrala/certs/mocks"
	"github.com/absmach/magistrala/pkg/atom"
	"github.com/absmach/magistrala/pkg/atom/atomtest"
	"github.com/absmach/magistrala/pkg/authn"
	"github.com/absmach/magistrala/pkg/errors"
	svcerr "github.com/absmach/magistrala/pkg/errors/service"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

func TestAuthorization(t *testing.T) {
	server := atomtest.New(t)
	acme, err := server.Client().CreateWorkspace(t.Context(), atom.Workspace{Name: "Acme"})
	require.NoError(t, err)
	workspace := acme.ID
	ids := []string{}
	for _, name := range []string{"readable and managed", "readable", "hidden"} {
		device, err := server.Client().CreateDevice(t.Context(), atom.Device{Workspace: workspace, Name: name})
		require.NoError(t, err)
		ids = append(ids, device.ID)
	}
	mine, readable, hidden := ids[0], ids[1], ids[2]
	server.Allow("user", atom.ActionRead, atom.ModelDevice, mine)
	server.Allow("user", atom.ActionManageCredentials, atom.ModelDevice, mine)
	server.Allow("user", atom.ActionRead, atom.ModelDevice, readable)
	session := authn.Session{UserID: "user", WorkspaceID: workspace, Token: server.Token("user")}

	calls := []struct {
		name string
		// manages says that reading the device is not enough.
		manages bool
		call    func(svc certs.Service, device string) error
	}{
		{"IssueCert", true, func(svc certs.Service, device string) error {
			_, err := svc.IssueCert(t.Context(), session, device, "1h", nil, certs.SubjectOptions{})
			return err
		}},
		{"IssueFromCSR", true, func(svc certs.Service, device string) error {
			_, err := svc.IssueFromCSR(t.Context(), session, device, "1h", certs.CSR{})
			return err
		}},
		// The serial number of a certificate is the id of its device here.
		{"RenewCert", true, func(svc certs.Service, device string) error {
			_, err := svc.RenewCert(t.Context(), session, device)
			return err
		}},
		{"RevokeBySerial", true, func(svc certs.Service, device string) error {
			return svc.RevokeBySerial(t.Context(), session, device)
		}},
		{"RevokeAll", true, func(svc certs.Service, device string) error {
			return svc.RevokeAll(t.Context(), session, device)
		}},
		{"ViewCert", false, func(svc certs.Service, device string) error {
			_, err := svc.ViewCert(t.Context(), session, device)
			return err
		}},
		{"ListCerts", false, func(svc certs.Service, device string) error {
			_, err := svc.ListCerts(t.Context(), session, certs.PageMetadata{EntityID: device})
			return err
		}},
	}
	for _, tc := range calls {
		t.Run(tc.name, func(t *testing.T) {
			next := new(mocks.Service)
			next.On("GetEntityID", mock.Anything, mock.Anything).Return(func(_ context.Context, serial string) (string, error) { return serial, nil })
			next.On("IssueCert", mock.Anything, session, mine, "1h", mock.Anything, mock.Anything).Return(certs.Certificate{}, nil)
			next.On("IssueFromCSR", mock.Anything, session, mine, "1h", mock.Anything).Return(certs.Certificate{}, nil)
			next.On("RenewCert", mock.Anything, session, mine).Return(certs.Certificate{}, nil)
			next.On("RevokeBySerial", mock.Anything, session, mine).Return(nil)
			next.On("RevokeAll", mock.Anything, session, mine).Return(nil)
			next.On("ViewCert", mock.Anything, session, mock.Anything).Return(certs.Certificate{}, nil)
			next.On("ListCerts", mock.Anything, session, mock.Anything).Return(certs.CertificatePage{}, nil)
			svc := middleware.AuthorizationMiddleware(server.Client(), next)

			require.NoError(t, tc.call(svc, mine))
			next.AssertNumberOfCalls(t, tc.name, 1)
			if err := tc.call(svc, readable); tc.manages {
				assert.True(t, errors.Contains(err, svcerr.ErrAuthorization), "%v", err)
				next.AssertNumberOfCalls(t, tc.name, 1)
			} else {
				require.NoError(t, err)
			}
			before := len(next.Calls)
			assert.True(t, errors.Contains(tc.call(svc, hidden), svcerr.ErrAuthorization))
			server.Fail(http.StatusBadGateway)
			assert.True(t, errors.Contains(tc.call(svc, mine), svcerr.ErrUnavailable))
			server.Fail(0)
			for _, call := range next.Calls[before:] {
				assert.Equal(t, "GetEntityID", call.Method)
			}
		})
	}

	t.Run("ListCerts of every device", func(t *testing.T) {
		next := new(mocks.Service)
		next.On("ListCerts", mock.Anything, session, mock.MatchedBy(func(pm certs.PageMetadata) bool {
			return assert.ElementsMatch(t, []string{mine, readable}, pm.EntityIDs)
		})).Return(certs.CertificatePage{}, nil)
		svc := middleware.AuthorizationMiddleware(server.Client(), next)
		_, err := svc.ListCerts(t.Context(), session, certs.PageMetadata{Limit: 10})
		require.NoError(t, err)
		next.AssertNumberOfCalls(t, "ListCerts", 1)

		server.Fail(http.StatusBadGateway)
		defer server.Fail(0)
		_, err = svc.ListCerts(t.Context(), session, certs.PageMetadata{Limit: 10})
		assert.True(t, errors.Contains(err, svcerr.ErrUnavailable), "%v", err)
	})
}
