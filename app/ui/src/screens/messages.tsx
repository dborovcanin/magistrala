// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// The messages of any channel, without going to its page.

import { Radio } from "lucide-react";
import { useSearchParams } from "react-router";
import { To, useApp, useMay, useRecord, useRecords } from "../lib/app";
import { buttonClass, Card, Empty, Problem } from "../ui/kit";
import { Picker } from "../ui/picker";
import { Readings, useLooks } from "../ui/readings";
import { Screen, Waiting } from "../ui/screen";

export function Messages() {
  const { is } = useApp();
  const [params, setParams] = useSearchParams();
  const wanted = params.get("channel") ?? undefined;
  // The first one, until another is chosen.
  const first = useRecords("Channel", { sort: { field: "name" }, limit: 1 }, !wanted);
  const id = wanted ?? first.data?.items[0]?.id;
  const channel = useRecord("Channel", id);
  const { may, ready } = useMay("Channel", id);
  const looks = useLooks(channel.data);
  if (first.error) return <Problem error={first.error} again={() => void first.refetch()} />;
  if (!wanted && first.isPending) return <Waiting />;
  const c = channel.data;
  return (
    <Screen
      id="messages"
      title="Messages"
      actions={
        c && (
          <To className={buttonClass({})} to={`/channel/${c.id}`}>
            <Radio size={16} /> Open the channel
          </To>
        )
      }
    >
      {id ? (
        <>
          <div className="row" data-field="name">
            <div className="wide-pick">
              <Picker
                kind="channel"
                aria-label="Channel"
                placeholder="Find a channel"
                value={c ? { id: c.id, name: c.name ?? "Channel" } : null}
                onChange={o => {
                  if (!o) return;
                  params.set("channel", o.id);
                  setParams(params, { replace: true });
                }}
              />
            </div>
          </div>
          {channel.error ? (
            <Card title="Messages">
              <Empty tight title="This channel was removed, or nobody has shared it with you." />
            </Card>
          ) : !c || !ready ? (
            <Waiting />
          ) : may("read_messages") ? (
            <Readings
              key={c.id}
              channels={[{ id: c.id, name: c.name ?? "channel" }]}
              publish={may("publish") && Boolean(c.enabled)}
              looks={looks}
            />
          ) : (
            <Card title="Messages">
              <Empty tight title="Its messages aren't shared with you." />
            </Card>
          )}
        </>
      ) : (
        <div className="card" data-field="name">
          <Empty title="No channels yet">
            <p>
              {is("operator")
                ? "Devices send their messages to channels. Make the first one."
                : "Messages of channels that somebody shares with you appear here."}
            </p>
            {is("operator") && (
              <To className={buttonClass({ look: "main" })} to="/new-channel">
                New channel
              </To>
            )}
          </Empty>
        </div>
      )}
    </Screen>
  );
}
