// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

package atom

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"
)

// loginMargin is how long before its expiry a login is renewed.
const loginMargin = time.Minute

const maxErrorBody = 4096

// ErrUnavailable means Atom gave no answer: it could not be reached, or it
// failed. It is never a decision, so callers must not read it as "denied" or
// as "nothing found".
var ErrUnavailable = errors.New("atom is unavailable")

// Error is an answer from Atom other than success.
type Error struct {
	StatusCode int
	Code       string
	Message    string
}

func (e Error) Error() string {
	if e.Message == "" {
		return fmt.Sprintf("atom request failed with status %d", e.StatusCode)
	}
	return fmt.Sprintf("atom request failed with status %d: %s", e.StatusCode, e.Message)
}

// Is reports a failure on Atom's side, or a refusal to answer now, as
// ErrUnavailable.
func (e Error) Is(target error) bool {
	return target == ErrUnavailable &&
		(e.StatusCode >= http.StatusInternalServerError || e.StatusCode == http.StatusTooManyRequests)
}

// IsConflict reports that the record exists already, or changed meanwhile.
func IsConflict(err error) bool { return hasStatus(err, http.StatusConflict) }

// IsNotFound reports that there is no such record, or none the caller may read.
func IsNotFound(err error) bool { return hasStatus(err, http.StatusNotFound) }

// IsForbidden reports that the caller may not do this.
func IsForbidden(err error) bool { return hasStatus(err, http.StatusForbidden) }

// IsUnauthenticated reports that Atom does not accept the caller's token.
func IsUnauthenticated(err error) bool { return hasStatus(err, http.StatusUnauthorized) }

func hasStatus(err error, status int) bool {
	var ae Error
	return errors.As(err, &ae) && ae.StatusCode == status
}

func badRequest(message string) error {
	return Error{StatusCode: http.StatusBadRequest, Code: "BAD_REQUEST", Message: message}
}

// Client calls Atom with one identity: a token, or a username and secret it
// signs in with. It is safe for concurrent use.
type Client struct {
	baseURL    string
	userAgent  string
	httpClient *http.Client
	token      string
	login      *login
}

// NewClient returns a client that calls Atom as cfg says: with the token, or
// else by signing in with the username and secret. With neither, it can only
// make calls that need no identity.
func NewClient(cfg Config) *Client {
	timeout := cfg.Timeout
	if timeout == 0 {
		timeout = defaultTimeout
	}
	c := &Client{
		baseURL:    strings.TrimRight(cfg.URL, "/"),
		userAgent:  cfg.UserAgent,
		httpClient: &http.Client{Timeout: timeout},
		token:      cfg.Token,
	}
	if cfg.Token == "" && cfg.Secret != "" {
		c.login = &login{username: cfg.Username, secret: cfg.Secret}
	}
	return c
}

// WithToken returns a client that calls Atom as the holder of token. An empty
// token calls as nobody: it never falls back to the identity of c.
func (c *Client) WithToken(token string) *Client {
	as := *c
	as.token = token
	as.login = nil
	return &as
}

// login is a service's own session, shared by every call made with it.
type login struct {
	username, secret string

	mu      sync.Mutex
	token   string
	expires time.Time
}

// session returns the token to call with, signing in when there is none, when
// it is about to expire, or when it is the one that was just refused.
func (c *Client) session(ctx context.Context, refused string) (string, error) {
	if c.login == nil {
		return c.token, nil
	}
	c.login.mu.Lock()
	defer c.login.mu.Unlock()
	if c.login.token != "" && c.login.token != refused && time.Now().Before(c.login.expires.Add(-loginMargin)) {
		return c.login.token, nil
	}
	res, err := c.Login(ctx, LoginRequest{Identifier: c.login.username, Secret: c.login.secret})
	if err != nil {
		return "", fmt.Errorf("sign in to atom as %q: %w", c.login.username, err)
	}
	c.login.token, c.login.expires = res.Token, res.ExpiresAt
	return res.Token, nil
}

// call sends in as JSON and decodes the answer into out. Both may be nil.
func (c *Client) call(ctx context.Context, method, path string, query url.Values, in, out any) error {
	token, err := c.session(ctx, "")
	if err != nil {
		return err
	}
	err = c.send(ctx, method, path, query, in, out, token)
	if c.login == nil || !IsUnauthenticated(err) {
		return err
	}
	// The session ended early, such as when it was revoked.
	if token, err = c.session(ctx, token); err != nil {
		return err
	}
	return c.send(ctx, method, path, query, in, out, token)
}

func (c *Client) send(ctx context.Context, method, path string, query url.Values, in, out any, token string) error {
	if c.baseURL == "" {
		return errors.New("atom URL is not configured")
	}
	var body io.Reader
	if in != nil {
		data, err := json.Marshal(in)
		if err != nil {
			return err
		}
		body = bytes.NewReader(data)
	}
	target := c.baseURL + path
	if len(query) > 0 {
		target += "?" + query.Encode()
	}
	req, err := http.NewRequestWithContext(ctx, method, target, body)
	if err != nil {
		return err
	}
	req.Header.Set("Accept", "application/json")
	if in != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if c.userAgent != "" {
		req.Header.Set("User-Agent", c.userAgent)
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return fmt.Errorf("%w: %w", ErrUnavailable, err)
	}
	defer resp.Body.Close()

	if resp.StatusCode < http.StatusOK || resp.StatusCode >= http.StatusMultipleChoices {
		return errorFrom(resp)
	}
	if out == nil || resp.StatusCode == http.StatusNoContent {
		return nil
	}
	if err := json.NewDecoder(resp.Body).Decode(out); err != nil {
		return fmt.Errorf("%w: decode answer: %w", ErrUnavailable, err)
	}
	return nil
}

func errorFrom(resp *http.Response) error {
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, maxErrorBody))
	var body struct {
		Error string `json:"error"`
		Code  string `json:"code"`
	}
	if err := json.Unmarshal(raw, &body); err != nil || body.Error == "" {
		body.Error = strings.TrimSpace(string(raw))
	}
	return Error{StatusCode: resp.StatusCode, Code: body.Code, Message: body.Error}
}
