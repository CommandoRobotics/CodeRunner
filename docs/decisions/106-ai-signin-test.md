# 106 — Ask AI: sign-in test

Numbered from 100 with the fork's other decisions.

## Decision

Before building Ask AI, `/u/<slug>/ai-test` answers one question: does the token
from "Sign in with GitHub" work for Copilot? Admins only. It sends one small
request and shows the model, the credits used, or GitHub's error.

- Better Auth already stores the token and renews it. Its scopes are
  `read:user user:email`, so it can't write to a repository.
- The Copilot CLI is in the workspace image and runs in the admin's own
  container, as their user, in an empty folder, with commands and edits denied.
- The token is lent in a root-only file that the script deletes at once. It is
  not in the command line, the logs, or the result.
- The work runs in the background and the page reloads, because the server
  closes a request after 30 idle seconds.

Delete the page when Ask AI replaces it.
