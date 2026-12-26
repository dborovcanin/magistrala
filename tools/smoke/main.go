// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// Package main tries a running Magistrala from outside, the way people and
// devices use it: it makes a workspace with devices and a channel, sends
// messages over every protocol, reads them back, and checks that those who may
// not do something are refused. It removes the workspace at the end.
//
//	go run ./tools/smoke
//
// The addresses default to those of `make run_latest`.
package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"net/http"
	"os"
	"slices"
	"strings"
	"time"

	"github.com/absmach/magistrala/pkg/atom"
	mqtt "github.com/eclipse/paho.mqtt.golang"
	"github.com/plgd-dev/go-coap/v3/message"
	"github.com/plgd-dev/go-coap/v3/message/codes"
	"github.com/plgd-dev/go-coap/v3/udp"
)

const (
	password = "Smoke-test-4821!"
	patience = 15 * time.Second
)

type addresses struct{ atom, web, mqtt, ws, coap string }

type device struct{ id, key string }

type smoke struct {
	addresses
	ctx       context.Context
	run       string
	admin     *atom.Client
	workspace string
	alias     string // of the workspace
	channel   string
	route     string // of the channel
	sensor    device // publishes
	display   device // subscribes
	stranger  device // is in the workspace, and connected to nothing
	viewer    person
	operator  person
	guest     person
	received  chan mqtt.Message
	failed    int
}

type person struct{ id, name, token string }

func main() {
	var a addresses
	flag.StringVar(&a.atom, "atom", "http://localhost:8080", "Atom, on its own port")
	flag.StringVar(&a.web, "web", "http://localhost", "nginx, which leads to the services")
	flag.StringVar(&a.mqtt, "mqtt", "tcp://localhost:1883", "MQTT")
	flag.StringVar(&a.ws, "ws", "ws://localhost/mqtt", "MQTT over WebSocket")
	flag.StringVar(&a.coap, "coap", "localhost:5683", "CoAP")
	admin := flag.String("admin", "admin", "name of a platform administrator")
	secret := flag.String("secret", "12345678", "their password")
	keep := flag.Bool("keep", false, "leave the workspace in place, and say how to use it")
	flag.Parse()
	os.Exit(run(a, *admin, *secret, *keep))
}

func run(a addresses, admin, secret string, keep bool) int {
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()
	s := &smoke{addresses: a, ctx: ctx, run: strings.ToLower(rand.Text()[:8]), received: make(chan mqtt.Message, 64)}
	if err := s.prepare(admin, secret); err != nil {
		fmt.Fprintln(os.Stderr, "cannot prepare:", err)
		return 1
	}
	s.messages()
	s.refusals()
	s.history()
	s.bootstrap()
	s.revocation()

	if keep {
		fmt.Printf("\nworkspace %s\nchannel   %s (route %s)\nsensor    %s key %s\ndisplay   %s key %s\nsign in as %s or %s with %s\n",
			s.workspace, s.channel, s.route, s.sensor.id, s.sensor.key, s.display.id, s.display.key, s.operator.name, s.viewer.name, password)
	} else {
		s.step("the workspace and its people are removed", s.cleanup)
	}
	if s.failed > 0 {
		fmt.Printf("\n%d failed\n", s.failed)
		return 1
	}
	fmt.Println("\nall passed")
	return 0
}

func (s *smoke) step(name string, try func() error) {
	start := time.Now()
	err := try()
	took := time.Since(start).Round(time.Millisecond)
	if err != nil {
		s.failed++
		fmt.Printf("FAIL  %s (%s)\n      %v\n", name, took, err)
		return
	}
	fmt.Printf("ok    %s (%s)\n", name, took)
}

func (s *smoke) prepare(admin, secret string) error {
	client := atom.NewClient(atom.Config{URL: s.atom, Timeout: 10 * time.Second})
	session, err := client.Login(s.ctx, atom.LoginRequest{Identifier: admin, Secret: secret})
	if err != nil {
		return fmt.Errorf("sign in to Atom at %s as %s: %w", s.atom, admin, err)
	}
	s.admin = client.WithToken(session.Token)

	s.alias = "smoke-" + s.run
	workspace, err := s.admin.CreateWorkspace(s.ctx, atom.Workspace{Name: "Smoke " + s.run, Alias: s.alias})
	if err != nil {
		return fmt.Errorf("create workspace: %w", err)
	}
	s.workspace = workspace.ID

	for _, p := range []struct {
		to    *person
		name  string
		roles []string
	}{
		{&s.operator, "operator", []string{"operator"}}, {&s.viewer, "viewer", []string{"viewer"}}, {&s.guest, "guest", nil},
	} {
		p.to.name = "smoke-" + s.run + "-" + p.name
		entity, err := s.admin.CreateEntity(s.ctx, atom.Entity{Kind: "human", Name: p.to.name})
		if err != nil {
			return fmt.Errorf("create %s: %w", p.name, err)
		}
		p.to.id = entity.ID
		if err := s.admin.SetPassword(s.ctx, entity.ID, password); err != nil {
			return fmt.Errorf("set password of %s: %w", p.name, err)
		}
		if err := s.admin.SetMember(s.ctx, s.workspace, entity.ID, p.roles...); err != nil {
			return fmt.Errorf("add %s to the workspace: %w", p.name, err)
		}
		session, err := client.Login(s.ctx, atom.LoginRequest{Identifier: p.to.name, Secret: password})
		if err != nil {
			return fmt.Errorf("sign in as %s: %w", p.name, err)
		}
		p.to.token = session.Token
	}

	for name, to := range map[string]*device{"sensor": &s.sensor, "display": &s.display, "stranger": &s.stranger} {
		created, err := s.admin.CreateDevice(s.ctx, atom.Device{Workspace: s.workspace, Name: name, ExternalID: "SN-" + s.run + "-" + name})
		if err != nil {
			return fmt.Errorf("create device %s: %w", name, err)
		}
		key, err := s.admin.CreateSharedKey(s.ctx, created.ID, "")
		if err != nil {
			return fmt.Errorf("create key of device %s: %w", name, err)
		}
		*to = device{id: created.ID, key: key.Key}
	}

	// From here on as the operator, who runs the workspace.
	operator := client.WithToken(s.operator.token)
	s.route = "line-a.telemetry"
	channel, err := operator.CreateChannel(s.ctx, atom.Channel{Workspace: s.workspace, Name: "telemetry", Route: s.route, Enabled: true})
	if err != nil {
		return fmt.Errorf("create channel: %w", err)
	}
	s.channel = channel.ID
	return errors.Join(
		operator.SetConnection(s.ctx, s.workspace, s.channel, "publishers", s.sensor.id, true),
		operator.SetConnection(s.ctx, s.workspace, s.channel, "subscribers", s.display.id, true),
	)
}

func (s *smoke) topic(subtopic ...string) string {
	return strings.Join(append([]string{"m", s.workspace, "c", s.channel}, subtopic...), "/")
}

func senml(name string, value float64) []byte {
	return fmt.Appendf(nil, `[{"bn":"probe:","n":%q,"u":"Cel","v":%g}]`, name, value)
}

func (s *smoke) connect(address string, d device) (mqtt.Client, error) {
	opts := mqtt.NewClientOptions().AddBroker(address).SetClientID("smoke-" + rand.Text()[:10]).
		SetUsername(d.id).SetPassword(d.key).SetConnectTimeout(5 * time.Second).
		SetAutoReconnect(false).SetConnectRetry(false).SetCleanSession(true).SetProtocolVersion(4)
	client := mqtt.NewClient(opts)
	return client, wait(client.Connect())
}

func wait(t mqtt.Token) error {
	if !t.WaitTimeout(8 * time.Second) {
		return errors.New("no answer in 8s")
	}
	return t.Error()
}

// subscribed waits for a subscription, and says whether the broker refused it.
func subscribed(t mqtt.Token, topic string) error {
	if err := wait(t); err != nil {
		return err
	}
	if t.(*mqtt.SubscribeToken).Result()[topic] == 0x80 {
		return errors.New("refused")
	}
	return nil
}

func (s *smoke) publishMQTT(address, topic string, d device, payload []byte) error {
	client, err := s.connect(address, d)
	if err != nil {
		return err
	}
	defer client.Disconnect(100)
	return wait(client.Publish(topic, 1, false, payload))
}

// expect waits for the display to receive the payload.
func (s *smoke) expect(payload []byte) error {
	timeout := time.After(patience)
	for {
		select {
		case msg := <-s.received:
			if bytes.Contains(msg.Payload(), payload) || bytes.Equal(msg.Payload(), payload) {
				return nil
			}
		case <-timeout:
			return fmt.Errorf("the subscriber did not receive %s", payload)
		}
	}
}

func (s *smoke) messages() {
	display, err := s.connect(s.mqtt, s.display)
	s.step("a device signs in with its id and key", func() error { return err })
	if err != nil {
		return
	}
	s.step("a connected device subscribes to the channel", func() error {
		return subscribed(display.Subscribe(s.topic("#"), 1, func(_ mqtt.Client, m mqtt.Message) { s.received <- m }), s.topic("#"))
	})
	s.step("it subscribes naming the workspace by its alias, and the channel by its route", func() error {
		// To another subtopic, so that no message comes twice.
		topic := "m/" + s.alias + "/c/" + s.route + "/by-name"
		return subscribed(display.Subscribe(topic, 1, func(mqtt.Client, mqtt.Message) {}), topic)
	})
	sent := func(name string, value float64, publish func([]byte) error) {
		s.step(name, func() error {
			payload := senml("t", value)
			if err := publish(payload); err != nil {
				return err
			}
			return s.expect(payload)
		})
	}
	sent("MQTT: a message reaches the subscriber", 1, func(p []byte) error {
		return s.publishMQTT(s.mqtt, s.topic("boiler"), s.sensor, p)
	})
	sent("MQTT over WebSocket", 2, func(p []byte) error { return s.publishMQTT(s.ws, s.topic("boiler"), s.sensor, p) })
	sent("MQTT, naming the channel by its route", 3, func(p []byte) error {
		return s.publishMQTT(s.mqtt, "m/"+s.workspace+"/c/"+s.route+"/boiler", s.sensor, p)
	})
	sent("MQTT, naming the workspace by its alias too", 7, func(p []byte) error {
		return s.publishMQTT(s.mqtt, "m/"+s.alias+"/c/"+s.route+"/boiler", s.sensor, p)
	})
	sent("HTTP", 4, func(p []byte) error {
		return status(http.StatusOK, http.StatusAccepted)(s.publishHTTP(s.sensor, p))
	})
	sent("CoAP", 5, func(p []byte) error {
		code, err := s.publishCoAP(s.sensor, p)
		if err == nil && code != codes.Changed && code != codes.Created && code != codes.Content {
			err = fmt.Errorf("answered %v", code)
		}
		return err
	})
	sent("a person publishes from the UI, in the name of a device", 6, func(p []byte) error {
		return status(http.StatusOK, http.StatusAccepted)(s.publishAs(s.operator, s.sensor, p))
	})
}

func (s *smoke) publishHTTP(d device, payload []byte) (*http.Response, error) {
	req, err := http.NewRequestWithContext(s.ctx, http.MethodPost, s.web+"/http/"+s.topic("boiler"), bytes.NewReader(payload))
	if err != nil {
		return nil, err
	}
	req.SetBasicAuth(d.id, d.key)
	req.Header.Set("Content-Type", "application/senml+json")
	return http.DefaultClient.Do(req)
}

func (s *smoke) publishCoAP(d device, payload []byte) (codes.Code, error) {
	conn, err := udp.Dial(s.coap)
	if err != nil {
		return 0, err
	}
	defer conn.Close()
	ctx, cancel := context.WithTimeout(s.ctx, 8*time.Second)
	defer cancel()
	resp, err := conn.Post(ctx, "/"+s.topic("boiler"), message.AppJSON, bytes.NewReader(payload),
		message.Option{ID: message.URIQuery, Value: []byte("username=" + d.id)},
		message.Option{ID: message.URIQuery, Value: []byte("password=" + d.key)})
	if err != nil {
		return 0, err
	}
	return resp.Code(), nil
}

func (s *smoke) publishAs(p person, d device, payload []byte) (*http.Response, error) {
	return s.request(p, http.MethodPost, s.messagesURL(), map[string]any{
		"device_id": d.id, "subtopic": "boiler", "payload": json.RawMessage(payload),
	})
}

func (s *smoke) messagesURL() string {
	return s.web + "/" + s.workspace + "/channels/" + s.channel + "/messages"
}

// status returns an error unless the answer has one of the statuses.
func status(want ...int) func(*http.Response, error) error {
	return func(resp *http.Response, err error) error {
		if err != nil {
			return err
		}
		defer resp.Body.Close()
		if slices.Contains(want, resp.StatusCode) {
			return nil
		}
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 300))
		return fmt.Errorf("answered %s: %s", resp.Status, body)
	}
}

func (s *smoke) refusals() {
	refused := func(name string, try func() error) {
		s.step(name, func() error {
			if err := try(); err == nil {
				return errors.New("it was allowed")
			}
			return nil
		})
	}
	refused("refused: a wrong key", func() error {
		_, err := s.connect(s.mqtt, device{id: s.sensor.id, key: "wrong"})
		return err
	})
	refused("refused: signing in without a name", func() error {
		_, err := s.connect(s.mqtt, device{})
		return err
	})
	s.step("nothing arrives from a device that is not a publisher of the channel", func() error {
		for _, d := range []device{s.stranger, s.display} {
			secret := []byte("not-allowed-" + d.id)
			// MQTT 3.1.1 cannot say no to a message: the broker drops it, or
			// the connection.
			_ = s.publishMQTT(s.mqtt, s.topic(), d, secret)
			select {
			case msg := <-s.received:
				if bytes.Equal(msg.Payload(), secret) {
					return errors.New("it was delivered")
				}
			case <-time.After(time.Second):
			}
		}
		return nil
	})
	forbidden := status(http.StatusUnauthorized, http.StatusForbidden)
	s.step("refused: HTTP from that device", func() error { return forbidden(s.publishHTTP(s.stranger, senml("t", 0))) })
	s.step("refused: CoAP from that device", func() error {
		code, err := s.publishCoAP(s.stranger, senml("t", 0))
		if err == nil && code != codes.Forbidden && code != codes.Unauthorized {
			err = fmt.Errorf("answered %v", code)
		}
		return err
	})
	refused("refused: subscribing as a device that only publishes", func() error {
		client, err := s.connect(s.mqtt, s.sensor)
		if err != nil {
			return nil
		}
		defer client.Disconnect(100)
		return subscribed(client.Subscribe(s.topic("#"), 1, func(mqtt.Client, mqtt.Message) {}), s.topic("#"))
	})
	s.step("refused: a viewer publishes from the UI", func() error { return forbidden(s.publishAs(s.viewer, s.sensor, senml("t", 0))) })
	s.step("refused: in the name of a device that is not a publisher", func() error {
		return forbidden(s.publishAs(s.operator, s.stranger, senml("t", 0)))
	})
	s.step("refused: a guest reads the channel's messages", func() error {
		return status(http.StatusForbidden, http.StatusNotFound)(s.request(s.guest, http.MethodGet, s.messagesURL()+"?limit=1", nil))
	})
}

func (s *smoke) history() {
	s.step("a viewer reads all seven messages back, as each was sent", func() error {
		type stored struct {
			Publisher, Protocol, Subtopic, Name string
			Value                               float64
		}
		var got []stored
		want := map[float64]string{1: "mqtt", 2: "mqtt", 3: "mqtt", 4: "http", 5: "coap", 6: "http", 7: "mqtt"}
		for deadline := time.Now().Add(patience); time.Now().Before(deadline); time.Sleep(300 * time.Millisecond) {
			resp, err := s.request(s.viewer, http.MethodGet, s.messagesURL()+"?limit=100", nil)
			if err != nil {
				return err
			}
			var page struct {
				Total    int      `json:"total"`
				Messages []stored `json:"messages"`
			}
			body, _ := io.ReadAll(resp.Body)
			resp.Body.Close()
			if resp.StatusCode != http.StatusOK {
				return fmt.Errorf("answered %s: %s", resp.Status, body)
			}
			if err := json.Unmarshal(body, &page); err != nil {
				return err
			}
			if got = page.Messages; len(got) >= len(want) {
				break
			}
		}
		if len(got) != len(want) {
			return fmt.Errorf("want %d messages, got %d: %+v", len(want), len(got), got)
		}
		for _, m := range got {
			if m.Protocol != want[m.Value] || m.Publisher != s.sensor.id || m.Subtopic != "boiler" || m.Name != "probe:t" {
				return fmt.Errorf("want protocol %q, publisher %s; got %+v", want[m.Value], s.sensor.id, m)
			}
		}
		return nil
	})
}

func (s *smoke) revocation() {
	forbidden := status(http.StatusUnauthorized, http.StatusForbidden, http.StatusNotFound)
	s.step("somebody removed from the workspace stops reading", func() error {
		if err := s.admin.RemoveMember(s.ctx, s.workspace, s.viewer.id); err != nil {
			return err
		}
		return s.soon(func() error { return forbidden(s.request(s.viewer, http.MethodGet, s.messagesURL()+"?limit=1", nil)) })
	})
	s.step("a device taken out of the channel stops publishing", func() error {
		if err := s.admin.SetConnection(s.ctx, s.workspace, s.channel, "publishers", s.sensor.id, false); err != nil {
			return err
		}
		return s.soon(func() error { return forbidden(s.publishHTTP(s.sensor, senml("t", 0))) })
	})
}

func (s *smoke) soon(try func() error) error {
	var err error
	for deadline := time.Now().Add(patience); time.Now().Before(deadline); time.Sleep(200 * time.Millisecond) {
		if err = try(); err == nil {
			return nil
		}
	}
	return fmt.Errorf("still allowed after %s: %w", patience, err)
}

func (s *smoke) cleanup() error {
	var errs []error
	for _, id := range []string{s.sensor.id, s.display.id, s.stranger.id, s.operator.id, s.viewer.id, s.guest.id} {
		errs = append(errs, s.admin.DeleteEntity(s.ctx, id))
	}
	return errors.Join(append(errs, s.admin.DeleteWorkspace(s.ctx, s.workspace))...)
}
