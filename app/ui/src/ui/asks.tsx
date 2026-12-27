// Copyright (c) Abstract Machines
// SPDX-License-Identifier: Apache-2.0

// A dialog that asks for a few words and does one thing with them.

import { useState } from "react";
import { Button, Dialog, Field, Problem } from "./kit";

interface Ask {
  name: string;
  label: string;
  type?: string;
  /** What the browser may fill it with. */
  fill?: string;
  hint?: string;
  start?: string;
  least?: number;
  /** It may stay empty. */
  open?: boolean;
}

export function Asks({
  title,
  about,
  act,
  fields,
  onSend,
  onClose,
}: {
  title: string;
  about?: string;
  act: string;
  fields: Ask[];
  onSend: (values: Record<string, string>) => Promise<unknown>;
  onClose: () => void;
}) {
  const [values, setValues] = useState(() => Object.fromEntries(fields.map(f => [f.name, f.start ?? ""])));
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  return (
    <Dialog title={title} onClose={onClose}>
      <form
        className="form"
        onSubmit={async e => {
          e.preventDefault();
          setBusy(true);
          setError(undefined);
          try {
            await onSend(values);
            onClose();
          } catch (e) {
            setError(e);
            setBusy(false);
          }
        }}
      >
        {about && <p>{about}</p>}
        {fields.map(f => (
          <Field key={f.name} label={f.label} hint={f.hint}>
            {p => (
              <input
                {...p}
                className="input"
                type={f.type ?? "text"}
                autoComplete={f.fill ?? "off"}
                required={!f.open}
                minLength={f.least}
                maxLength={254}
                value={values[f.name] ?? ""}
                onChange={e => setValues({ ...values, [f.name]: e.target.value })}
              />
            )}
          </Field>
        ))}
        <Problem error={error} />
        <div className="row end">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" look="main" busy={busy}>
            {act}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
