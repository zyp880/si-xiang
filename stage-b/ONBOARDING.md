# Onboarding a design partner

> A design partner is an organisation or person who uses the tool on a **real** task and
> agrees to have the evidence reviewed. There is no self-service path: a person here
> registers the partner, and the partner signs the trial plan.

## Steps

1. **Agree the boundary.** Confirm the data boundary (`no-pii`, `anonymized`, `other`).
   If `other`, write down what is included in the plan's `scenario` field.
2. **Fill the plan.** Copy `trial-plan.template.json` to `trial-plan.json`.
   - `partnerId` — stable short id (letters, digits, `_`, `-`).
   - `taskId` — the id the partner will use for the real task. It must not start with
     `test-`, `fixture-`, `demo-` or `example-`; those are rejected as fixtures.
   - `startBy` / `endBy` — the trial window (YYYY-MM-DD).
   - `successCriteria` — at least one sentence the partner agrees to be judged by.
   - `signer` — name, role and signing time of the person who accepts the protocol.
3. **Record the partner.** Write `partners/<partnerId>.json`:

   ```json
   {
     "partnerId": "partner-001",
     "name": "Example Studio",
     "contact": "security@example.com",
     "registeredAt": "2026-01-15",
     "consent": true,
     "boundary": "no-pii",
     "planRef": "trials/partner-001/trial-plan.json"
   }
   ```

   `consent` must be `true`; a partner record without it does not count.
4. **Hand over the pack** from `issue-pack` plus this plan. The partner runs their real
   task with the tool and returns the project directory.
5. **Verify the returned bundle** with `verify-trial`. The verifier writes
   `trial-result.json`; do not hand-edit it.
6. **Run `readiness`.** It becomes `READY` (exit 0) only when both the partner record and
   a verified trial result exist.

## What we ask the partner to do

- Use the tool on one real task (no synthetic benchmark).
- Keep the working tree clean while evidence is captured (`--allow-dirty` is visible and
  is rejected by the verifier unless explicitly accepted).
- Sign the signoff with their own key and share the public key fingerprint.
- Return the project directory unchanged.

## What we do not do

- We do not create a partner record on the partner's behalf.
- We do not count a demo or a dry run as a trial.
- We do not claim stage B has started before the gate says READY.
