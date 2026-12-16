# Partner registrations

One `<partnerId>.json` per registered design partner:

```json
{
  "partnerId": "partner-001",
  "name": "Example Studio",
  "contact": "security@example.com",
  "registeredAt": "2026-01-15",
  "consent": true,
  "boundary": "no-pii"
}
```

A file counts only when `partnerId`, `name` are non-empty, `consent` is `true` and
`registeredAt` is a YYYY-MM-DD date. Do not keep example files here — a fixture is not a
partner.
