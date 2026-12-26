// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// Package atomtest is a stand-in for Atom in tests. It keeps records and
// answers in Atom's words, and knows nothing of access rules: a test says who
// may do what with Allow, and everything else is up to the caller's token.
//
// The tests of package atom run against it and against a real Atom, which is
// what keeps the two alike.
package atomtest

import (
	"cmp"
	"encoding/json"
	"fmt"
	"maps"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/absmach/magistrala/pkg/atom"
	"github.com/gofrs/uuid/v5"
)

// AdminToken is the token of a platform administrator, who may do everything.
const AdminToken = "atom_admin"

// Record is a record as Atom answers it.
type Record = map[string]any

const (
	keyID     = "id"
	keyTenant = "tenant_id"
	keyName   = "name"
	keyStatus = "status"
)

// unique is what no two records of a model in one workspace share.
var unique = map[string][]string{
	atom.ModelChannel:           {"route"},
	atom.ModelDeviceType:        {"key"},
	atom.ModelDeviceTypeVersion: {"deviceType", "version"},
	atom.ModelGatewayLink:       {"device", "gateway"},
}

var defaults = map[string]Record{
	atom.ModelChannel:           {"enabled": true},
	atom.ModelDeviceType:        {keyStatus: atom.DeviceTypeStatusActive},
	atom.ModelDeviceTypeVersion: {keyStatus: atom.DeviceTypeVersionStatusActive},
}

var required = map[string][]string{
	atom.ModelChannel:           {keyName},
	atom.ModelGroup:             {keyName},
	atom.ModelTeam:              {keyName},
	atom.ModelDeviceType:        {"key", keyName},
	atom.ModelDeviceTypeVersion: {"deviceType", "version", "capabilities"},
	atom.ModelGatewayLink:       {"device", "gateway"},
}

// jsonFields are written as JSON text, and answered as the value itself.
var jsonFields = []string{"metadata", "capabilities", "address"}

// Server is the stand-in.
type Server struct {
	URL string

	http     *httptest.Server
	mu       sync.Mutex
	records  map[string][]Record // by model
	sets     map[string][]string // members of model/id/field
	members  map[string][]string // roles by workspace/entity
	tokens   map[string]string   // entity by token
	secrets  map[string]string   // secret by identifier
	allowed  map[string]bool     // subject|model|id|action
	failWith int
	requests []string
}

// New starts a stand-in that stops with the test.
func New(t testing.TB) *Server {
	t.Helper()
	s := &Server{
		records: map[string][]Record{}, sets: map[string][]string{}, members: map[string][]string{},
		tokens: map[string]string{AdminToken: "admin"}, secrets: map[string]string{}, allowed: map[string]bool{},
	}
	s.http = httptest.NewServer(http.HandlerFunc(s.serve))
	s.URL = s.http.URL
	t.Cleanup(s.http.Close)
	return s
}

// Client calls the stand-in as a platform administrator.
func (s *Server) Client() *atom.Client {
	return atom.NewClient(atom.Config{URL: s.URL, Token: AdminToken})
}

// Token returns a token of entity.
func (s *Server) Token(entity string) string {
	s.mu.Lock()
	defer s.mu.Unlock()
	token := "atom_" + entity
	s.tokens[token] = entity
	return token
}

// Allow lets subject do action on one record.
func (s *Server) Allow(subject, action, model, id string) { s.set(subject, action, model, id, true) }

// Deny takes back an Allow.
func (s *Server) Deny(subject, action, model, id string) { s.set(subject, action, model, id, false) }

func (s *Server) set(subject, action, model, id string, allowed bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.allowed[strings.Join([]string{subject, model, id, action}, "|")] = allowed
}

// Fail answers every request with status, until it is zero again.
func (s *Server) Fail(status int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.failWith = status
}

// Requests returns the method and path of every request so far, and forgets
// them.
func (s *Server) Requests() []string {
	s.mu.Lock()
	defer s.mu.Unlock()
	seen := s.requests
	s.requests = nil
	return seen
}

type failure struct {
	status  int
	code    string
	message string
}

func (f failure) Error() string { return f.message }

func notFound() error { return failure{http.StatusNotFound, "NOT_FOUND", "no such record"} }
func forbidden() error {
	return failure{http.StatusForbidden, "FORBIDDEN", "forbidden"}
}

func conflict(message string) error {
	return failure{http.StatusConflict, "CONFLICT", message}
}

func badRequest(message string) error {
	return failure{http.StatusBadRequest, "BAD_REQUEST", message}
}

func (s *Server) serve(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.requests = append(s.requests, r.Method+" "+r.URL.Path)

	body := Record{}
	if r.Body != nil {
		// A request without a body leaves it empty.
		_ = json.NewDecoder(r.Body).Decode(&body)
	}
	status, out, err := s.answer(r, body)
	w.Header().Set("Content-Type", "application/json")
	if err != nil {
		f, ok := err.(failure)
		if !ok {
			f = failure{http.StatusInternalServerError, "INTERNAL", err.Error()}
		}
		status, out = f.status, Record{"error": f.message, "code": f.code}
	}
	w.WriteHeader(status)
	if out != nil {
		_ = json.NewEncoder(w).Encode(out)
	}
}

func (s *Server) answer(r *http.Request, body Record) (int, any, error) {
	if s.failWith != 0 {
		return 0, nil, failure{s.failWith, "INTERNAL", "atom has a problem"}
	}
	path := strings.Split(strings.Trim(r.URL.Path, "/"), "/")
	if r.URL.Path == "/auth/login" {
		return s.logIn(body)
	}
	caller, ok := s.tokens[strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")]
	if !ok {
		return 0, nil, failure{http.StatusUnauthorized, "UNAUTHENTICATED", "invalid token"}
	}
	switch path[0] {
	case "auth":
		if r.URL.Path == "/auth/introspect" {
			return http.StatusOK, Record{"active": true, "entity_id": caller}, nil
		}
		if s.secrets[caller] != text(body["current_password"]) {
			return 0, nil, failure{http.StatusUnauthorized, "UNAUTHENTICATED", "invalid credentials"}
		}
		s.secrets[caller] = text(body["new_password"])
		return http.StatusNoContent, nil, nil
	case "tenants":
		return s.tenants(r, path[1:], caller, body)
	case "entities":
		return s.entities(r, path[1:], body)
	case "authz":
		return s.authz(path[1], body)
	case "app":
		return s.app(r, path[1], caller, body)
	}
	return 0, nil, notFound()
}

func (s *Server) logIn(body Record) (int, any, error) {
	identifier := text(body["identifier"])
	secret, ok := s.secrets[identifier]
	if !ok || secret != text(body["secret"]) {
		return 0, nil, failure{http.StatusUnauthorized, "UNAUTHENTICATED", "invalid credentials"}
	}
	token := "session-" + newID()
	s.tokens[token] = identifier
	return http.StatusOK, Record{"token": token, "entity_id": identifier, "session_id": newID(), "expires_at": time.Now().Add(time.Hour)}, nil
}

func (s *Server) tenants(r *http.Request, path []string, caller string, body Record) (int, any, error) {
	if len(path) == 0 {
		if r.Method == http.MethodPost {
			if s.find(atom.ModelWorkspace, keyName, body[keyName]) != nil ||
				text(body["alias"]) != "" && s.find(atom.ModelWorkspace, "alias", body["alias"]) != nil {
				return 0, nil, conflict("already exists")
			}
			tenant := Record{keyID: newID(), keyName: body[keyName], "alias": body["alias"], keyStatus: atom.StatusActive}
			s.records[atom.ModelWorkspace] = append(s.records[atom.ModelWorkspace], tenant)
			s.members[text(tenant[keyID])+"/"+caller] = []string{atom.RoleAdmin}
			return http.StatusCreated, tenant, nil
		}
		return http.StatusOK, s.page(r, atom.ModelWorkspace, "alias", keyStatus), nil
	}
	tenant := s.find(atom.ModelWorkspace, keyID, path[0])
	if tenant == nil {
		return 0, nil, notFound()
	}
	if len(path) == 2 && path[1] == "members" {
		return http.StatusOK, page(r, slices.DeleteFunc(slices.Clone(s.records["entity"]), func(entity Record) bool {
			_, member := s.members[path[0]+"/"+text(entity[keyID])]
			return !member
		}), keyStatus), nil
	}
	if len(path) == 3 && path[1] == "members" {
		key := path[0] + "/" + path[2]
		if r.Method == http.MethodDelete {
			delete(s.members, key)
			return http.StatusNoContent, nil, nil
		}
		s.members[key] = strs(body["roles"])
		return http.StatusNoContent, nil, nil
	}
	return s.item(r, atom.ModelWorkspace, tenant, path[1:], body)
}

func (s *Server) entities(r *http.Request, path []string, body Record) (int, any, error) {
	const model = "entity"
	if len(path) == 0 {
		if r.Method == http.MethodPost {
			if err := s.checkExternalID("", body[keyTenant], body["external_id"]); err != nil {
				return 0, nil, err
			}
			if text(body[keyName]) == "" {
				return 0, nil, badRequest("name must not be empty")
			}
			entity := Record{keyID: newID(), keyStatus: atom.StatusActive, "isGateway": false}
			maps.Copy(entity, body)
			s.records[model] = append(s.records[model], entity)
			return http.StatusCreated, entity, nil
		}
		return http.StatusOK, s.page(r, model, "kind", keyTenant, keyStatus), nil
	}
	entity := s.find(model, keyID, path[0])
	if entity == nil {
		return 0, nil, notFound()
	}
	if len(path) == 2 {
		switch path[1] {
		case "password":
			s.secrets[path[0]] = text(body["password"])
			return http.StatusNoContent, nil, nil
		case "shared-keys":
			key := cmp.Or(text(body["key"]), "key-"+newID())
			s.secrets[path[0]] = key
			return http.StatusCreated, Record{"credential_id": newID(), "key": key}, nil
		}
	}
	return s.item(r, model, entity, path[1:], body)
}

// item answers what workspaces and entities have in common.
func (s *Server) item(r *http.Request, model string, item Record, path []string, body Record) (int, any, error) {
	switch {
	case len(path) == 1 && path[0] == "enable":
		item[keyStatus] = atom.StatusActive
	case len(path) == 1 && path[0] == "disable":
		item[keyStatus] = atom.StatusInactive
	case r.Method == http.MethodPatch:
		maps.Copy(item, body)
	case r.Method == http.MethodDelete:
		s.remove(model, text(item[keyID]))
		return http.StatusNoContent, nil, nil
	}
	return http.StatusOK, item, nil
}

func (s *Server) authz(op string, body Record) (int, any, error) {
	subject, model, action := text(body["subject_id"]), text(body["model"]), text(body["action"])
	if op == "check" {
		return http.StatusOK, Record{"allowed": s.may(subject, model, text(body[keyID]), action)}, nil
	}
	ids := []string{}
	for _, record := range s.of(model, text(body[keyTenant])) {
		if id := text(record[keyID]); s.may(subject, model, id, action) {
			ids = append(ids, id)
		}
	}
	return http.StatusOK, Record{"ids": ids, "next_after": nil}, nil
}

func (s *Server) may(subject, model, id, action string) bool {
	return subject == "admin" || s.allowed[strings.Join([]string{subject, model, id, action}, "|")]
}

func (s *Server) app(r *http.Request, op, caller string, body Record) (int, any, error) {
	model, tenant, id := text(body["model"]), text(body[keyTenant]), text(body[keyID])
	if op == "members" {
		query := r.URL.Query()
		items := []Record{}
		for _, member := range s.sets[strings.Join([]string{query.Get("model"), query.Get(keyID), query.Get("field")}, "/")] {
			items = append(items, Record{keyID: member})
		}
		return http.StatusOK, Record{"items": items, "next": nil}, nil
	}
	if tenant == "" {
		return 0, nil, badRequest("this is kept per tenant: name the tenant (tenant_id)")
	}
	switch op {
	case "check":
		return http.StatusOK, Record{"allowed": s.may(caller, model, id, text(body["action"]))}, nil
	case "get":
		for _, record := range s.of(model, tenant) {
			if record[keyID] == id && s.may(caller, model, id, atom.ActionRead) {
				return http.StatusOK, view(model, record), nil
			}
		}
		return 0, nil, notFound()
	case "list":
		out, err := s.list(caller, model, tenant, body)
		return http.StatusOK, out, err
	case "write":
		if caller != "admin" {
			return 0, nil, forbidden()
		}
		out, err := s.write(tenant, body)
		return http.StatusOK, out, err
	}
	return 0, nil, notFound()
}

func (s *Server) list(caller, model, tenant string, body Record) (any, error) {
	field, desc := keyID, false
	if sort, ok := body["sort"].(Record); ok {
		field, desc = text(sort["field"]), sort["desc"] == true
	}
	items := []Record{}
	for _, record := range s.of(model, tenant) {
		if s.may(caller, model, text(record[keyID]), atom.ActionRead) && matches(record, body) {
			items = append(items, view(model, record))
		}
	}
	slices.SortFunc(items, func(a, b Record) int {
		order := cmp.Or(compare(a[field], b[field]), compare(a[keyID], b[keyID]))
		if desc {
			return -order
		}
		return order
	})
	total := len(items)
	if after, ok := body["after"].(Record); ok {
		at := slices.IndexFunc(items, func(item Record) bool { return item[keyID] == after[keyID] })
		items = items[at+1:]
	}
	if limit, ok := body["limit"].(float64); ok && int(limit) < len(items) {
		items = items[:int(limit)]
	}
	return Record{"items": items, "total": total}, nil
}

// write makes the changes on a copy, and keeps them only when all are right.
func (s *Server) write(tenant string, body Record) (any, error) {
	before := map[string][]Record{}
	for model, records := range s.records {
		for _, record := range records {
			before[model] = append(before[model], maps.Clone(record))
		}
	}
	sets := maps.Clone(s.sets)
	items := []Record{}
	writes, _ := body["writes"].([]any)
	for _, raw := range writes {
		id, err := s.change(tenant, raw.(Record), items)
		if err != nil {
			s.records, s.sets = before, sets
			return nil, err
		}
		items = append(items, Record{keyID: id})
	}
	return Record{"items": items}, nil
}

func (s *Server) change(tenant string, change Record, made []Record) (string, error) {
	model := text(change["model"])
	values := Record{}
	if given, ok := change["values"].(Record); ok {
		for key, value := range given {
			if ref, ok := value.(Record); ok && ref["created"] != nil {
				value = made[int(ref["created"].(float64))][keyID]
			}
			if slices.Contains(jsonFields, key) && value != nil {
				written, ok := value.(string)
				if !ok || json.Unmarshal([]byte(written), &value) != nil {
					return "", badRequest(fmt.Sprintf("`%s` is not a value of a field", key))
				}
			}
			values[key] = value
		}
	}
	if change["op"] == "create" {
		record := Record{keyID: newID(), "workspace": tenant, "createdAt": time.Now().Unix()}
		maps.Copy(record, defaults[model])
		maps.Copy(record, values)
		for _, field := range required[model] {
			if record[field] == nil || record[field] == "" {
				return "", badRequest(fmt.Sprintf("%s.%s is required", model, field))
			}
		}
		if err := s.checkUnique(model, record); err != nil {
			return "", err
		}
		s.records[model] = append(s.records[model], record)
		return text(record[keyID]), nil
	}
	id := text(change[keyID])
	at := slices.IndexFunc(s.of(model, tenant), func(record Record) bool { return record[keyID] == id })
	if at < 0 {
		return "", notFound()
	}
	record := s.of(model, tenant)[at]
	switch change["op"] {
	case "update":
		if model == atom.ModelDevice {
			if err := s.checkExternalID(id, tenant, values["external_id"]); err != nil {
				return "", err
			}
		}
		maps.Copy(record, values)
	case "delete":
		s.remove(model, id)
	case "members":
		key, member := strings.Join([]string{model, id, text(change["field"])}, "/"), text(change["member"])
		if change["remove"] == true {
			s.sets[key] = slices.DeleteFunc(slices.Clone(s.sets[key]), func(have string) bool { return have == member })
			return id, nil
		}
		if slices.Contains(s.sets[key], member) {
			return "", conflict("already a member")
		}
		s.sets[key] = append(slices.Clone(s.sets[key]), member)
	}
	return id, nil
}

func (s *Server) checkUnique(model string, record Record) error {
	fields := unique[model]
	if len(fields) == 0 || record[fields[0]] == nil {
		return nil
	}
	for _, other := range s.of(model, text(record["workspace"])) {
		if !slices.ContainsFunc(fields, func(field string) bool { return other[field] != record[field] }) {
			return conflict("already exists")
		}
	}
	return nil
}

func (s *Server) checkExternalID(id string, tenant, externalID any) error {
	if text(externalID) == "" {
		return nil
	}
	for _, entity := range s.records["entity"] {
		if entity[keyID] != id && entity[keyTenant] == tenant && entity["external_id"] == externalID {
			return conflict("externalId is already used by another entity in this tenant")
		}
	}
	return nil
}

// of returns the records of model in a workspace. Devices are entities.
func (s *Server) of(model, tenant string) []Record {
	var out []Record
	if model == atom.ModelDevice {
		for _, entity := range s.records["entity"] {
			if entity["kind"] == atom.KindDevice && entity[keyTenant] == tenant {
				out = append(out, entity)
			}
		}
		return out
	}
	for _, record := range s.records[model] {
		if model == atom.ModelWorkspace && record[keyID] == tenant || record["workspace"] == tenant {
			out = append(out, record)
		}
	}
	return out
}

func view(model string, record Record) Record {
	if model != atom.ModelDevice {
		return record
	}
	device := maps.Clone(record)
	delete(device, "kind")
	delete(device, keyTenant)
	device["tenant"] = record[keyTenant]
	return device
}

func (s *Server) find(model, field string, value any) Record {
	at := slices.IndexFunc(s.records[model], func(record Record) bool { return record[field] == value })
	if at < 0 {
		return nil
	}
	return s.records[model][at]
}

func (s *Server) remove(model, id string) {
	if model == atom.ModelDevice {
		model = "entity"
	}
	s.records[model] = slices.DeleteFunc(s.records[model], func(record Record) bool { return record[keyID] == id })
}

func (s *Server) page(r *http.Request, model string, fields ...string) Record {
	return page(r, s.records[model], fields...)
}

func page(r *http.Request, records []Record, fields ...string) Record {
	query := r.URL.Query()
	items := []Record{}
	for _, record := range records {
		if !slices.ContainsFunc(fields, func(field string) bool { return query.Has(field) && query.Get(field) != text(record[field]) }) &&
			strings.Contains(strings.ToLower(text(record[keyName])), strings.ToLower(query.Get("q"))) {
			items = append(items, record)
		}
	}
	total := len(items)
	var offset, limit int
	_, _ = fmt.Sscan(query.Get("offset"), &offset)
	_, _ = fmt.Sscan(query.Get("limit"), &limit)
	items = items[min(offset, total):]
	if limit > 0 {
		items = items[:min(limit, len(items))]
	}
	return Record{"items": items, "total": total}
}

func matches(record, body Record) bool {
	if search := strings.ToLower(text(body["search"])); !strings.Contains(strings.ToLower(text(record[keyName])), search) {
		return false
	}
	filters, _ := body["filters"].([]any)
	for _, raw := range filters {
		filter := raw.(Record)
		have := record[text(filter["field"])]
		if values, ok := filter["values"].([]any); ok {
			if !slices.Contains(values, have) {
				return false
			}
		} else if have != filter["value"] {
			return false
		}
	}
	return true
}

func compare(a, b any) int {
	x, isNumber := a.(float64)
	y, alsoNumber := b.(float64)
	if isNumber && alsoNumber {
		return cmp.Compare(x, y)
	}
	return cmp.Compare(text(a), text(b))
}

func text(v any) string {
	if s, ok := v.(string); ok {
		return s
	}
	if v == nil {
		return ""
	}
	return fmt.Sprint(v)
}

func strs(v any) []string {
	out := []string{}
	values, _ := v.([]any)
	for _, value := range values {
		out = append(out, text(value))
	}
	return out
}

func newID() string { return uuid.Must(uuid.NewV4()).String() }
