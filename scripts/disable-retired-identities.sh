#!/usr/bin/env bash
#
# Copyright (c) Abstract Machines
# SPDX-License-Identifier: Apache-2.0
#
# Disable the service identities that `generate-atom-secrets.sh --force`
# replaced, and with them their tokens. Run it once Atom has read the new file
# and the services use their new tokens.
#
# Usage: disable-retired-identities.sh <command that runs psql on Atom's database>
#
# The address of Atom and its administrator come from docker/.env, or from the
# files in ATOM_ENV_FILES, divided by colons, of which the last one counts.
#
# Atom lets nobody change what came from its bootstrap file, even after it is
# gone from the file. So the replaced identities are first released from it in
# the database. They are then disabled through the API, which also ends what
# Atom remembers about them.

set -euo pipefail

root_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
secrets="${root_dir}/scripts/generate-atom-secrets.sh"

if [[ $# -eq 0 ]]; then
    echo "usage: $0 <command that runs psql on Atom's database>" >&2
    exit 2
fi

setting() {
    local files=("${root_dir}/docker/.env")
    [[ -z "${ATOM_ENV_FILES:-}" ]] || IFS=: read -ra files <<< "${ATOM_ENV_FILES}"
    sed -n "s/^$1=//p" "${files[@]}" | tail -1
}

url="${ATOM_URL:-http://127.0.0.1:$(setting ATOM_HTTP_PORT)}"
admin="${ATOM_ADMIN_USERNAME:-$(setting ATOM_ADMIN_USERNAME)}"
secret="${ATOM_ADMIN_SECRET:-$(setting ATOM_ADMIN_SECRET)}"

retired=$("${secrets}" --retired)
if [[ -z "${retired}" ]]; then
    echo "no replaced identities to disable"
    exit 0
fi
if grep -qvE '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' <<< "${retired}"; then
    echo "docker/atom/retired holds something that is not an id" >&2
    exit 1
fi

# The secret goes through standard input: arguments show in the list of
# processes.
token=$(printf '{"identifier":"%s","secret":"%s"}' "${admin}" "${secret}" |
    curl -fsS "${url}/auth/login" -H 'Content-Type: application/json' --data-binary @- |
    sed -n 's/.*"token":"\([^"]*\)".*/\1/p')
if [[ -z "${token}" ]]; then
    echo "cannot sign in to Atom at ${url} as ${admin}; the old tokens still work" >&2
    exit 1
fi

ids=$(sed "s/.*/'&'/" <<< "${retired}" | paste -sd,)
"$@" -v ON_ERROR_STOP=1 -q <<< "UPDATE entities SET managed_by = NULL
    WHERE id IN (${ids}) AND managed_by = 'config' AND kind = 'service';"

while read -r id; do
    printf 'header = "Authorization: Bearer %s"\n' "${token}" |
        curl -fsS -o /dev/null -X POST -K - "${url}/entities/${id}/disable"
    echo "disabled ${id}"
done <<< "${retired}"

"${secrets}" --forget
