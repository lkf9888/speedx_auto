#!/usr/bin/env bash
# Ship one pull request to production, or take the last one back. Railway deploys main.
#
#   scripts/ship.sh <PR number>     site healthy, green checks → merge → wait for the deploy → check the site;
#                                   a failed deploy or check reverts the merge
#   scripts/ship.sh rollback [sha]  revert a merge on main (default: the newest commit)
#   scripts/ship.sh verify          only check the live site
#
# DRY_RUN=1 does everything except merging and pushing. Migrations only add, so taking the
# code back never needs the database taken back.
set -euo pipefail

SITE=https://speedxrental.com
DESK=https://repair.speedxrental.com
RAILWAY_ENV="sparkling-grace / production" # the one Railway service that serves both
ROOT=$(git rev-parse --show-toplevel)
REPO=$(cd "$ROOT" && gh repo view --json nameWithOwner -q .nameWithOwner)

say() { printf '%s\n' "$*"; }
die() { printf '%s\n' "$*" >&2; exit 1; }
status_of() { curl -s -o /dev/null --max-time 30 -w '%{http_code}' "$@" || echo ' (cut off)'; }
TMP=$(mktemp -d)
TMP=$(cd "${TMP:?}" && pwd -P) # the real path: the verifier does nothing when started through a symlink
# Only the one file this script writes, then the folder if that left it empty: nothing recursive.
trap 'rm -f "$TMP/verify.mjs"; rmdir "$TMP" 2>/dev/null || true' EXIT

# The verifier as it is at one commit, whatever this checkout has. Loaded before anything
# changes, so that GitHub being unreachable later is never read as a broken site.
load_verifier() { git -C "$ROOT" show "$1:scripts/verify-production.mjs" >"$TMP/verify.mjs" || die "Could not load the verifier; nothing was changed."; }
verifier() {
  local out
  out=$(env -u VERIFY_BASE_URL -u NEXT_PUBLIC_SITE_URL node "$TMP/verify.mjs" --split 2>&1) && [ -n "$out" ]
}

check_once() {
  local bad=0 got
  got=$(status_of -L "$SITE/"); [ "$got" = 200 ] || { say "  home page: $got, expected 200"; bad=1; }
  got=$(curl -s -o /dev/null --max-time 30 -w '%{http_code} %{redirect_url}' "$DESK/workbench") || got='no answer'
  case $got in "302 https://"*.cloudflareaccess.com/*) ;; *) say "  workbench without sign-in: ${got%%\?*}, expected the Cloudflare sign-in"; bad=1 ;; esac
  got=$(status_of -X POST -H 'content-type: application/json' -d '{}' "$SITE/api/clover/webhook"); [ "$got" = 401 ] || { say "  unsigned Clover webhook: $got, expected 401"; bad=1; }
  verifier || { say "  scripts/verify-production.mjs --split failed"; bad=1; }
  return $bad
}

# The new copy takes a moment to take over, so a failure is checked again before it counts.
verify() {
  local try
  for try in 1 2 3; do
    check_once && { say "Site checks passed."; return 0; }
    [ $try = 3 ] || sleep 30
  done
  return 1
}

# 0 deployed, 1 the checks on main or Railway say it failed, 2 no answer in 20 minutes,
# 3 a later deployment already took its place.
wait_deploy() {
  local sha=$1 id state ci i
  for i in $(seq 1 120); do
    ci=$(cd "$ROOT" && gh run list --commit "$sha" --workflow ci --event push --json conclusion -q '.[0].conclusion' 2>/dev/null) || ci=''
    case $ci in failure | timed_out | startup_failure) say "The checks failed on main."; return 1 ;; esac
    id=$(gh api "repos/$REPO/deployments?sha=$sha" -q "[.[]|select(.environment==\"$RAILWAY_ENV\")][0].id" 2>/dev/null) || id=''
    if [ -n "$id" ]; then
      state=$(gh api "repos/$REPO/deployments/$id/statuses" -q '.[0].state' 2>/dev/null) || state='' # newest first
      case $state in
        success) return 0 ;;
        failure | error) return 1 ;;
        inactive) return 3 ;;
      esac
    fi
    sleep 10
  done
  return 2
}

# Reverts in a throwaway worktree, so whatever is checked out here stays as it is.
revert_on_main() {
  local sha=$1 base=$2 dir parents ok=0
  git -C "$ROOT" fetch -q origin main
  git -C "$ROOT" merge-base --is-ancestor "$sha" origin/main || die "$sha is not on main."
  parents=$(git -C "$ROOT" rev-list --parents -n 1 "$sha" | wc -w)
  dir=$(mktemp -d)
  git -C "$ROOT" worktree add -q --detach "$dir" "$base"
  if [ "$parents" -gt 2 ]; then
    git -C "$dir" revert --no-edit -m 1 "$sha" >/dev/null || ok=1
  else
    git -C "$dir" revert --no-edit "$sha" >/dev/null || ok=1
  fi
  REVERTED=$(git -C "$dir" rev-parse HEAD)
  if [ $ok = 0 ]; then
    if [ -n "${DRY_RUN:-}" ]; then
      say "DRY_RUN: would push this revert to main:"; git -C "$dir" show --stat --oneline HEAD
    else
      git -C "$dir" push -q origin HEAD:main || ok=1
    fi
  fi
  git -C "$ROOT" worktree remove --force "$dir"
  [ $ok = 0 ] || die "Could not revert $sha (conflict, or main moved). Nothing was pushed; revert it by hand."
}

rollback() {
  local sha
  git -C "$ROOT" fetch -q origin main
  sha=$(git -C "$ROOT" rev-parse --verify --quiet "${1:-origin/main}^{commit}") || die "No such commit: ${1:-origin/main}"
  say "Reverting $(git -C "$ROOT" log -1 --format='%h %s' "$sha")"
  revert_on_main "$sha" "${2:-origin/main}"
  [ -z "${DRY_RUN:-}" ] || return 0
  say "Waiting for the reverted code to deploy (${REVERTED:0:8})…"
  wait_deploy "$REVERTED" || die "The revert is on main but did not deploy. Redeploy the last good build in Railway."
  load_verifier "$REVERTED"
  verify || die "Rolled back, but the site checks still fail. Look at Railway."
  say "Rolled back."
}

ship() {
  local pr=$1 info state base head behind sha='' result=0 i
  read -r state base head < <(cd "$ROOT" && gh pr view "$pr" --json state,baseRefName,headRefOid -q '[.state,.baseRefName,.headRefOid]|join(" ")')
  [ "$state" = OPEN ] && [ "$base" = main ] || die "PR $pr is $state against $base; only an open PR against main can ship."
  behind=$(gh api "repos/$REPO/compare/main...$head" -q .behind_by)
  [ "$behind" = 0 ] || die "PR $pr is $behind commits behind main: update the branch, let the checks run, try again."
  say "Checking the live site before anything changes…"
  git -C "$ROOT" fetch -q origin main "pull/$pr/head"
  load_verifier origin/main
  verify || die "The site checks already fail, so nothing was merged."
  say "Waiting for the checks of PR $pr…"
  (cd "$ROOT" && gh pr checks "$pr" --watch --fail-fast >/dev/null) || die "The checks are not green (or have not started). Nothing was merged."
  if [ -n "${DRY_RUN:-}" ]; then say "DRY_RUN: checks are green; would merge ${head:0:8}."; return 0; fi
  load_verifier "$head" # up to date with main, so this is the verifier the merge will have
  (cd "$ROOT" && gh pr merge "$pr" --merge --match-head-commit "$head") || say "gh reported an error; looking whether the PR merged anyway…"
  for i in 1 2 3 4 5 6; do
    info=$(cd "$ROOT" && gh pr view "$pr" --json state,mergeCommit -q '.state+" "+(.mergeCommit.oid // "")') || info=''
    case $info in "MERGED "?*) sha=${info#MERGED }; break ;; esac
    sleep 10
  done
  [[ $sha =~ ^[0-9a-f]{40}$ ]] || die "Could not confirm that PR $pr merged. Look at it on GitHub and at Railway; nothing was reverted."
  say "Merged as ${sha:0:8}. Waiting for the deploy…"
  wait_deploy "$sha" || result=$?
  if [ $result = 2 ]; then die "No deploy result after 20 minutes. Nothing was reverted: look at Railway, then run: scripts/ship.sh rollback $sha"; fi
  if [ $result = 3 ]; then die "A later deployment took the place of PR $pr. Nothing was reverted: check the site by hand."; fi
  if [ $result = 0 ] && verify; then say "PR $pr is live."; return 0; fi
  git -C "$ROOT" fetch -q origin main
  [ "$(git -C "$ROOT" rev-parse origin/main)" = "$sha" ] || die "PR $pr failed, but main has newer commits, so nothing was reverted. Decide by hand: scripts/ship.sh rollback $sha"
  say "The deploy or the site check failed: rolling back."
  rollback "$sha" "$sha"
  exit 1
}

case ${1:-} in
  verify)
    git -C "$ROOT" fetch -q origin main
    load_verifier origin/main
    verify || exit 1
    ;;
  rollback) rollback "${2:-}" ;;
  '' | *[!0-9]*) die "usage: scripts/ship.sh <PR number> | rollback [sha] | verify" ;;
  *) ship "$1" ;;
esac
