// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

import { useParams, useSearchParams } from "react-router";
import * as atom from "../api/atom";
import { useApp, useChanged, useGo, useRecord } from "../lib/app";
import { type FormField, RecordForm } from "../ui/form";
import { Card } from "../ui/kit";
import { Loaded, Screen, Waiting } from "../ui/screen";

const ADDRESS: FormField = {
  name: "address",
  label: "Address",
  kind: "json",
  placeholder: '{"modbus_unit": 7}',
  hint: "How the gateway finds the device on its own network, as JSON.",
};

export function NewGatewayLink() {
  const { workspace } = useApp();
  const go = useGo();
  const changed = useChanged();
  const wanted = useSearchParams()[0].get("device") ?? undefined;
  const device = useRecord("Device", wanted);
  if (wanted && device.isPending) return <Waiting />;
  const from = device.data;
  const back = from ? `/device/${from.id}` : "/devices";
  return (
    <Screen id="new-gateway-link" title="Add a gateway" back={[back, from?.name ?? "Devices"]} narrow>
      <Card title="Which gateway hears which device">
        <RecordForm
          fields={[
            { name: "device", label: "Device", kind: "behind", required: true, placeholder: "Find a device" },
            {
              name: "gateway",
              label: "Gateway",
              kind: "gateway",
              required: true,
              placeholder: "Find a gateway",
            },
            ADDRESS,
          ]}
          from={{ device: from ? { id: from.id, name: from.name } : null }}
          send="Add gateway"
          action="create"
          back={back}
          onSend={async values => {
            await atom.create(workspace.id, "GatewayLink", values);
            await changed();
            go(`/device/${values.device}`, true);
          }}
        />
      </Card>
    </Screen>
  );
}

export function EditGatewayLink() {
  const { id = "" } = useParams();
  const { workspace } = useApp();
  const go = useGo();
  const changed = useChanged();
  const link = useRecord("GatewayLink", id, ["device", "gateway"]);
  return (
    <Loaded of={link}>
      {l => {
        const back = `/device/${l.device}`;
        return (
          <Screen
            id="edit-gateway-link"
            title={`${l["device.name"]} through ${l["gateway.name"]}`}
            back={[back, String(l["device.name"])]}
            narrow
          >
            <Card title="How the gateway reaches it">
              <RecordForm
                fields={[ADDRESS]}
                from={l}
                send="Save"
                action="update"
                back={back}
                onSend={async values => {
                  await atom.update(workspace.id, "GatewayLink", id, values);
                  await changed();
                  go(back);
                }}
              />
            </Card>
          </Screen>
        );
      }}
    </Loaded>
  );
}
