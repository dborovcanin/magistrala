// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

package atom

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"time"
)

// Models of the app in app/schema.
const (
	ModelWorkspace         = "Workspace"
	ModelDevice            = "Device"
	ModelDeviceType        = "DeviceType"
	ModelDeviceTypeVersion = "DeviceTypeVersion"
	ModelGatewayLink       = "GatewayLink"
	ModelChannel           = "Channel"
	ModelGroup             = "Group"
	ModelTeam              = "Team"
	ModelTeamMember        = "TeamMember"
)

// Actions of the app's rules that Magistrala asks about.
const (
	ActionRead              = "read"
	ActionUpdate            = "update"
	ActionManageCredentials = "manage_credentials"
	ActionManageEnrollments = "manage_enrollments"
	ActionPublish           = "publish"
	ActionSubscribe         = "subscribe"
	ActionReadMessages      = "read_messages"
)

// Filter operators.
const (
	OpEqual = "eq"
	OpIn    = "in"
)

const (
	keyModel  = "model"
	keyTenant = "tenant_id"
	keyID     = "id"
	keyName   = "name"
	keyStatus = "status"
	keyLimit  = "limit"
	keyOffset = "offset"
	keyAction = "action"
)

const (
	pageSize  = 500
	maxWrites = 100
)

// Object is the record an action is taken on.
type Object struct {
	Model string
	ID    string
}

// Filter keeps the records whose Field matches. OpIn takes Values.
type Filter struct {
	Field  string `json:"field"`
	Op     string `json:"op"`
	Value  any    `json:"value,omitempty"`
	Values []any  `json:"values,omitempty"`
}

// Equal keeps the records whose field is value.
func Equal(field string, value any) Filter {
	return Filter{Field: field, Op: OpEqual, Value: value}
}

// AnyOf keeps the records whose field is one of values.
func AnyOf(field string, values []string) Filter {
	f := Filter{Field: field, Op: OpIn, Values: make([]any, 0, len(values))}
	for _, v := range values {
		f.Values = append(f.Values, v)
	}
	return f
}

// Query selects records of one model. Records come in the order of their id,
// or of the Sort field. A Limit of zero takes them all.
type Query struct {
	Search  string
	Filters []Filter
	Sort    string
	Desc    bool
	Limit   uint64
	Offset  uint64
}

// Page is a part of a listing. Total counts every match the caller may read.
type Page[T any] struct {
	Items []T    `json:"items"`
	Total uint64 `json:"total"`
}

type sortBy struct {
	Field string `json:"field"`
	Desc  bool   `json:"desc,omitempty"`
}

type after struct {
	ID   string `json:"id"`
	Sort any    `json:"sort,omitempty"`
}

type listRequest struct {
	Model   string   `json:"model"`
	Tenant  string   `json:"tenant_id,omitempty"`
	Search  string   `json:"search,omitempty"`
	Filters []Filter `json:"filters,omitempty"`
	Sort    *sortBy  `json:"sort,omitempty"`
	Limit   uint64   `json:"limit"`
	After   *after   `json:"after,omitempty"`
	Total   bool     `json:"total"`
}

// List returns the records of model the caller may read in workspace.
//
// Atom pages by the last record seen, so an offset is walked over: it costs
// what the skipped records cost.
func List[T any](ctx context.Context, c *Client, workspace, model string, q Query) (Page[T], error) {
	req := listRequest{Model: model, Tenant: workspace, Search: q.Search, Filters: q.Filters, Total: true}
	if q.Sort != "" {
		req.Sort = &sortBy{Field: q.Sort, Desc: q.Desc}
	}
	out := Page[T]{Items: []T{}}
	for seen := uint64(0); ; {
		req.Limit = pageSize
		if q.Limit > 0 {
			req.Limit = min(pageSize, q.Offset+q.Limit-seen)
		}
		var page Page[json.RawMessage]
		if err := c.call(ctx, http.MethodPost, "/app/list", nil, req, &page); err != nil {
			return Page[T]{}, err
		}
		if req.Total {
			out.Total = page.Total
			req.Total = false
		}
		for _, raw := range page.Items {
			if seen++; seen <= q.Offset {
				continue
			}
			var item T
			if err := json.Unmarshal(raw, &item); err != nil {
				return Page[T]{}, err
			}
			out.Items = append(out.Items, item)
		}
		if len(page.Items) == 0 || seen >= out.Total || (q.Limit > 0 && seen >= q.Offset+q.Limit) {
			return out, nil
		}
		var last map[string]any
		if err := json.Unmarshal(page.Items[len(page.Items)-1], &last); err != nil {
			return Page[T]{}, err
		}
		id, _ := last[keyID].(string)
		req.After = &after{ID: id}
		if q.Sort != "" {
			req.After.Sort = last[q.Sort]
		}
	}
}

// Get returns one record. It is not found when the caller may not read it.
func Get[T any](ctx context.Context, c *Client, workspace, model, id string) (T, error) {
	var out T
	err := c.call(ctx, http.MethodPost, "/app/get", nil, map[string]any{
		keyModel: model, keyTenant: omitEmpty(workspace), keyID: id,
	}, &out)
	return out, err
}

// Write is one change of Client.Write. Values that name a record may be a
// Created, for a record an earlier change of the same call makes. The value of
// a JSON field is its text: see jsonText.
type Write struct {
	Op     string         `json:"op"`
	Model  string         `json:"model"`
	ID     string         `json:"id,omitempty"`
	Values map[string]any `json:"values,omitempty"`
	Field  string         `json:"field,omitempty"`
	Member string         `json:"member,omitempty"`
	Remove bool           `json:"remove,omitempty"`
}

// Created names the record that the change at this index makes.
type Created struct {
	Index int `json:"created"`
}

// CreateRecord makes a record.
func CreateRecord(model string, values map[string]any) Write {
	return Write{Op: "create", Model: model, Values: values}
}

// UpdateRecord changes the given fields of a record.
func UpdateRecord(model, id string, values map[string]any) Write {
	return Write{Op: "update", Model: model, ID: id, Values: values}
}

// DeleteRecord removes a record.
func DeleteRecord(model, id string) Write {
	return Write{Op: "delete", Model: model, ID: id}
}

// AddMember puts member in a set of a record, or takes it out with remove.
func AddMember(model, id, field, member string, remove bool) Write {
	return Write{Op: "members", Model: model, ID: id, Field: field, Member: member, Remove: remove}
}

// Write makes every change, or none of them, and returns the id each is about.
func (c *Client) Write(ctx context.Context, workspace string, writes ...Write) ([]string, error) {
	switch {
	case len(writes) == 0:
		return nil, nil
	case len(writes) > maxWrites:
		return nil, badRequest("too many changes for one write")
	}
	var out struct {
		Items []struct {
			ID string `json:"id"`
		} `json:"items"`
	}
	err := c.call(ctx, http.MethodPost, "/app/write", nil, map[string]any{
		keyTenant: omitEmpty(workspace), "writes": writes,
	}, &out)
	if err != nil {
		return nil, err
	}
	ids := make([]string, 0, len(out.Items))
	for _, item := range out.Items {
		ids = append(ids, item.ID)
	}
	return ids, nil
}

func (c *Client) create(ctx context.Context, workspace, model string, values map[string]any) (string, error) {
	ids, err := c.Write(ctx, workspace, CreateRecord(model, values))
	if err != nil {
		return "", err
	}
	if len(ids) != 1 {
		return "", errors.New("atom answered a create without an id")
	}
	return ids[0], nil
}

// Members returns the ids in a set of a record.
func (c *Client) Members(ctx context.Context, workspace, model, id, field string) ([]string, error) {
	query := url.Values{keyModel: {model}, keyID: {id}, "field": {field}, keyLimit: {"500"}}
	setQuery(query, keyTenant, workspace)
	ids := []string{}
	for {
		var out struct {
			Items []struct {
				ID string `json:"id"`
			} `json:"items"`
			Next string `json:"next"`
		}
		if err := c.call(ctx, http.MethodGet, "/app/members", query, nil, &out); err != nil {
			return nil, err
		}
		for _, item := range out.Items {
			ids = append(ids, item.ID)
		}
		if out.Next == "" {
			return ids, nil
		}
		query.Set("after", out.Next)
	}
}

// Check reports whether the caller may do action on object.
func (c *Client) Check(ctx context.Context, workspace, action string, object Object) (bool, error) {
	var out struct {
		Allowed bool `json:"allowed"`
	}
	err := c.call(ctx, http.MethodPost, "/app/check", nil, map[string]any{
		keyModel: object.Model, keyTenant: omitEmpty(workspace), keyID: object.ID, keyAction: action,
	}, &out)
	// Whoever is in no way part of the workspace is refused the question too.
	if IsForbidden(err) {
		return false, nil
	}
	return out.Allowed, err
}

// Decision is Atom's answer to a question about access, and why.
type Decision struct {
	Allowed bool   `json:"allowed"`
	Reason  string `json:"reason,omitempty"`
}

// CheckSubject reports whether somebody else may do action on object. The
// caller needs the right to ask, which is `check_access`.
func (c *Client) CheckSubject(ctx context.Context, workspace, subject, action string, object Object) (Decision, error) {
	var out Decision
	err := c.call(ctx, http.MethodPost, "/authz/check", nil, map[string]any{
		"subject_id": subject, keyModel: object.Model, keyID: object.ID, keyAction: action, keyTenant: omitEmpty(workspace),
	}, &out)
	return out, err
}

// AuthorizedIDs returns every record of model that subject may do action on.
// Callers may always ask about themselves.
func (c *Client) AuthorizedIDs(ctx context.Context, workspace, subject, model, action string) ([]string, error) {
	req := map[string]any{
		"subject_id": subject, keyModel: model, keyAction: action, keyTenant: omitEmpty(workspace), keyLimit: pageSize,
	}
	ids := []string{}
	for {
		var out struct {
			IDs       []string `json:"ids"`
			NextAfter string   `json:"next_after"`
		}
		if err := c.call(ctx, http.MethodPost, "/authz/authorized-ids", nil, req, &out); err != nil {
			return nil, err
		}
		ids = append(ids, out.IDs...)
		if out.NextAfter == "" {
			return ids, nil
		}
		req["after"] = out.NextAfter
	}
}

// Timestamp is a time the app keeps as seconds since 1970. It reads and writes
// JSON as RFC 3339, and also reads the seconds.
type Timestamp struct{ time.Time }

// UnmarshalJSON implements json.Unmarshaler.
func (t *Timestamp) UnmarshalJSON(data []byte) error {
	var seconds int64
	if err := json.Unmarshal(data, &seconds); err == nil {
		t.Time = time.Time{}
		if seconds != 0 {
			t.Time = time.Unix(seconds, 0).UTC()
		}
		return nil
	}
	return t.Time.UnmarshalJSON(data)
}

// jsonText is how a JSON field is written, and null how it is cleared. Atom
// answers it as the value itself.
func jsonText(raw json.RawMessage) any {
	if len(raw) == 0 || string(raw) == "null" {
		return nil
	}
	return string(raw)
}

func omitEmpty(v string) any {
	if v == "" {
		return nil
	}
	return v
}

func setQuery(q url.Values, key, value string) {
	if value != "" {
		q.Set(key, value)
	}
}

func setValue(values map[string]any, key, value string) {
	if value != "" {
		values[key] = value
	}
}
