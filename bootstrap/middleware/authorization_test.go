// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

package middleware_test

import (
	"context"
	"net/http"
	"reflect"
	"testing"

	"github.com/absmach/magistrala/bootstrap"
	"github.com/absmach/magistrala/bootstrap/middleware"
	"github.com/absmach/magistrala/bootstrap/mocks"
	"github.com/absmach/magistrala/pkg/atom"
	"github.com/absmach/magistrala/pkg/atom/atomtest"
	"github.com/absmach/magistrala/pkg/authn"
	"github.com/absmach/magistrala/pkg/errors"
	svcerr "github.com/absmach/magistrala/pkg/errors/service"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
)

// TestAuthorization goes through every method of the service, so one added
// later without a check fails here.
func TestAuthorization(t *testing.T) {
	const workspace = "workspace"
	server := atomtest.New(t)
	server.Allow("operator", atom.ActionManageEnrollments, atom.ModelWorkspace, workspace)
	server.Allow("viewer", atom.ActionRead, atom.ModelWorkspace, workspace)
	open := map[string]bool{"Bootstrap": true, "IssueBootstrapChallenge": true}

	service := reflect.TypeFor[bootstrap.Service]()
	for i := range service.NumMethod() {
		method := service.Method(i)
		t.Run(method.Name, func(t *testing.T) {
			next := new(mocks.Service)
			svc := reflect.ValueOf(middleware.AuthorizationMiddleware(next, server.Client()))

			call := func(user, workspace string) error {
				args, matchers := []reflect.Value{}, []any{}
				for j := range method.Type.NumIn() {
					value := reflect.Zero(method.Type.In(j))
					switch value.Type() {
					case reflect.TypeFor[context.Context]():
						value = reflect.ValueOf(t.Context())
					case reflect.TypeFor[authn.Session]():
						value = reflect.ValueOf(authn.Session{UserID: user, WorkspaceID: workspace, Token: server.Token(user)})
					}
					args, matchers = append(args, value), append(matchers, mock.Anything)
				}
				results := []any{}
				for j := range method.Type.NumOut() - 1 {
					results = append(results, reflect.Zero(method.Type.Out(j)).Interface())
				}
				next.On(method.Name, matchers...).Return(append(results, nil)...)
				out := svc.MethodByName(method.Name).Call(args)
				err, _ := out[len(out)-1].Interface().(error)
				return err
			}

			assert.NoError(t, call("operator", workspace))
			next.AssertNumberOfCalls(t, method.Name, 1)
			if open[method.Name] {
				return
			}
			assert.True(t, errors.Contains(call("viewer", workspace), svcerr.ErrAuthorization))
			assert.True(t, errors.Contains(call("operator", "another workspace"), svcerr.ErrAuthorization))
			server.Fail(http.StatusBadGateway)
			defer server.Fail(0)
			assert.True(t, errors.Contains(call("operator", workspace), svcerr.ErrUnavailable))
			next.AssertNumberOfCalls(t, method.Name, 1)
		})
	}
}
