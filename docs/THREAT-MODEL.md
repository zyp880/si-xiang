# Threat model

> Scope: the local decision/evidence tool. It records decisions, captures execution and
> artifact evidence, chains the layers and signs a delivery bundle. It is not a policy
> engine, not an identity provider, and not a transparency log.

## Assets

1. The decision record (what was decided, by whom, with what approval).
2. Execution evidence (command, exit code, output hashes).
3. Artifact evidence (paths and hashes).
4. The signoff and the delivery bundle.
5. Keys used for signoff, approval and per-layer signatures.

## Adversaries and threats

| # | Threat | Control | Residual risk |
|:--:|:--|:--|:--|
| T1 | Edit a record after approval to widen what was approved | `contentHash` + hash check before exec/approve/reject; approval binds the approved record hash | A writer with the private key can re-sign; hash is not identity |
| T2 | Run a command that differs from the approved one | `--exec` re-verifies the record hash and schema before spawning | The command string itself is still user-supplied |
| T3 | Post-hoc approval (execute, then approve) | Timing assertions decision ≤ approval ≤ execution ≤ signoff | Clocks are local; a compromised clock can shift claims |
| T4 | Delete or rewrite middle history | Append-only history chain, tail must equal the record | The chain is local; an external anchor is caller-supplied |
| T5 | Swap a whole evidence layer before signing | Linear `layerChain` (decision→execution→artifacts→signoff) checked before signoff | Without per-layer keys, a writer can rebuild the whole chain before signing |
| T6 | Unsigned or self-signed bundle presented as trusted | Unsigned bundles rejected by default; `--require-signature` requires `--trusted-signers` | Trust lists must be distributed out of band |
| T7 | Dirty working tree evidence | Dirty tree is fail-closed; `--allow-dirty` is explicit and marked; verification checks **every** layer's dirty flag | Explicit accept is a human decision |
| T8 | Concurrent writers corrupt evidence | Single-writer lock (atomic mkdir, token-checked release, 10-minute stale takeover); exec holds it for the whole run | Lock is local; NFS semantics are not covered |
| T9 | Fabricate a design-partner trial | `verify-trial` re-verifies the bundle on demand and readiness re-runs it — a hand-written `trial-result.json` does not count | Partner identity and "was the task real" are out of scope |
| T10 | Evidence directory grows without bound | Retention per layer; delivery-referenced archives are protected by both explicit `--prune` and automatic prune | Deleted archives are not recoverable |

## Out of scope

- Cryptographic proof of a human identity (OIDC/HSM/revocation).
- Public transparency logs, timestamp authorities, Merkle proofs.
- Compliance certification (NIST/ISO/EU). The tool organises evidence; it does not certify.

## Reporting

Security reports follow [SECURITY.md](../SECURITY.md): use GitHub private
vulnerability reporting on the canonical repository, include the affected
command, the observed exit code and a minimal reproduction, and do not include
secrets, private keys or personal data.
