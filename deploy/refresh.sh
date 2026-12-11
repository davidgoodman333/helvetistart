#!/usr/bin/env bash
# npm run live:refresh: a full refresh by hand (re-read every source, re-check
# the forms, re-extract the key facts), with the gate on. It goes to the
# backend on 127.0.0.1 with the team password from server/site_password.txt,
# like a browser would: nothing new becomes reachable from outside.
# shellcheck source=lib.sh
source "$(dirname "$0")/lib.sh"

main() {
  check_tools
  ensure_dirs
  alive backend >/dev/null || backend_answers || die "The backend isn't running: npm run live:start first."
  backend_healthy require_ai || die "The model isn't reachable (Ollama). npm run live:status"
  local out
  out="$LOG_DIR/refresh-$(date '+%Y%m%d-%H%M%S').json"
  say "Full refresh started at $(date '+%H:%M'). It re-reads every source and re-extracts the key"
  say "facts, which takes about 10 minutes (the first one: 9.5). The app stays usable meanwhile."
  if ! api POST /api/ingest '{}' >"$out"; then
    cat "$out" >&2
    die "The refresh failed (see above; backend log: $LOG_DIR/backend.log)."
  fi
  "$NODE_BIN" -e '
    const r = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    const per = r.perSource ?? [];
    const failed = per.filter((s) => !s.ok);
    console.log(`Done: ${per.length - failed.length} of ${per.length} sources read, ${(r.changed ?? []).length} changed.`);
    for (const s of failed) console.log(`  failed: ${s.id}${s.error ? ` (${s.error})` : ""}`);
    for (const c of r.changed ?? []) console.log(`  changed: ${c.id} -> steps ${(c.affectsSteps ?? []).join(", ")}`);
    const facts = r.facts ?? {};
    for (const c of facts.changed ?? []) console.log(`  key fact changed: ${c.id}: ${c.from} -> ${c.to}`);
  ' "$out"
  say "Full result: $out"
  say ""
  say "Now review the key facts (only approved ones are used):"
  say "  npm run live:facts                         # list them with their quotes"
  say "  npm run live:facts -- approve <id> ...     # or: reject <id> ..."
  say "  npm run live:restart                       # so the plan steps use the approved facts"
}

main "$@"
exit $?
