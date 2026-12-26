// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

package bootstrap

import (
	"context"
	"fmt"
	"time"

	"github.com/absmach/magistrala/pkg/atom"
	"github.com/absmach/magistrala/pkg/errors"
	"github.com/absmach/magistrala/pkg/messaging"
)

const (
	bindingDevice  = "device"
	bindingChannel = "channel"
)

type atomResolver struct{ client *atom.Client }

// NewAtomResolver returns a resolver that reads devices and channels from Atom
// as the caller, so nobody binds what they cannot see. A snapshot has only the
// fields named here, and none of them is secret.
func NewAtomResolver(client *atom.Client) BindingResolver {
	return atomResolver{client: client}
}

func (r atomResolver) Resolve(ctx context.Context, req ResolveRequest) ([]BindingSnapshot, error) {
	caller, workspace := r.client.WithToken(req.Token), req.Enrollment.WorkspaceID
	result := make([]BindingSnapshot, 0, len(req.Requested))
	for _, binding := range req.Requested {
		var values map[string]any
		var err error
		switch binding.Type {
		case bindingDevice:
			values, err = deviceValues(ctx, caller, workspace, binding.ResourceID)
		case bindingChannel:
			values, err = channelValues(ctx, caller, workspace, binding.ResourceID)
		default:
			err = errors.NewRequestError(fmt.Sprintf("unsupported binding type %q", binding.Type))
		}
		if err != nil {
			return nil, atom.ServiceError(err)
		}
		result = append(result, BindingSnapshot{
			Slot: binding.Slot, Type: binding.Type, ResourceID: binding.ResourceID, Snapshot: values, UpdatedAt: time.Now().UTC(),
		})
	}
	return result, nil
}

func deviceValues(ctx context.Context, caller *atom.Client, workspace, id string) (map[string]any, error) {
	device, err := caller.GetDevice(ctx, workspace, id)
	if err != nil {
		return nil, err
	}
	values := map[string]any{
		snapshotKeyID: device.ID, snapshotKeyName: device.Name, snapshotKeyWorkspaceID: workspace,
		// What a device signs in to the broker with is its id.
		snapshotKeyIdentity: device.ID,
	}
	if device.ExternalID != "" {
		values[snapshotKeyExternalID] = device.ExternalID
	}
	return values, nil
}

func channelValues(ctx context.Context, caller *atom.Client, workspace, id string) (map[string]any, error) {
	channel, err := caller.GetChannel(ctx, workspace, id)
	if err != nil {
		return nil, err
	}
	values := map[string]any{
		snapshotKeyID: channel.ID, snapshotKeyName: channel.Name, snapshotKeyWorkspaceID: workspace,
		snapshotKeyTopic: messaging.EncodeTopic(workspace, channel.ID, ""),
	}
	if channel.Route != "" {
		values[snapshotKeyRoute] = channel.Route
	}
	return values, nil
}
