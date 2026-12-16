# Stage B — design-partner access kit

Stage B is distribution to design partners. It starts only when **both** halves are true:

1. **Engineering readiness** — checkable by the tool itself (`stage-b readiness`).
2. **External facts** — at least one signed design partner, and at least one real trial
   recovered and verified.

The kit exists so the second half has a concrete interface: a protocol to sign, a plan to
fill, a bundle to return, and a verifier that judges the returned bundle. Until a partner
and a trial actually happen, `stage-b readiness` exits **4 (BLOCKED_EXTERNAL)**. That is
the honest reading: the receiver is ready, the external fact is not.

## Files

| File | Purpose |
|:--|:--|
| `ONBOARDING.md` | Step-by-step partner onboarding |
| `TRIAL-PROTOCOL.md` | What a trial is, what evidence it must return |
| `PRIVACY.md` | What the tool stores and what the partner must redact |
| `trial-plan.schema.json` | Machine schema for `trial-plan.json` |
| `trial-result.schema.json` | Machine schema for the verifier's `trial-result.json` |
| `trial-plan.template.json` | Copy and fill to start a trial |
| `partners/` | One `<partnerId>.json` per registered partner |
| `trials/` | One directory per recovered trial (bundle + `trial-result.json`) |
| `<tmp>/si-xiang-stage-b-engine-report.json` | Local build evidence written by `stage-b report` (not a source file) |

## Commands

```bash
# 1. Issue a pack to hand to a partner
node bin/stage-b.js issue-pack --out ./trial-pack

# 2. After the partner returns a bundle, verify it
node bin/stage-b.js verify-trial ./trials/<partner>/<taskId> --trusted-signers ./trusted.json

# 3. Record the engineering report (product tests + package drift check)
#    default: <tmp>/si-xiang-stage-b-engine-report.json (build evidence, not a source file)
node bin/stage-b.js report

# 4. Ask the gate
node bin/stage-b.js readiness
# exit 0 = READY · exit 4 = BLOCKED_EXTERNAL · exit 2 = NOT_READY
```

## What this kit does not do

It does not contact partners, does not create partner records, and does not accept a
test fixture as a trial. A trial result is produced by the verifier from a real bundle;
a hand-written one does not count.
