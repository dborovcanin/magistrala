// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

package main

import (
	"bytes"
	"crypto/aes"
	"crypto/cipher"
	"crypto/hkdf"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
)

// bootstrap prepares the settings of a new device, and fetches them as that
// device, which holds only its serial and a key.
func (s *smoke) bootstrap() {
	const externalKey = "smoke-bootstrap-key"
	externalID := "BS-" + s.run
	var profile, config string
	path := func(rest string) string { return s.web + "/bootstrap/" + s.workspace + rest }

	s.step("an operator prepares the settings of a new device", func() error {
		var created struct {
			ID string `json:"id"`
		}
		if err := s.call(s.operator, http.MethodPost, path("/devices/bootstrap/profiles"), map[string]any{
			"name": "smoke-" + s.run, "content_format": "json", "content_type": "application/json",
			"content_template": `{"channel":"{{ .Bindings.telemetry.ID }}","site":"{{ .Vars.site }}"}`,
			"binding_slots":    []map[string]any{{"name": "telemetry", "type": "channel", "required": true}},
		}, &created); err != nil {
			return fmt.Errorf("create profile: %w", err)
		}
		profile = created.ID
		location, err := s.location(path("/devices/configs"), map[string]any{
			"external_id": externalID, "external_key": externalKey, "name": "new device",
			"profile_id": profile, "render_context": map[string]any{"site": "Lyon"},
		})
		if err != nil {
			return fmt.Errorf("create enrollment: %w", err)
		}
		config = location[strings.LastIndex(location, "/")+1:]
		if err := s.call(s.operator, http.MethodPut, path("/devices/bootstrap/enrollments/"+config+"/bindings"), map[string]any{
			"bindings": []map[string]any{{"slot": "telemetry", "type": "channel", "resource_id": s.channel}},
		}, nil); err != nil {
			return fmt.Errorf("bind the channel: %w", err)
		}
		if err := s.call(s.operator, http.MethodPost, path("/devices/configs/"+config+"/enable"), nil, nil); err != nil {
			return fmt.Errorf("enable: %w", err)
		}
		return nil
	})
	if config == "" {
		return
	}
	s.step("the device fetches them, encrypted, with its key", func() error {
		content, err := s.fetchSettings(externalID, externalKey)
		if err != nil {
			return err
		}
		var got struct{ Channel, Site string }
		if err := json.Unmarshal([]byte(content), &got); err != nil {
			return err
		}
		if got.Channel != s.channel || got.Site != "Lyon" {
			return fmt.Errorf("want channel %s in Lyon, got %s", s.channel, content)
		}
		return nil
	})
	s.step("refused: with another key", func() error {
		if _, err := s.fetchSettings(externalID, "not-the-right-key"); err == nil {
			return errors.New("it was allowed")
		}
		return nil
	})
	s.step("refused: a viewer looks at the enrollments", func() error {
		if err := s.call(s.viewer, http.MethodGet, path("/devices/configs"), nil, nil); err == nil {
			return errors.New("it was allowed")
		}
		return nil
	})
	s.step("the settings are removed", func() error {
		return errors.Join(
			s.call(s.operator, http.MethodDelete, path("/devices/configs/"+config), nil, nil),
			s.call(s.operator, http.MethodDelete, path("/devices/bootstrap/profiles/"+profile), nil, nil),
		)
	})
}

func (s *smoke) fetchSettings(externalID, externalKey string) (string, error) {
	base := s.web + "/bootstrap/devices/bootstrap"
	var challenge struct {
		ID          string `json:"challenge_id"`
		ServerNonce string `json:"server_nonce"`
		KeyVersion  uint64 `json:"key_version"`
	}
	if err := s.call(person{}, http.MethodPost, base+"/challenges/"+externalID, map[string]any{}, &challenge); err != nil {
		return "", fmt.Errorf("ask for a challenge: %w", err)
	}
	nonce := make([]byte, 32)
	if _, err := rand.Read(nonce); err != nil {
		return "", err
	}
	deviceNonce := base64.RawURLEncoding.EncodeToString(nonce)
	signed := func(version string) []byte {
		return []byte(strings.Join([]string{
			version, externalID, challenge.ID, challenge.ServerNonce, deviceNonce, fmt.Sprint(challenge.KeyVersion),
		}, "\n"))
	}
	authKey, err := hkdf.Key(sha256.New, []byte(externalKey), []byte(externalID), "magistrala-bootstrap-auth-v1", 32)
	if err != nil {
		return "", err
	}
	mac := hmac.New(sha256.New, authKey)
	mac.Write(signed("v1"))

	var answer struct {
		Nonce      string `json:"nonce"`
		Ciphertext string `json:"ciphertext"`
	}
	if err := s.call(person{}, http.MethodPost, base+"/configurations/"+externalID, map[string]any{
		"challenge_id": challenge.ID, "device_nonce": deviceNonce,
		"proof": base64.RawURLEncoding.EncodeToString(mac.Sum(nil)),
	}, &answer); err != nil {
		return "", fmt.Errorf("answer the challenge: %w", err)
	}

	responseKey, err := hkdf.Key(sha256.New, []byte(externalKey), []byte(externalID), "magistrala-bootstrap-response-v1", 32)
	if err != nil {
		return "", err
	}
	block, err := aes.NewCipher(responseKey)
	if err != nil {
		return "", err
	}
	aead, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	sealedNonce, err := base64.RawURLEncoding.DecodeString(answer.Nonce)
	if err != nil {
		return "", err
	}
	sealed, err := base64.RawURLEncoding.DecodeString(answer.Ciphertext)
	if err != nil {
		return "", err
	}
	plain, err := aead.Open(nil, sealedNonce, sealed, signed("bootstrap-response-v1"))
	if err != nil {
		return "", fmt.Errorf("decrypt the settings: %w", err)
	}
	var settings struct {
		Content string `json:"content"`
	}
	if err := json.Unmarshal(plain, &settings); err != nil {
		return "", err
	}
	return settings.Content, nil
}

func (s *smoke) location(url string, body any) (string, error) {
	resp, err := s.request(s.operator, http.MethodPost, url, body)
	if err != nil {
		return "", err
	}
	location := resp.Header.Get("Location")
	if err := status(http.StatusCreated)(resp, nil); err != nil {
		return "", err
	}
	if location == "" {
		return "", errors.New("the answer has no Location")
	}
	return location, nil
}

// call sends a request, and decodes its answer into out unless that is nil.
func (s *smoke) call(p person, method, url string, body, out any) error {
	resp, err := s.request(p, method, url, body)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	answer, err := io.ReadAll(resp.Body)
	if err != nil {
		return err
	}
	if resp.StatusCode >= http.StatusMultipleChoices {
		return fmt.Errorf("answered %s: %.300s", resp.Status, answer)
	}
	if out == nil {
		return nil
	}
	return json.Unmarshal(answer, out)
}

func (s *smoke) request(p person, method, url string, body any) (*http.Response, error) {
	var in io.Reader
	if body != nil {
		encoded, err := json.Marshal(body)
		if err != nil {
			return nil, err
		}
		in = bytes.NewReader(encoded)
	}
	req, err := http.NewRequestWithContext(s.ctx, method, url, in)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	if p.token != "" {
		req.Header.Set("Authorization", "Bearer "+p.token)
	}
	return http.DefaultClient.Do(req)
}
