// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

package http

import (
	"context"
	"encoding/json"
	"errors"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const (
	workspaceID = "26ad5c3f-cd91-4ff0-9685-0c3115643174"
	channelID   = "cdc8f55f-0c54-4a9f-b4aa-8c69d4a8ce15"
	clientID    = "64d6bc95-b313-4412-9369-299543d9c63b"
	canonical   = "m/" + workspaceID + "/c/" + channelID
)

// names resolves acme/telemetry for one client.
type names struct{}

func (names) Resolve(_ context.Context, client, workspace, channel string) (string, string, error) {
	if client != clientID || workspace != "acme" || channel != "telemetry" {
		return "", "", errors.New("unknown")
	}
	return workspaceID, channelID, nil
}

func TestHooks(t *testing.T) {
	cases := []struct {
		desc     string
		hook     string
		protocol string
		topic    string
		result   string
		want     string
	}{
		{"publish", hookAuthOnPublish, "mqtt", "m/acme/c/telemetry/a/b", hookResultOK, canonical + "/a/b"},
		{"publish without a subtopic", hookAuthOnPublish, "coap", "/m/acme/c/telemetry", hookResultOK, canonical},
		{"publish to a wildcard", hookAuthOnPublish, "mqtt", "m/acme/c/telemetry/+", hookResultDeny, ""},
		{"subscribe", hookAuthOnSubscribe, "mqtt", "m/acme/c/telemetry/+/b", hookResultOK, canonical + "/+/b"},
		{"unsubscribe", hookAuthOnUnsubscribe, "mqtt", "m/acme/c/telemetry/#", hookResultOK, canonical + "/#"},
		{"unknown name", hookAuthOnPublish, "mqtt", "m/acme/c/other", hookResultDeny, ""},
		{"every channel", hookAuthOnSubscribe, "mqtt", "m/acme/c/+/a", hookResultDeny, ""},
		{"malformed topic", hookAuthOnPublish, "mqtt", "m/acme", hookResultDeny, ""},
		{"another topic", hookAuthOnPublish, "mqtt", "$SYS/broker/uptime", hookResultOK, ""},
		{"another hook", "auth_on_register", "mqtt", "m/acme/c/telemetry", hookResultOK, ""},
		{"the internal consumer", hookAuthOnSubscribe, "amqp091", "m/#", hookResultOK, ""},
		{"everything, over MQTT", hookAuthOnSubscribe, "mqtt", "m/#", hookResultDeny, ""},
		{"shared subscribe", hookAuthOnSubscribe, "mqtt", "$share/billing/m/acme/c/telemetry/#", hookResultOK, "$share/billing/" + canonical + "/#"},
		{"shared unsubscribe", hookAuthOnUnsubscribe, "mqtt", "$share/billing/m/acme/c/telemetry/#", hookResultOK, "$share/billing/" + canonical + "/#"},
		{"malformed shared subscribe", hookAuthOnSubscribe, "mqtt", "$share//m/acme/c/telemetry", hookResultDeny, ""},
		{"shared subscribe to another topic", hookAuthOnSubscribe, "mqtt", "$share/g/other/topic", hookResultOK, ""},
		// Only MQTT has shared subscriptions. Elsewhere this is a plain name.
		{"AMQP 0-9-1 queue", hookAuthOnSubscribe, "amqp091", "$share/g/m/acme/c/telemetry", hookResultOK, ""},
		{"AMQP 1.0 address", hookAuthOnSubscribe, "amqp", "$share/billing", hookResultOK, ""},
	}
	for _, tc := range cases {
		t.Run(tc.desc, func(t *testing.T) {
			body, err := json.Marshal(hookRequest{Hook: tc.hook, ExternalID: clientID, Protocol: tc.protocol, Topic: tc.topic})
			require.NoError(t, err)
			w := httptest.NewRecorder()
			MakeHooksHandler(names{}).ServeHTTP(w, httptest.NewRequest("POST", "/hooks", strings.NewReader(string(body))))
			require.Equal(t, 200, w.Code)
			var res hookResponse
			require.NoError(t, json.NewDecoder(w.Body).Decode(&res))
			assert.Equal(t, tc.result, res.Result, res.Reason)
			assert.Equal(t, tc.want, res.Topic)
		})
	}
}
