# Boundary

This page lists what the record can and cannot prove. Keep it next to any public claim.

## What it proves

- A record existed before the work started, and it contains the fields the process requires.
- The record is bound to a task id and a timestamp.
- A verification command was declared.
- The record has not been silently edited since it was written (contentHash + append-only history).
- The approver (when approval is single/dual) is named in the record, not just a tier.

## What it does not prove

### Self-report risk

A record can be filled in by the same agent that did the work. The tool cannot detect that.
Mitigations:

1. The three audit-critical fields (state, approval, verification) require a human confirmation
   step; a suggester can only fill a suggested block.
2. Evidence is visible: a record with no evidence is marked "not grounded" in review.
3. An auditor can re-run the verification command. A record whose command no longer passes is stale.
4. The content hash detects edits after the fact, but the person who wrote the record can still lie.

### Identity is not cryptographic

approvedBy: single means "the process recorded one approver name". It does not prove that the
approver is a unique human. One person with two ids can satisfy it. Until an identity provider is
connected, treat approval as a process constraint, not a proof.

The content hash is not a signature. It detects accidental or silent edits; it does not prove who
wrote the record. Signing belongs to an identity layer.

### Not a legal or compliance opinion

The record is an aid for review. It does not replace legal advice, a compliance review, or a
contract. Do not present it as one.

### Correctness of the judgment

state, confidence and approval are human judgments. The tool checks that they are present and well
formed. It does not check that they are the right judgment.

### Decision quality

The record can show that alternatives were considered (alternatives) and assumptions were listed
(assumptions), but it cannot prove that the list is complete or that the rejected options were
rejected for good reasons. A decision record is a mirror, not a judge.

### Execution evidence (v1.2 sidecar)

The decision record links to a verification command and an artifact path. The optional evidence
layer stores the command, exit code, stdout/stderr hashes, environment, and optional model/prompt/
trace metadata. The model/prompt fields are self-reported by the harness; the CLI cannot observe
which model produced a patch. Artifact provenance (which commit/CI built the file) still needs CI
attestation.

## Out of scope

When a task is outside the tool's boundary, the correct output is state: unknown with an
outOfScopeReason, and exit code 4. No record is written. That is a success of the boundary,
not a failure of the tool.

## Check semantics

The public --check verifies:

- the record exists and its schema is valid;
- the content hash matches (no silent edits);
- the card exists at cardPath and belongs to the same taskId;
- the status is not pending_approval or rejected;
- a single/dual approval has an approvedBy;
- a record that needs human confirmation has a decidedBy;
- optionally, verification.command exits 0 (--run).

It does not verify that state, confidence, risk or approval are semantically correct, and it does not
replace the internal window gate used by the enterprise runtime.

## Evidence layers

- execution.json proves a command ran with this exit code and these output hashes at this time. It
  does not prove why a model chose the command.
- artifacts.json proves the listed files still match their sha256. It does not prove they were built
  from the recorded commit by the recorded CI job.
- signoff.json binds the decision/execution/artifact hashes and, when signed, proves a private-key
  holder signed that payload. It does not prove the signer's legal identity.
- delivery.json proves the four files are the version that was linked and signed. It does not add a
  trust anchor of its own.
