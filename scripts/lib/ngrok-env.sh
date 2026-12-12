#!/usr/bin/env bash
# Shared helpers for ngrok camera tunnel. Never echo auth tokens.
# shellcheck shell=bash

ngrok_read_env_key() {
  local file="$1" key="$2"
  [[ -f "$file" ]] || return 0
  # Read value only; callers must not print secrets.
  sed -n "s/^[[:space:]]*${key}[[:space:]]*=[[:space:]]*//p" "$file" | head -1 | tr -d '"' | tr -d "'"
}

# Normalize domain: strip scheme and trailing slash → bare host.
ngrok_normalize_domain() {
  local raw="${1:-}"
  raw="${raw#https://}"
  raw="${raw#http://}"
  raw="${raw%/}"
  printf '%s' "$raw"
}

ngrok_public_url() {
  local domain
  domain="$(ngrok_normalize_domain "${1:-}")"
  [[ -n "$domain" ]] || return 1
  printf 'https://%s' "$domain"
}

ngrok_vars_configured() {
  local root="$1"
  local auth domain
  auth="$(ngrok_read_env_key "$root/.env" NGROK_AUTHTOKEN)"
  domain="$(ngrok_normalize_domain "$(ngrok_read_env_key "$root/.env" NGROK_DOMAIN)")"
  [[ -n "$auth" && -n "$domain" ]]
}
