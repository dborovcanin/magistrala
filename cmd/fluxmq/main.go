// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// Package main contains the FluxMQ auth bridge service entry point.
// This service implements the FluxMQ auth callout server using ConnectRPC,
// bridging authentication requests to Magistrala's Devices service and
// authorization requests to Magistrala's Channels service.
package main

import (
	"context"
	"fmt"
	"log"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/absmach/magistrala/fluxmq"
	fluxmqhttp "github.com/absmach/magistrala/fluxmq/api/http"
	mglog "github.com/absmach/magistrala/logger"
	"github.com/absmach/magistrala/pkg/atom"
	atomauthn "github.com/absmach/magistrala/pkg/authn/atom"
	jaegerclient "github.com/absmach/magistrala/pkg/jaeger"
	"github.com/absmach/magistrala/pkg/messaging"
	fluxmqbroker "github.com/absmach/magistrala/pkg/messaging/fluxmq"
	"github.com/absmach/magistrala/pkg/retry"
	"github.com/absmach/magistrala/pkg/server"
	httpserver "github.com/absmach/magistrala/pkg/server/http"
	"github.com/absmach/magistrala/pkg/uuid"
	"github.com/caarlos0/env/v11"
	"golang.org/x/sync/errgroup"
)

const (
	svcName         = "fluxmq-auth"
	defSvcHooksPort = "7016"
	envPrefixCache  = "MG_FLUXMQ_CACHE_"
	envPrefixHooks  = "MG_FLUXMQ_HOOKS_HTTP_"
	envPrefixHTTP   = "MG_FLUXMQ_PUBLISH_HTTP_"
)

type config struct {
	LogLevel   string  `env:"MG_FLUXMQ_LOG_LEVEL"    envDefault:"info"`
	BrokerURL  string  `env:"MG_MESSAGE_BROKER_URL"  envDefault:"amqp://guest:guest@localhost:5682/"`
	JaegerURL  url.URL `env:"MG_JAEGER_URL"           envDefault:"http://localhost:4318/v1/traces"`
	TraceRatio float64 `env:"MG_JAEGER_TRACE_RATIO"   envDefault:"1.0"`
	InstanceID string  `env:"MG_FLUXMQ_INSTANCE_ID"   envDefault:""`
	// The publish proxy states the origin of the message it relays: the
	// protocol the user published with and the client it was published as.
	// A broker stamps its own transport and identity on a publication from a
	// connection it does not trust, which would store every message from this
	// service as having arrived over AMQP. These point the publisher at the
	// listener that accepts a relayed origin instead.
	MsgBrokerURL     string `env:"MG_FLUXMQ_BROKER_URL"         envDefault:""`
	BrokerClientCert string `env:"MG_FLUXMQ_BROKER_CLIENT_CERT" envDefault:""`
	BrokerClientKey  string `env:"MG_FLUXMQ_BROKER_CLIENT_KEY"  envDefault:""`
	BrokerCACerts    string `env:"MG_FLUXMQ_BROKER_CA_CERTS"    envDefault:""`
}

func main() {
	cfg := config{}
	if err := env.Parse(&cfg); err != nil {
		log.Fatalf("failed to load %s configuration: %s", svcName, err)
	}

	logger, err := mglog.New(os.Stdout, cfg.LogLevel)
	if err != nil {
		log.Fatalf("failed to init logger: %s", err.Error())
	}

	var exitCode int
	defer mglog.ExitWithError(&exitCode)

	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	g, ctx := errgroup.WithContext(ctx)

	if cfg.InstanceID == "" {
		if cfg.InstanceID, err = uuid.New().ID(); err != nil {
			logger.Error(fmt.Sprintf("failed to generate instanceID: %s", err))
			exitCode = 1
			return
		}
	}

	tp, err := jaegerclient.NewProvider(ctx, svcName, cfg.JaegerURL, cfg.InstanceID, cfg.TraceRatio)
	if err != nil {
		logger.Error(fmt.Sprintf("failed to init Jaeger: %s", err))
		exitCode = 1
		return
	}
	defer func() {
		if err := tp.Shutdown(ctx); err != nil {
			logger.Error(fmt.Sprintf("error shutting down tracer provider: %v", err))
		}
	}()

	atomCfg := atom.LoadConfig()
	if atomCfg.URL == "" {
		logger.Error("ATOM_URL is required")
		exitCode = 1
		return
	}
	atomClient := atom.NewClient(atomCfg)

	cacheConfig := fluxmq.CacheConfig{}
	if err := env.ParseWithOptions(&cacheConfig, env.Options{Prefix: envPrefixCache}); err != nil {
		logger.Error(fmt.Sprintf("failed to load cache configuration: %s", err))
		exitCode = 1
		return
	}
	resolver, err := fluxmq.NewResolver(atomClient, cacheConfig)
	if err != nil {
		logger.Error(fmt.Sprintf("failed to create topic resolver: %s", err))
		exitCode = 1
		return
	}

	// The hook that the brokers call before they ask Atom about a topic.
	hooksServerConfig := server.Config{Port: defSvcHooksPort}
	if err := env.ParseWithOptions(&hooksServerConfig, env.Options{Prefix: envPrefixHooks}); err != nil {
		logger.Error(fmt.Sprintf("failed to load hooks server configuration: %s", err))
		exitCode = 1
		return
	}

	mux := http.NewServeMux()
	mux.Handle("/hooks", fluxmqhttp.MakeHooksHandler(resolver))
	mux.HandleFunc("/health", func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
		w.Write([]byte(`{"status":"ok"}`)) //nolint:errcheck // HTTP response write; client disconnect is non-fatal.
	})
	hooks := httpserver.NewServer(ctx, cancel, "fluxmq-hooks", hooksServerConfig, mux, logger)

	// The mTLS client identity is optional: brokers that expose an
	// unauthenticated listener need none. A partial configuration still fails,
	// since half an identity is not a usable one.
	publisherOpts := []messaging.Option{
		fluxmqbroker.ConnectionName("fluxmq-ui-message-publish-proxy"),
	}
	msgBrokerURL := cfg.BrokerURL
	if cfg.MsgBrokerURL != "" {
		msgBrokerURL = cfg.MsgBrokerURL
	}
	if cfg.BrokerClientCert != "" || cfg.BrokerClientKey != "" || cfg.BrokerCACerts != "" {
		publisherOpts = append(publisherOpts, fluxmqbroker.InternalMetadata(cfg.BrokerClientCert, cfg.BrokerClientKey, cfg.BrokerCACerts))
	}

	httpServerConfig := server.Config{Port: "9026"}
	if err := env.ParseWithOptions(&httpServerConfig, env.Options{Prefix: envPrefixHTTP}); err != nil {
		logger.Error(fmt.Sprintf("failed to load publish proxy HTTP server configuration: %s", err))
		exitCode = 1
		return
	}
	// The brokers need the hooks to start, and the publish proxy needs a broker.
	// So the hooks come first, and the proxy once it is connected.
	g.Go(hooks.Start)
	g.Go(func() error {
		var publisher messaging.Publisher
		if err := retry.Until(ctx, func() (err error) {
			publisher, err = fluxmqbroker.NewUndeclaredPublisher(ctx, msgBrokerURL, publisherOpts...)
			return err
		}, func(err error, wait time.Duration) {
			logger.Warn("publish proxy is not connected to the broker yet", "error", err, "retry_in", wait.String())
		}); err != nil {
			return err
		}
		defer publisher.Close()

		handler := fluxmqhttp.MakePublishHandler(atomauthn.New(atomCfg), atomClient, publisher, logger)
		return httpserver.NewServer(ctx, cancel, "fluxmq-publish", httpServerConfig, handler, logger).Start()
	})
	if err := g.Wait(); err != nil {
		logger.Error(fmt.Sprintf("%s service terminated: %s", svcName, err))
	}
}
