#!/bin/sh
# Fixdesk local demo: made-up data in memory, no real services. Nothing here touches production.
cd "$(dirname "$0")/.." || exit 1
PORT="${PORT:-3112}"
export WORKBENCH_KV_LOCAL=1 REPAIR_ORDERS_DEV_MEMORY=1 WORLDPAC_MOCK=1 WORKBENCH_DEV_EMAIL=dev@speedx.test
export MODULE_DATABASE_URL= WORKBENCH_KV_ACCOUNT_ID= WORKBENCH_KV_NAMESPACE_ID= WORKBENCH_KV_API_TOKEN=
export WORLDPAC_USERNAME= WORLDPAC_PASSWORD= ANTHROPIC_API_KEY=
# Nothing is mailed or charged from the demo.
export SMTP_USER= SMTP_PASS= CLOVER_MERCHANT_ID= CLOVER_PRIVATE_KEY=
# Load the made-up data once the server answers.
( for _ in $(seq 1 60); do sleep 2; curl -fsS -X POST "http://localhost:$PORT/api/workbench/demo-seed" >/dev/null 2>&1 && echo "demo data loaded" && break; done ) &
exec npx next dev --port "$PORT"
