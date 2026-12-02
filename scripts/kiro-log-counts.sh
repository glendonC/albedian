#!/bin/zsh
# Counts Kiro agent log events per local day for the day table in docs/KIRO.md. Reads only event names, never a chat's words.
# Output: day|model requests|messages|terminal commands|hook evaluations|hook runs
# Per-day counts (log-local timestamps, machine TZ America/New_York). Line-anchored so command text containing event names is not counted.
cd "$HOME/Library/Application Support/Kiro/logs" || exit 1
find . -path '*/exthost/kiro.kiroAgent/Kiro Logs*.log' -type f -print0 | xargs -0 cat | awk '
/^20[0-9][0-9]-[0-9][0-9]-[0-9][0-9] [0-9:.]+ \[[a-z]+\] / {
  d=substr($0,1,10); if (d<"2026-10-31") next
  rest=substr($0,index($0,"] ")+2)
  if (rest ~ /^model\.invoke\.start/) req[d]++
  else if (rest ~ /^fs\.appendMessages\.ok/) msg[d]++
  else if (rest ~ /^\[Terminal\] Executing command/) cmd[d]++
  else if (rest ~ /^\[Hooks\] Considering event/) hc[d]++
  else if (rest ~ /^\[Hooks\] Hook running/) hr[d]++
  seen[d]=1
}
END { for (d in seen) printf "%s|%d|%d|%d|%d|%d\n", d, req[d], msg[d], cmd[d], hc[d], hr[d] }' | sort
