#!/usr/bin/env bash
#
# Copyright (c) Abstract Machines
# SPDX-License-Identifier: Apache-2.0
#
# Give every Magistrala service that asks Atom an identity and an access token
# of its own. The same random material goes to two files:
#
#   docker/atom/bootstrap.yaml   read by Atom at startup (ATOM_BOOTSTRAP_FILE):
#                                the service entities, their tokens, and their
#                                platform roles.
#   docker/atom/tokens.env       read by docker compose, which hands each
#                                service its own token.
#
# What the two roles may do is written in app/schema/platform.cedar.
#
# Usage:
#   generate-atom-secrets.sh            make the files, unless they exist
#   generate-atom-secrets.sh --force    make new identities and tokens
#   generate-atom-secrets.sh --retired  list the identities replaced by --force
#   generate-atom-secrets.sh --forget   forget that list, once they are disabled
#
# ATOM_SECRETS_DIR is another folder than docker/atom to keep them in.

set -euo pipefail

root_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
out_dir="${ATOM_SECRETS_DIR:-${root_dir}/docker/atom}"
out_yaml="${out_dir}/bootstrap.yaml"
out_env="${out_dir}/tokens.env"
retired="${out_dir}/retired"

# <service>:<variable with its token>:<platform roles>
#
# fluxmq-auth looks up the names used in topics, for which it reads workspaces,
# channels and devices as magistrala-broker. The others only ask whether
# somebody may do something.
services=(
    "fluxmq-auth:MG_ATOM_TOKEN_FLUXMQ_AUTH:magistrala-service magistrala-broker"
    "timescale-reader:MG_ATOM_TOKEN_TIMESCALE_READER:magistrala-service"
    "postgres-reader:MG_ATOM_TOKEN_POSTGRES_READER:magistrala-service"
    "bootstrap:MG_ATOM_TOKEN_BOOTSTRAP:magistrala-service"
    "certs:MG_ATOM_TOKEN_CERTS:magistrala-service"
    "re:MG_ATOM_TOKEN_RE:magistrala-service"
    "alarms:MG_ATOM_TOKEN_ALARMS:magistrala-service"
    "reports:MG_ATOM_TOKEN_REPORTS:magistrala-service"
)

case "${1:-}" in
"" | --force) ;;
--retired)
    [[ ! -e "${retired}" ]] || cat "${retired}"
    exit 0
    ;;
--forget)
    rm -f "${retired}"
    exit 0
    ;;
*)
    echo "unknown option: $1" >&2
    exit 2
    ;;
esac

if [[ -e "${out_yaml}" && -e "${out_env}" && "${1:-}" != "--force" ]]; then
    exit 0
fi

if ! command -v openssl >/dev/null 2>&1; then
    echo "openssl is required" >&2
    exit 1
fi

umask 077
mkdir -p "${out_dir}"

if [[ -e "${out_yaml}" ]]; then
    sed -n 's/^  - id: //p' "${out_yaml}" >> "${retired}"
fi

tmp_yaml=$(mktemp "${out_yaml}.XXXXXX")
tmp_env=$(mktemp "${out_env}.XXXXXX")
trap 'rm -f "${tmp_yaml}" "${tmp_env}"' EXIT

uuid() {
    openssl rand -hex 16 | sed -E 's/^(.{8})(.{4}).(.{3}).(.{3})(.{12})$/\1-\2-4\3-a\4-\5/'
}

# Names of entities are unique, and so carry the round they were made in.
round=$(openssl rand -hex 3)
roles=""

{
    echo "# Written by scripts/generate-atom-secrets.sh. Do not commit."
    echo "entities:"
} > "${tmp_yaml}"
echo "# Written by scripts/generate-atom-secrets.sh. Do not commit." > "${tmp_env}"

for service in "${services[@]}"; do
    IFS=: read -r name variable platform_roles <<< "${service}"
    id=$(uuid)
    token="atom_$(openssl rand -hex 16)_$(openssl rand -hex 32)"

    echo "${variable}=${token}" >> "${tmp_env}"
    cat >> "${tmp_yaml}" <<YAML
  - id: ${id}
    kind: service
    name: ${name}-${round}
    credentials:
      - kind: access_token
        token: ${token}
        name: ${name}
YAML
    for role in ${platform_roles}; do
        roles+="  - principal_id: ${id}"$'\n'"    role: ${role}"$'\n'
    done
done
printf 'platform_roles:\n%s' "${roles}" >> "${tmp_yaml}"

mv "${tmp_yaml}" "${out_yaml}"
mv "${tmp_env}" "${out_env}"
trap - EXIT

# Atom does not run as root in its container, and a bind mount keeps the owner
# of the host. In production, give the file to Atom's user and close it to
# everybody else.
chmod 0644 "${out_yaml}"

echo "wrote ${#services[@]} service identities to ${out_yaml} and ${out_env}"
