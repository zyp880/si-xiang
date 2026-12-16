# Recovered trials

One directory per recovered trial:

```
trials/<partnerId>/<taskId>/
  trial-plan.json
  trial-result.json          # written by `stage-b verify-trial`, never hand-edited
  .task-preflight/…          # decision record + evidence layers + delivery bundle
  .wflow/data/four-symbol/…  # the decision card
```

A directory counts only when `trial-result.json` has `resultVersion: "1.0"` and every
entry in `checks` is `true`. Hand-written results do not count: the verifier must be able
to reproduce them from the bundle.
