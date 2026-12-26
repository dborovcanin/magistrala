// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

import { useParams } from "react-router";
import type * as atom from "../api/atom";
import { To, useApp, useMay, useRecord } from "../lib/app";
import { Card, Empty, State, Tags } from "../ui/kit";
import { type Column, RecordList } from "../ui/list";
import { Readings } from "../ui/readings";
import { Loaded, Screen } from "../ui/screen";
import { ShareButton } from "../ui/share";
import { Times } from "./channels";

const SECTIONS: [string, string][] = [
  ["/rules", "Rules"],
  ["/reports", "Reports"],
];

const rules: Column<atom.Row<"Rule">>[] = [
  { field: "name", title: "Name", sort: true, show: r => r.name },
  { field: "input", title: "Looks at", show: r => r["input.name"] as string | undefined },
  { field: "tags", title: "Tags", extra: true, show: r => <Tags of={r.tags} /> },
  { field: "enabled", title: "State", show: r => <State of={r.enabled} /> },
];

export function Rules() {
  return (
    <Screen id="rules" title="Rules" sections={SECTIONS}>
      <RecordList
        model="Rule"
        columns={rules}
        joins={["input"]}
        path={r => `/rule/${r.id}`}
        search="Find by name or tag"
        empty={
          <Empty title="No rules yet">
            <p>
              A rule watches the messages of a channel and raises alarms. Rules are made in the rules service,
              and appear here to be found and shared.
            </p>
          </Empty>
        }
      />
    </Screen>
  );
}

export function Rule() {
  const { id = "" } = useParams();
  const { is } = useApp();
  const rule = useRecord("Rule", id, ["input"]);
  const { may, ready } = useMay("Rule", id);
  const input = useMay("Channel", rule.data?.["input.name"] ? (rule.data.input ?? undefined) : undefined);
  return (
    <Loaded of={rule} and={ready && input.ready}>
      {r => (
        <Screen
          id="rule"
          title={r.name ?? "Rule"}
          named
          back={["/rules", "Rules"]}
          beside={
            <span data-field="enabled">
              <State of={r.enabled} />
            </span>
          }
          actions={
            may("manage_access") &&
            is("operator") && <ShareButton model="Rule" id={id} name={r.name ?? "rule"} />
          }
        >
          <div className="split">
            {r.input && input.may("read_messages") ? (
              <Readings channels={[{ id: r.input, name: String(r["input.name"]) }]} />
            ) : (
              <Card title="Messages">
                <Empty
                  tight
                  title={
                    r.input
                      ? "The messages that it looks at aren't shared with you."
                      : "It looks at no channel yet."
                  }
                />
              </Card>
            )}
            <Card title="Details">
              <dl className="facts">
                {r.input && (
                  <>
                    <dt>Looks at</dt>
                    <dd data-field="input">
                      {r["input.name"] ? (
                        <To to={`/channel/${r.input}`}>{String(r["input.name"])}</To>
                      ) : (
                        "A channel you can't see"
                      )}
                    </dd>
                  </>
                )}
                {r.tags && (
                  <>
                    <dt>Tags</dt>
                    <dd data-field="tags">
                      <Tags of={r.tags} />
                    </dd>
                  </>
                )}
                <Times of={r} />
              </dl>
            </Card>
          </div>
        </Screen>
      )}
    </Loaded>
  );
}

const reports: Column<atom.Row<"Report">>[] = [
  { field: "name", title: "Name", sort: true, show: r => r.name },
  { field: "description", title: "Description", show: r => <div className="clip">{r.description}</div> },
  { field: "enabled", title: "State", show: r => <State of={r.enabled} /> },
];

export function Reports() {
  return (
    <Screen id="reports" title="Reports" sections={SECTIONS}>
      <RecordList
        model="Report"
        columns={reports}
        path={r => `/report/${r.id}`}
        search="Find a report"
        empty={
          <Empty title="No reports yet">
            <p>
              A report puts the messages of a while in a file. Reports are made in the reports service, and
              appear here to be found and shared.
            </p>
          </Empty>
        }
      />
    </Screen>
  );
}

export function Report() {
  const { id = "" } = useParams();
  const { is } = useApp();
  const report = useRecord("Report", id);
  const { may, ready } = useMay("Report", id);
  return (
    <Loaded of={report} and={ready}>
      {r => (
        <Screen
          id="report"
          title={r.name ?? "Report"}
          named
          back={["/reports", "Reports"]}
          narrow
          beside={
            <span data-field="enabled">
              <State of={r.enabled} />
            </span>
          }
          actions={
            may("manage_access") &&
            is("operator") && <ShareButton model="Report" id={id} name={r.name ?? "report"} />
          }
        >
          <Card title="About the report">
            <dl className="facts">
              {r.description && (
                <>
                  <dt>Description</dt>
                  <dd data-field="description">{r.description}</dd>
                </>
              )}
              <Times of={r} />
            </dl>
          </Card>
          <p className="soft">What is in it, and when it is made, is set in the reports service.</p>
        </Screen>
      )}
    </Loaded>
  );
}
