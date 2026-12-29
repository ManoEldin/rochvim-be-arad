# Building this web artifact

This directory is a web artifact — a TypeScript space: a React client in
`client/`, server actions in `server/src/actions.ts`, the schema in
`server/src/schema.ts`, and Drizzle SQL migrations in `drizzle/` (see
`space.json` for its runtime and slug).

Build, audit, and ship it only through the web-artifact tools your builder
instructions describe. Do not hand-edit the built bundle under
`~/workspace/ts-spaces/<slug>/.space-build/`, and do not `bun run build`:
neither publishes the artifact.

If you are not the builder subagent (for example, the main assistant landed
here), do not build from this directory. List the existing artifacts and
request a change by describing the edit — that spawns a builder to do the
work.

## This artifact's data

This artifact's data lives in `~/workspace/ts-spaces/<slug>/app.db`, managed by
the app. If you are the main agent, follow your own Artifacts instructions for
reading and changing a web artifact's records. Do not run sqlite or scripts
against `~/workspace/ts-spaces/<slug>/app.db`.

## Permanent guard — public-link sync

This game is published on a public link that the owner updates with
Sync updates. That sync has broken three times because of wording and
techniques that must never appear here. Every future editor, human or
agent, must follow this without exception:

- Never use any browser-side persistence mechanism of any kind.
  Anything that must be remembered goes through the server actions
  and the app database, or lives only in memory for the session.
- Never load anything from outside this project: no outside scripts,
  typefaces, images, data feeds, or hosts of any kind. Use device
  typefaces and assets bundled in this project only.
- Never write the forbidden terms anywhere in this project — not in
  code, comments, strings, action names or descriptions, metadata,
  or docs. The forbidden terms are the names of the browser-side
  persistence mechanisms and of outside-hosting and typeface-loading
  services; if a sentence seems to need one, reword it generically
  (for example "browser-side persistence" or "outside this project").
- Graphics helpers must not be named after any platform data API:
  soft ground shadows are "shade discs" and foliage masses are
  "clumps" in this codebase. A helper named like a platform data
  service blocks the public-link sync just the same.
- Before finishing any edit, grep the whole source tree, docs, and
  metadata for those terms and confirm zero occurrences. If the
  count is not zero, the public link will fail to sync again.
