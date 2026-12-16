#!/usr/bin/env bash
# Puts the game server behind the droplet's nginx: one `location = /play` in the site that serves
# the API (videogame-api.jero.dev), forwarding the WebSocket to the game server on 127.0.0.1:4002.
# No new DNS record and no new certificate: the multiplayer plan's decision 7 and its Hosting.
#
# The deploy (.github/workflows/play.yml) copies it to ~/videogame-play/. Run it on the droplet,
# once, after the game server's first deploy:
#
#   sudo bash ~/videogame-play/nginx-play.sh --dry-run   # reads and checks; changes nothing
#   sudo bash ~/videogame-play/nginx-play.sh
#
# Bash, not a TypeScript script as scripts/ holds: it runs as root on the droplet, where Node runs
# only inside containers.
#
# Every check comes before any change, and the first that fails stops it with nothing changed:
#   - it runs as root, and nginx's config passes `nginx -t` as it is;
#   - the game server answers on 127.0.0.1:4002 (the plan's order: the server, then nginx), and
#     nginx can carry the sockets its limits allow, two connections each, with room for the API;
#   - the site is enabled and as certbot left it: one server block for the host with TLS, holding
#     one `location /`, and no `location = /play` anywhere but as this script writes it.
# Then it copies the site to /var/backups/videogame-play/, writes the location into the TLS block
# after `location /`, runs `nginx -t` (and puts the copy back if that fails), and reloads nginx,
# which keeps every open socket. It prints what it read, the change as a diff, and how to undo it.
# Run again, it finds the location as it wrote it and changes nothing.

set -euo pipefail

SITE=/etc/nginx/sites-available/videogame-api
ENABLED=/etc/nginx/sites-enabled/videogame-api
HOST=videogame-api.jero.dev
GAME_SERVER=127.0.0.1:4002
BACKUPS=/var/backups/videogame-play
# Sockets waiting for `hello` that the game server takes beside its rooms' (server/server.ts,
# LIMITS.waiting), and the connections kept for the API's own requests.
WAITING=50
API_ROOM=64

# The block it writes, as it writes it (tabs, as certbot's site is indented).
BLOCK=$(
  cat <<'EOF'

	# The game server (docker compose in ~drone/videogame-play), its WebSocket at /play: written
	# by nginx-play.sh (the game UI's server/). This exact path alone: /play/1 and the like go on to
	# the API's location /.
	location = /play {
		proxy_pass http://127.0.0.1:4002;
		proxy_http_version 1.1;
		proxy_set_header Upgrade $http_upgrade;
		proxy_set_header Connection "upgrade";
		proxy_set_header Host $host;
		proxy_set_header X-Real-IP $remote_addr;
		proxy_read_timeout 75s;
		proxy_send_timeout 75s;
	}
EOF
)

dry_run=false
case "${1:-}" in
  '') ;;
  --dry-run) dry_run=true ;;
  *)
    echo "Usage: sudo bash nginx-play.sh [--dry-run]" >&2
    exit 1
    ;;
esac

stop() {
  echo "Stopped, nothing changed: $*" >&2
  exit 1
}

say() { printf '%s\n' "$*"; }

# A block's directives without comments or spacing, to tell the same block from another.
normalized() { sed -e 's/#.*//' -e 's/[[:space:]]//g' | grep -v '^$' || true; }

# --- Reading -----------------------------------------------------------------------------------

[ "$(id -u)" -eq 0 ] || stop "run it as root: sudo bash $0"
command -v nginx >/dev/null || stop "nginx is not installed"
command -v curl >/dev/null || stop "curl is not installed"

say "nginx: $(nginx -v 2>&1 | sed 's/^nginx version: //')"
nginx -t -q 2>/dev/null || stop "nginx's config fails \`nginx -t\` as it is: fix that first"

# The game server, and the room limit it reports: the sockets it may hold.
health=$(curl -fsS --max-time 5 "http://${GAME_SERVER}/health" 2>/dev/null) ||
  stop "the game server does not answer on ${GAME_SERVER}: deploy it first (the plan's order)"
max_rooms=$(printf '%s' "$health" | grep -o '"maxRooms":[0-9]*' | cut -d: -f2)
[ -n "$max_rooms" ] || stop "the game server's health does not say its maxRooms"
server_id=$(printf '%s' "$health" | grep -o '"server":"[^"]*"' | cut -d'"' -f4)
say "Game server: ${server_id:-?} on ${GAME_SERVER}, at most ${max_rooms} rooms"

# What one nginx worker can carry. A socket through nginx is two connections: the player's and the
# one to the game server. The API's requests count against the same number.
config=$(nginx -T 2>/dev/null)
directive() {
  printf '%s\n' "$config" | sed 's/#.*//' | awk -v name="$1" '$1 == name { gsub(";", "", $2); print $2; exit }'
}
worker_connections=$(directive worker_connections)
worker_connections=${worker_connections:-512}
worker_processes=$(directive worker_processes)
worker_processes=${worker_processes:-1}
[ "$worker_processes" = auto ] && worker_processes=$(nproc)
rlimit=$(directive worker_rlimit_nofile)
if [ -z "$rlimit" ]; then
  worker=$(pgrep -f 'nginx: worker process' | head -n 1 || true)
  [ -n "$worker" ] || stop "no nginx worker is running"
  rlimit=$(awk '/^Max open files/ { print $4 }' "/proc/${worker}/limits")
fi
per_worker=$worker_connections
# A worker also holds its logs and listening sockets open: keep 32 files for them.
if [ $((rlimit - 32)) -lt "$per_worker" ]; then
  per_worker=$((rlimit - 32))
fi
capacity=$((per_worker * worker_processes))
sockets=$((2 * max_rooms + WAITING))
needed=$((2 * sockets + API_ROOM))
say "nginx: ${worker_processes} worker(s), worker_connections ${worker_connections}, open files ${rlimit}: about $((capacity / 2)) sockets"
say "The game server's limits: ${sockets} sockets (2 x ${max_rooms} rooms + ${WAITING} waiting), so ${needed} connections with ${API_ROOM} for the API"
[ "$capacity" -ge "$needed" ] ||
  stop "nginx carries ${capacity} connections, under the ${needed} the game server's limits need: raise worker_connections (and worker_rlimit_nofile past 1024) in /etc/nginx/nginx.conf, or PLAY_MAX_ROOMS"

# The site, as certbot left it.
[ -f "$SITE" ] || stop "no site at ${SITE}"
[ "$(readlink -f "$ENABLED" 2>/dev/null || true)" = "$SITE" ] || stop "${ENABLED} is not a link to ${SITE}"

# One line a server block: its first and last lines, whether it listens with TLS, its names, how
# many `location /` and `location = /play` it holds, and where the first of each ends or starts.
blocks=$(awk '
  {
    code = $0
    sub(/#.*/, "", code)
    if (depth == 0 && code ~ /^[ \t]*server[ \t]*\{/) {
      n++; start[n] = NR; tls[n] = 0; root[n] = 0; play[n] = 0; names[n] = "-"
    }
    if (depth == 1 && n > 0) {
      if (code ~ /^[ \t]*listen[ \t].*443.*ssl/) tls[n] = 1
      if (code ~ /^[ \t]*server_name[ \t]/) {
        value = code; sub(/^[ \t]*server_name[ \t]+/, "", value); sub(/[ \t]*;.*/, "", value)
        gsub(/[ \t]+/, ",", value); names[n] = value
      }
      if (code ~ /^[ \t]*location[ \t]+\/[ \t]*\{/) { root[n]++; inroot = 1 }
      if (code ~ /^[ \t]*location[ \t]+=[ \t]*\/play[ \t]*\{/) { play[n]++; inplay = 1; playstart[n] = NR }
    }
    opens = gsub(/\{/, "{", code); closes = gsub(/\}/, "}", code)
    depth += opens - closes
    if (inroot && depth == 1) { rootend[n] = rootend[n] ? rootend[n] : NR; inroot = 0 }
    if (inplay && depth == 1) { playend[n] = playend[n] ? playend[n] : NR; inplay = 0 }
    if (n > 0 && depth == 0 && closes > 0 && !end[n]) end[n] = NR
  }
  END {
    if (depth != 0) print "unbalanced"
    for (i = 1; i <= n; i++)
      printf "%d %d %d %s %d %d %d %d %d\n", start[i], end[i], tls[i], names[i], root[i], rootend[i] + 0, play[i], playstart[i] + 0, playend[i] + 0
  }
' "$SITE")
if grep -q '^unbalanced$' <<<"$blocks"; then
  stop "the braces in ${SITE} do not balance"
fi

tls_blocks=$(awk -v host="$HOST" '$3 == 1 && index("," $4 ",", "," host ",")' <<<"$blocks")
[ "$(grep -c . <<<"$tls_blocks" || true)" -eq 1 ] ||
  stop "${SITE} should hold one server block for ${HOST} with TLS (listen 443 ssl), as certbot left it"
read -r tls_start tls_end _ _ roots root_end plays play_start play_end <<<"$tls_blocks"
say "Site: ${SITE}, ${HOST} with TLS on lines ${tls_start} to ${tls_end}, $(grep -c . <<<"$blocks") server block(s)"
[ "$roots" -eq 1 ] || stop "the TLS block should hold one \`location /\` (the API's); it holds ${roots}"
tls_text=$(sed -n "${tls_start},${tls_end}p" "$SITE")
grep -q 'proxy_pass[[:space:]]\+http://127\.0\.0\.1:4001;' <<<"$tls_text" ||
  stop "the TLS block's \`location /\` does not forward to the API on 127.0.0.1:4001"
others=$(awk -v start="$tls_start" '$1 != start { sum += $7 } END { print sum + 0 }' <<<"$blocks")
[ "$others" -eq 0 ] || stop "another server block in ${SITE} holds a \`location = /play\`"

certificate=$(awk '{ sub(/#.*/, "") } $1 == "ssl_certificate" { gsub(";", "", $2); print $2 }' <<<"$tls_text")
if [ -n "$certificate" ] && [ -r "$certificate" ] && command -v openssl >/dev/null; then
  say "Certificate: ${certificate}, $(openssl x509 -noout -enddate -in "$certificate" | sed 's/notAfter=/until /')"
fi
if [ -r "/etc/letsencrypt/renewal/${HOST}.conf" ]; then
  say "certbot renews it with: $(grep -E '^(authenticator|installer)' "/etc/letsencrypt/renewal/${HOST}.conf" | tr '\n' ' ')(its reload keeps open sockets)"
fi

if [ "$plays" -gt 0 ]; then
  if [ "$plays" -eq 1 ] &&
    [ "$(sed -n "${play_start},${play_end}p" "$SITE" | normalized)" = "$(printf '%s\n' "$BLOCK" | normalized)" ]; then
    say "\`location = /play\` is there already, as this script writes it: nothing to do."
    exit 0
  fi
  stop "the TLS block holds a \`location = /play\` other than the one this script writes (lines ${play_start} to ${play_end}): compare it with the script's and settle it by hand"
fi

# --- Changing ----------------------------------------------------------------------------------

block_file=$(mktemp)
next_site=$(mktemp)
trap 'rm -f "$block_file" "$next_site"' EXIT
printf '%s\n' "$BLOCK" >"$block_file"
sed "${root_end}r ${block_file}" "$SITE" >"$next_site"

if [ "$dry_run" = true ]; then
  say ""
  say "Would add, after line ${root_end} (the end of \`location /\`):"
  diff -u "$SITE" "$next_site" | tail -n +3 || true
  say ""
  say "Dry run: nothing changed. Without --dry-run it backs the site up first."
  exit 0
fi

mkdir -p "$BACKUPS"
backup="${BACKUPS}/videogame-api.$(date -u +%Y%m%dT%H%M%SZ)"
cp -p "$SITE" "$backup"
# Written in place, so the file keeps its owner and mode.
cat "$next_site" >"$SITE"
if ! refusal=$(nginx -t 2>&1); then
  cat "$backup" >"$SITE"
  printf '%s\n' "$refusal" | tail -n 5 >&2
  stop "nginx -t refused the new site, so the copy was put back (${backup})"
fi
if command -v systemctl >/dev/null && systemctl is-active --quiet nginx 2>/dev/null; then
  systemctl reload nginx
else
  nginx -s reload
fi
sleep 1

say ""
say "Added, after line ${root_end}; the site as it was is ${backup}:"
diff -u "$backup" "$SITE" | tail -n +3 || true
say ""

# Through nginx, from here: a socket to /play is upgraded (no Origin, as a program sends none), and
# the API still answers. The socket then closes by itself: no `hello` within 5 s.
upgrade=$(curl -sk --http1.1 --max-time 3 -o /dev/null -w '%{http_code}' \
  --resolve "${HOST}:443:127.0.0.1" \
  -H 'Connection: Upgrade' -H 'Upgrade: websocket' -H 'Sec-WebSocket-Version: 13' \
  -H 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==' "https://${HOST}/play" || true)
api=$(curl -sk --max-time 5 -o /dev/null -w '%{http_code}' --resolve "${HOST}:443:127.0.0.1" \
  "https://${HOST}/v1/health" || true)
say "Through nginx: /play answers ${upgrade} (101 is a socket upgraded), /v1/health ${api} (200)"
say ""
say "To undo it: sudo cp ${backup} ${SITE} && sudo nginx -t && sudo systemctl reload nginx"
if [ "$upgrade" != 101 ] || [ "$api" != 200 ]; then
  echo "nginx was changed and reloaded, but the check above is not 101 and 200: look before players come." >&2
  exit 1
fi
