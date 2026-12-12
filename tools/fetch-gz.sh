#!/usr/bin/env bash
# fetch-gz.sh <url> <out.gz>: save the server's gzip of <url> (kaikki.org keeps one for each file),
# resuming after every cut-off; the server sends it slowly and closes long connections.
url=$1; out=$2
total=$(curl -s -r 0-0 -H 'Accept-Encoding: gzip' -D - -o /dev/null "$url" | tr -d '\r' | sed -n 's|^[Cc]ontent-[Rr]ange: bytes 0-0/||p')
[ -n "$total" ] || { echo "no size for $url"; exit 1; }
for i in $(seq 1 500); do
  have=$(stat -c %s "$out" 2>/dev/null || echo 0)
  [ "$have" -ge "$total" ] && { echo "done $out $have"; exit 0; }
  curl -s -H 'Accept-Encoding: gzip' -C - -o "$out" "$url"
  sleep 5
done
echo "gave up $out"; exit 1
