#!/bin/bash
# Asks for the Cloudflare TURN key, tries it, and gives it to the relay only if it works. Nothing is kept on this computer.
cd "$(dirname "$0")" || exit 1
read -rp 'Key ID, then Enter: ' id
read -rsp 'Secret (API token), then Enter (it stays hidden): ' token
echo
id=${id//[[:space:]]/}
token=${token//[[:space:]]/}
if [ -z "$id" ] || [ -z "$token" ]; then echo 'Both are needed. Nothing was saved.'; exit 1; fi

hex='^[0-9a-f]+$'
if [[ ${#id} -ne 32 || ! $id =~ $hex ]]; then
  echo "That is not a TURN Key ID: it should be 32 characters, only 0-9 and a-f. You pasted ${#id} characters. Nothing was saved."; exit 1
fi
# Keys made since late 2026 start with k1. Older ones are 64 characters of 0-9 and a-f.
if [[ $token != k1* && ! ( ${#token} -eq 64 && $token =~ $hex ) ]]; then
  echo "That is not a TURN key's secret: it should start with k1. You pasted ${#token} characters. Make a new key under Realtime > TURN Server and copy the secret it shows once. Nothing was saved."; exit 1
fi

# The token goes in on standard input, so it never shows in the list of running programs.
status=$(printf 'header = "Authorization: Bearer %s"\n' "$token" | curl -s -m 15 -o /dev/null -w '%{http_code}' -K - \
  -H 'Content-Type: application/json' -d '{"ttl":3600}' \
  "https://rtc.live.cloudflare.com/v1/turn/keys/$id/credentials/generate-ice-servers")
case $status in
  2*) echo 'Cloudflare accepts this key. Saving it...' ;;
  000) echo 'Could not reach Cloudflare. Check your connection. Nothing was saved.'; exit 1 ;;
  *) echo "Both look right, but Cloudflare refused them (error $status). The secret probably belongs to a different key: make a new key and copy both values from it. Nothing was saved."; exit 1 ;;
esac
printf %s "$id" | npx wrangler secret put TURN_KEY_ID --config wrangler.toml &&
  printf %s "$token" | npx wrangler secret put TURN_KEY_API_TOKEN --config wrangler.toml &&
  echo 'Done. The relay has its key.'
