// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// What there is in the workspace, and the dashboards to look at.

import { Boxes, CircleCheck, CirclePlus, Cpu, Radio, Users } from "lucide-react";
import type * as atom from "../api/atom";
import { To, useApp, useRecords } from "../lib/app";
import { buttonClass, Card, Empty, Problem, State } from "../ui/kit";
import { DashboardLink } from "../ui/preview";
import { Screen } from "../ui/screen";

const LATEST = 8;

/** Only how many there are, and none of them. */
function useCount(model: atom.Model, filters?: atom.Filter[], enabled = true) {
  return useRecords(model, { filters, limit: 1, total: true }, enabled).data?.total;
}

function Count({
  icon: Icon,
  name,
  to,
  all,
  off,
}: {
  icon: typeof Cpu;
  name: string;
  to: string;
  all?: number;
  /** How many are disabled, for what can be. */
  off?: number;
}) {
  return (
    <li className="card count">
      <To to={to}>
        <Icon size={32} />
        <b className="num">{all === undefined ? <span className="wait" /> : all.toLocaleString()}</b>
        <span className="soft">{name}</span>
      </To>
      {all !== undefined && off !== undefined && (
        <p className="row">
          <To to={`${to}?state=enabled`}>
            <State of={true} /> <span className="num">{(all - off).toLocaleString()}</span>
          </To>
          <To to={`${to}?state=disabled`}>
            <State of={false} /> <span className="num">{off.toLocaleString()}</span>
          </To>
        </p>
      )}
    </li>
  );
}

export function Home() {
  const { is } = useApp();
  const devices = useCount("Device");
  const channels = useCount("Channel");
  const groups = useCount("Group");
  const devicesOff = useCount("Device", [{ field: "status", op: "ne", value: "active" }]);
  const channelsOff = useCount("Channel", [{ field: "enabled", op: "eq", value: false }]);
  const people = useCount("Human", undefined, is("admin"));
  const latest = useRecords("Dashboard", {
    sort: { field: "updatedAt", desc: true },
    limit: LATEST,
    total: true,
  });
  const dashboards = latest.data?.total;
  const make = (
    <To className={buttonClass({ look: "main" })} to="/new-dashboard" data-action="create">
      <CirclePlus size={16} /> New dashboard
    </To>
  );
  const first: [done: boolean, to: string, name: string, about: string, may: boolean][] = [
    [Boolean(devices), "/add-device", "Add a device", "It gets a key to sign in with.", is("admin")],
    [Boolean(channels), "/new-channel", "Make a channel", "Devices send to it, and listen on it.", true],
    [Boolean(dashboards), "/new-dashboard", "Make a dashboard", "Charts of what they send.", true],
  ];
  const known = [devices, channels, dashboards].every(n => n !== undefined);
  return (
    <Screen id="home" title="Home">
      {known && is("operator") && first.some(([done]) => !done) && (
        <Card title="First steps">
          <ol className="steps">
            {first.map(([done, to, name, about, may]) => (
              <li key={to}>
                <CircleCheck size={20} className={done ? "done" : ""} />
                <span className="grow">
                  <b>{name}</b> {done && <span className="gone">(done)</span>}
                  <br />
                  <span className="soft">{may ? about : "An admin of the workspace can do it."}</span>
                </span>
                {!done && may && (
                  <To className={buttonClass({})} to={to}>
                    {name}
                  </To>
                )}
              </li>
            ))}
          </ol>
        </Card>
      )}
      <ul className="counts">
        <Count icon={Cpu} name="Devices" to="/devices" all={devices} off={devicesOff} />
        <Count icon={Radio} name="Channels" to="/channels" all={channels} off={channelsOff} />
        <Count icon={Boxes} name="Groups" to="/groups" all={groups} />
        {is("admin") && <Count icon={Users} name="People" to="/people" all={people} />}
      </ul>
      <div className="head">
        <h2>Latest dashboards</h2>
        <div className="row">
          {dashboards !== undefined && dashboards > LATEST && (
            <To className={buttonClass({})} to="/dashboards">
              All {dashboards.toLocaleString()}
            </To>
          )}
          {make}
        </div>
      </div>
      <Problem error={latest.error} again={() => void latest.refetch()} />
      {latest.isPending ? (
        <span className="wait" />
      ) : latest.data?.items.length ? (
        <ul className="tiles">
          {latest.data.items.map(d => (
            <li className="card tile" key={d.id}>
              <DashboardLink of={d} />
            </li>
          ))}
        </ul>
      ) : (
        !latest.error && (
          <div className="card">
            <Empty title="No dashboards yet">
              <p>Put the charts that you look at every day on one page, and share it with others.</p>
            </Empty>
          </div>
        )
      )}
    </Screen>
  );
}
