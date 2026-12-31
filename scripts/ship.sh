#!/usr/bin/env bash
# Ship one pull request to production, or take the last one back. Railway deploys main.
#
#   scripts/ship.sh <PR number>     green checks → merge → wait for the deploy → check the site;
#                                   a failed deploy or check reverts the merge
#   scripts/ship.sh rollback [sha]  revert a merge on main (default: the newest commit)
#   scripts/ship.sh verify          only check the live site
#
# DRY_RUN=1 does everything except merging and pushing. Migrations only add, so taking the
# code back never needs the database taken back.
set -euo pipefail

SITE=https://speedxrental.com
DESK=https://repair.speedxrental.com
ROOT=$(git rev-parse --show-toplevel)
REPO=$(cd "$ROOT" && gh repo view --json nameWithOwner -q .nameWithOwner)

say() { printf '%s\n' "$*"; }
die() { printf '%s\n' "$*" >&2; exit 1; }
status_of() { curl -s -o /dev/null --max-time 30 -w '%{http_code}' "$@" || true; }

check_once() {
  local bad=0 got
  got=$(status_of -L "$SITE/"); [ "$got" = 200 ] || { say "  home page: $got, expected 200"; bad=1; }
  got=$(curl -s -o /dev/null --max-time 30 -w '%{http_code} %{redirect_url}' "$DESK/workbench" || true)
  case $got in "302 https://"*.cloudflareaccess.com/*) ;; *) say "  workbench without sign-in: ${got%%\?*}, expected the Cloudflare sign-in"; bad=1 ;; esac
  got=$(status_of -X POST -H 'content-type: application/json' -d '{}' "$SITE/api/clover/webhook"); [ "$got" = 401 ] || { say "  unsigned Clover webhook: $got, expected 401"; bad=1; }
  (cd "$ROOT" && node scripts/verify-production.mjs --split >/dev/null 2>&1) || { say "  scripts/verify-production.mjs --split failed"; bad=1; }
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

# 0 deployed, 1 Railway says it failed, 2 no answer in 20 minutes (CI, then the build).
wait_deploy() {
  local sha=$1 id states i
  for i in $(seq 1 120); do
    id=$(gh api "repos/$REPO/deployments?sha=$sha" -q '.[0].id' 2>/dev/null || true)
    if [ -n "$id" ]; then
      states=$(gh api "repos/$REPO/deployments/$id/statuses" -q '[.[].state]|join(" ")' 2>/dev/null || true)
      case " $states " in
        *" success "*) return 0 ;;
        *" failure "* | *" error "*) return 1 ;;
      esac
    fi
    sleep 10
  done
  return 2
}

# Reverts in a throwaway worktree, so whatever is checked out here stays as it is.
revert_on_main() {
  local sha=$1 dir parents ok=0
  git -C "$ROOT" fetch -q origin main
  git -C "$ROOT" merge-base --is-ancestor "$sha" origin/main || die "$sha is not on main."
  parents=$(git -C "$ROOT" rev-list --parents -n 1 "$sha" | wc -w)
  dir=$(mktemp -d)
  git -C "$ROOT" worktree add -q --detach "$dir" origin/main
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
  local sha=${1:-}
  git -C "$ROOT" fetch -q origin main
  [ -n "$sha" ] || sha=$(git -C "$ROOT" rev-parse origin/main)
  say "Reverting $(git -C "$ROOT" log -1 --format='%h %s' "$sha")"
  revert_on_main "$sha"
  [ -z "${DRY_RUN:-}" ] || return 0
  say "Waiting for the reverted code to deploy (${REVERTED:0:8})…"
  wait_deploy "$REVERTED" || die "The revert is on main but did not deploy. Redeploy the last good build in Railway."
  verify || die "Rolled back, but the site checks still fail. Look at Railway."
  say "Rolled back."
}

ship() {
  local pr=$1 state base head behind sha result=0
  read -r state base head < <(cd "$ROOT" && gh pr view "$pr" --json state,baseRefName,headRefOid -q '[.state,.baseRefName,.headRefOid]|join(" ")')
  [ "$state" = OPEN ] && [ "$base" = main ] || die "PR $pr is $state against $base; only an open PR against main can ship."
  behind=$(gh api "repos/$REPO/compare/main...$head" -q .behind_by)
  [ "$behind" = 0 ] || die "PR $pr is $behind commits behind main: update the branch, let the checks run, try again."
  say "Waiting for the checks of PR $pr…"
  (cd "$ROOT" && gh pr checks "$pr" --watch --fail-fast >/dev/null) || die "The checks are not green (or have not started). Nothing was merged."
  if [ -n "${DRY_RUN:-}" ]; then say "DRY_RUN: checks are green; would merge ${head:0:8}."; return 0; fi
  (cd "$ROOT" && gh pr merge "$pr" --merge --match-head-commit "$head")
  sha=$(cd "$ROOT" && gh pr view "$pr" --json mergeCommit -q .mergeCommit.oid)
  say "Merged as ${sha:0:8}. Waiting for the deploy…"
  wait_deploy "$sha" || result=$?
  if [ $result = 2 ]; then die "No deploy result after 20 minutes. Nothing was reverted: look at Railway, then run: scripts/ship.sh rollback $sha"; fi
  if [ $result = 0 ] && verify; then say "PR $pr is live."; return 0; fi
  say "The deploy or the site check failed: rolling back."
  rollback "$sha"
  exit 1
}

case ${1:-} in
  verify) verify || exit 1 ;;
  rollback) rollback "${2:-}" ;;
  '' | *[!0-9]*) die "usage: scripts/ship.sh <PR number> | rollback [sha] | verify" ;;
  *) ship "$1" ;;
esac
