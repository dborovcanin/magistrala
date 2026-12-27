// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// How new devices get their first settings: a device that knows only its
// serial and a secret asks once, and is given everything else.

import { CirclePlus, FileUp, Trash2 } from "lucide-react";
import { type ReactNode, useState } from "react";
import { useSearchParams } from "react-router";
import { ApiError } from "../api/client";
import * as setup from "../api/setup";
import { To, useApp, useChanged, useGo, useOffsets } from "../lib/app";
import { newSecret } from "../lib/ask";
import { type Giving, GivingDialog, useProfile } from "../ui/given";
import { Button, Choice, Confirm, Empty, Field, Problem, State } from "../ui/kit";
import { SearchBox, useEnd, usePaused } from "../ui/list";
import { ProfileDialog, UploadDialog } from "../ui/profile";
import { Screen } from "../ui/screen";

type Show = "devices" | "settings";
interface Gone {
  title: string;
  text: string;
  act: () => Promise<unknown>;
}

export function Setup() {
  const changed = useChanged();
  const [params, setParams] = useSearchParams();
  const show: Show = params.get("show") === "settings" ? "settings" : "devices";
  const [asks, setAsks] = useState<"write" | "upload" | "enroll" | setup.Profile>();
  const [gone, setGone] = useState<Gone>();
  const close = () => setAsks(undefined);
  return (
    <Screen
      id="setup"
      title="First settings"
      actions={
        show === "devices" ? (
          <Button look="main" onClick={() => setAsks("enroll")}>
            <CirclePlus size={16} /> Expect a device
          </Button>
        ) : (
          <>
            <Button onClick={() => setAsks("upload")}>
              <FileUp size={16} /> From a file
            </Button>
            <Button look="main" onClick={() => setAsks("write")}>
              <CirclePlus size={16} /> Write settings
            </Button>
          </>
        )
      }
    >
      <p className="soft">
        A new device that knows only its serial and a secret asks for its settings once, over HTTP, and gets
        its channel and whatever else you write here.
      </p>
      <div className="row">
        <Choice<Show>
          label="Show"
          value={show}
          options={[
            ["devices", "Devices that may ask"],
            ["settings", "Settings to give"],
          ]}
          onChange={to => setParams(to === "settings" ? { show: to } : {}, { replace: true })}
        />
      </div>
      {show === "devices" ? <Enrollments onGone={setGone} /> : <Profiles onEdit={setAsks} onGone={setGone} />}
      {(asks === "write" || typeof asks === "object") && (
        <ProfileDialog of={typeof asks === "object" ? asks : undefined} onClose={close} />
      )}
      {asks === "upload" && <UploadDialog onClose={close} />}
      {asks === "enroll" && <EnrollDialog onClose={close} />}
      {gone && (
        <Confirm
          title={gone.title}
          act="Delete"
          onClose={() => setGone(undefined)}
          onAct={() => gone.act().then(changed)}
        >
          {gone.text}
        </Confirm>
      )}
    </Screen>
  );
}

/** A list with what it says when there is nothing in it, or nobody to ask. */
function Listed({
  of,
  head,
  none,
  children,
}: {
  of: ReturnType<typeof useOffsets>;
  head: ReactNode;
  none: ReactNode;
  children: ReactNode;
}) {
  const end = useEnd(of);
  const shown = of.data?.pages.reduce((sum, p) => sum + p.items.length, 0) ?? 0;
  const total = of.data?.pages.at(-1)?.total ?? 0;
  if (of.error instanceof ApiError && of.error.status >= 500)
    return (
      <div className="card">
        <Empty title="Not running here">
          <p>The bootstrap service gives devices their first settings, and it isn't answering.</p>
        </Empty>
      </div>
    );
  return (
    <>
      <Problem error={of.error} again={() => void of.refetch()} />
      <div className="card" aria-busy={of.isFetching}>
        {of.isPending ? (
          <div className="in">
            <span className="wait" />
          </div>
        ) : shown ? (
          <div className="table">
            <table>
              <thead>
                <tr>
                  {head}
                  <th>
                    <span className="gone">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>{children}</tbody>
            </table>
          </div>
        ) : (
          !of.error && none
        )}
        {shown > 0 && (
          <div className="more" ref={end}>
            <span className="num">
              {shown < total
                ? `${shown.toLocaleString()} of ${total.toLocaleString()}`
                : `${shown.toLocaleString()} in all`}
            </span>
            {of.isFetchingNextPage && <span>Loading more…</span>}
          </div>
        )}
      </div>
    </>
  );
}

const STATES: [setup.Status, string][] = [
  ["all", "Any state"],
  ["enabled", "Enabled"],
  ["disabled", "Disabled"],
];

function Enrollments({ onGone }: { onGone: (gone: Gone) => void }) {
  const { workspace } = useApp();
  const changed = useChanged();
  const [text, setText] = useState("");
  const [status, setStatus] = useState<setup.Status>("all");
  const [error, setError] = useState<unknown>();
  const wanted = usePaused(text.trim());
  const found = useOffsets(["enrollments", workspace.id, wanted, status], (offset, options) =>
    setup.enrollments(workspace.id, { text: wanted, status, offset }, options),
  );
  return (
    <>
      <div className="row">
        <SearchBox label="Find by name, or by the whole serial" value={text} onChange={setText} />
        <select
          className="input narrower"
          aria-label="State"
          value={status}
          onChange={e => setStatus(e.target.value as setup.Status)}
        >
          {STATES.map(([key, name]) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
        </select>
      </div>
      <Problem error={error} />
      <Listed
        of={found}
        head={
          <>
            <th>Name</th>
            <th>Serial</th>
            <th className="extra">Settings</th>
            <th>State</th>
          </>
        }
        none={
          wanted || status !== "all" ? (
            <Empty title="No device matches" />
          ) : (
            <Empty title="No device is expected">
              <p>Write the settings to give first, then say which device may ask for them.</p>
            </Empty>
          )
        }
      >
        {found.data?.pages
          .flatMap(p => p.items)
          .map(d => (
            <tr key={d.id}>
              <td>
                <To to={`/setup/${d.id}`}>{d.name || "Unnamed"}</To>
              </td>
              <td className="mono">{d.external_id}</td>
              <td className="extra">{d.profile_id ? <ProfileName id={d.profile_id} /> : "Its own"}</td>
              <td>
                <State of={d.status} />
              </td>
              <td className="right" style={{ whiteSpace: "nowrap" }}>
                <Button
                  small
                  look="quiet"
                  onClick={() => {
                    setError(undefined);
                    setup
                      .setEnrolled(workspace.id, d.id, d.status !== "enabled")
                      .then(changed)
                      .catch(setError);
                  }}
                >
                  {d.status === "enabled" ? "Stop" : "Allow"}
                </Button>
                <Button
                  small
                  icon
                  look="quiet"
                  aria-label={`Delete ${d.name || d.external_id}`}
                  onClick={() =>
                    onGone({
                      title: `Delete ${d.name || d.external_id}?`,
                      text: "It can no longer ask for its settings. The device itself stays.",
                      act: () => setup.deleteEnrollment(workspace.id, d.id),
                    })
                  }
                >
                  <Trash2 size={14} />
                </Button>
              </td>
            </tr>
          ))}
      </Listed>
    </>
  );
}

function ProfileName({ id }: { id: string }) {
  const profile = useProfile(id);
  return <>{profile.data?.name ?? (profile.isError ? "Gone" : "…")}</>;
}

const FORMAT: Record<setup.ContentType, string> = {
  "application/json": "JSON",
  "application/yaml": "YAML",
  "application/toml": "TOML",
  "text/plain": "Text",
};

function Profiles({
  onEdit,
  onGone,
}: {
  onEdit: (profile: setup.Profile) => void;
  onGone: (gone: Gone) => void;
}) {
  const { workspace } = useApp();
  const [text, setText] = useState("");
  const wanted = usePaused(text.trim());
  const found = useOffsets(["profiles", workspace.id, wanted], (offset, options) =>
    setup.profiles(workspace.id, { text: wanted, offset }, options),
  );
  return (
    <>
      <div className="row">
        <SearchBox label="Find settings by name" value={text} onChange={setText} />
      </div>
      <Listed
        of={found}
        head={
          <>
            <th>Name</th>
            <th className="extra">Description</th>
            <th>Format</th>
          </>
        }
        none={
          wanted ? (
            <Empty title="No settings match" />
          ) : (
            <Empty title="Nothing yet">
              <p>Write what a new device should be given.</p>
            </Empty>
          )
        }
      >
        {found.data?.pages
          .flatMap(p => p.items)
          .map(p => (
            <tr key={p.id}>
              <td>
                <b>{p.name}</b>
              </td>
              <td className="extra">
                <div className="clip">{p.description}</div>
              </td>
              <td>{FORMAT[p.content_type] ?? p.content_type}</td>
              <td className="right" style={{ whiteSpace: "nowrap" }}>
                <Button small look="quiet" aria-label={`Edit ${p.name}`} onClick={() => onEdit(p)}>
                  Edit
                </Button>
                <Button
                  small
                  icon
                  look="quiet"
                  aria-label={`Delete ${p.name}`}
                  onClick={() =>
                    onGone({
                      title: `Delete ${p.name}?`,
                      text: "Devices that would get these settings get none until you choose others.",
                      act: () => setup.deleteProfile(workspace.id, p.id),
                    })
                  }
                >
                  <Trash2 size={14} />
                </Button>
              </td>
            </tr>
          ))}
      </Listed>
    </>
  );
}

function EnrollDialog({ onClose }: { onClose: () => void }) {
  const { workspace } = useApp();
  const changed = useChanged();
  const go = useGo();
  const [name, setName] = useState("");
  const [serial, setSerial] = useState("");
  const [secret, setSecret] = useState("");
  const enroll = async ({ profile, bindings, values, content }: Giving) => {
    const made = await setup.enroll(workspace.id, {
      name: name.trim(),
      external_id: serial.trim(),
      external_key: secret || newSecret(),
      profile_id: profile?.id,
      content,
      render_context: values,
    });
    try {
      if (bindings.length) await setup.bind(workspace.id, made, bindings);
    } catch (error) {
      // Without its device or channel it would be given nothing useful.
      await setup.deleteEnrollment(workspace.id, made).catch(() => {});
      throw error;
    }
    await changed();
    go(`/setup/${made}`);
  };
  return (
    <GivingDialog
      title="Expect a device"
      act="Allow it to ask"
      ready={Boolean(name.trim() && serial.trim())}
      onSend={enroll}
      onClose={onClose}
    >
      <Field label="Name">
        {p => (
          <input {...p} className="input" required value={name} onChange={e => setName(e.target.value)} />
        )}
      </Field>
      <Field label="Serial" hint="What the device says it is when it asks.">
        {p => (
          <input
            {...p}
            className="input mono"
            required
            value={serial}
            onChange={e => setSerial(e.target.value)}
          />
        )}
      </Field>
      <Field
        label="Secret (optional)"
        hint="Write the one that is on the device already, or leave it empty for a new one."
      >
        {p => (
          <input
            {...p}
            className="input mono"
            autoComplete="off"
            minLength={10}
            value={secret}
            onChange={e => setSecret(e.target.value)}
          />
        )}
      </Field>
    </GivingDialog>
  );
}
