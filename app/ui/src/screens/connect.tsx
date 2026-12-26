// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// What a device needs to connect, ready to copy. Its key is shown only once.

import { TriangleAlert } from "lucide-react";
import { useState } from "react";
import { useApp } from "../lib/app";
import { Choice, Snippet } from "../ui/kit";

type Over = "mqtt" | "http" | "coap" | "ws";

export function Connect({ id, secret, channel }: { id: string; secret: string; channel?: { id: string } }) {
  const { workspace } = useApp();
  const [over, setOver] = useState<Over>("mqtt");
  const host = location.hostname;
  const secure = location.protocol === "https:";
  const topic = `m/${workspace.id}/c/${channel?.id ?? "<channel id>"}`;
  const payload = '[{"n":"temperature","u":"Cel","v":21.5}]';
  const how: Record<Over, string> = {
    mqtt: `mosquitto_pub -h ${host} -p ${secure ? "8883 --capath /etc/ssl/certs" : "1883"} \\\n  -u ${id} -P ${secret} \\\n  -t ${topic} -m '${payload}'`,
    http: `curl -u ${id}:${secret} \\\n  -H 'Content-Type: application/senml+json' -d '${payload}' \\\n  ${location.origin}/http/${topic}`,
    coap: `coap-client -m post -e '${payload}' \\\n  'coap://${host}/${topic}?username=${id}&password=${secret}'`,
    ws: `${secure ? "wss" : "ws"}://${location.host}/mqtt\nusername ${id}\npassword ${secret}\ntopic    ${topic}`,
  };
  return (
    <div className="stack">
      <div className="note warn">
        <TriangleAlert size={16} />
        <span>Copy the key now. It isn't shown again, but you can make a new one.</span>
      </div>
      <div className="stack" style={{ gap: "0.375rem" }}>
        <h3>Device id</h3>
        <Snippet text={id} what="the id" />
        <h3>Key</h3>
        <Snippet text={secret} what="the key" />
      </div>
      <div className="stack" style={{ gap: "0.5rem" }}>
        <div className="row">
          <h3 className="grow">Send a first message</h3>
          <Choice
            label="Over"
            value={over}
            options={[
              ["mqtt", "MQTT"],
              ["http", "HTTP"],
              ["coap", "CoAP"],
              ["ws", "WebSocket"],
            ]}
            onChange={setOver}
          />
        </div>
        <Snippet text={how[over]} what="the command" />
        {!channel && (
          <p className="soft">
            Connect the device to a channel first, and put the channel's id in the topic.
          </p>
        )}
      </div>
    </div>
  );
}
