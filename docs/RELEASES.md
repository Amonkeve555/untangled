# Releases

Requested by the team on 2026-12-24: every published change gets a version, the team gets a list of what was done, and changes go out in small steps because there are no database backups.

## Numbering

`package.json`, the Git tag (`v0.14.1`) and the GitHub release always carry the same number. While the product is below 1.0:

- the last number grows for fixes only (`0.14.0` → `0.14.1`),
- the middle number grows when people can do something new (`0.14.1` → `0.15.0`),
- `1.0.0` stays reserved for the first commercial pilot (ROADMAP.md).

`v0.14.0` is the first tagged version. Earlier milestones in ROADMAP.md were never tagged.

## Steps

1. One branch and one pull request per release. Keep it small enough to revert as a whole.
2. Raise the version in `package.json` and `package-lock.json` (`npm version <number> --no-git-tag-version`) and add an entry on top of `CHANGELOG.md`: Czech, written for the whole team, what changed for the person using the app. Say whether the database changes.
3. Wait for both GitHub checks and the Vercel preview, then merge. A push to `main` deploys production by itself.
4. When the production deployment is ready, check the site and create the GitHub release `v<number>` on that commit with the same text as the changelog entry.
5. Hand the list to the team.

## Going back

- Fastest: roll the production deployment back in Vercel (needs access to the Vercel project).
- In Git: revert the merged commits of the release and push. That is a new release too, with its own number and changelog entry.

Neither touches the data, so the previous version must be able to read whatever the new one saved.

## Data rules while there are no backups

- New information is stored only as optional fields of quotes, orders, messages or the workspace itself. These records keep fields they do not know, so an older version loads them and saves them back unchanged. `tests/unit/newer-data.test.ts` guards that.
- Never rename, remove or reinterpret an existing field in the same release that starts writing the new one.
- Products, suppliers, stock movements, vehicles and routes are strict: an older version drops or refuses unknown fields there. Extending them needs a plan of its own.
- A database migration is a separate release: additive only, installed before the application, and only after a backup exists or the owner accepts the risk again (docs/SECURITY_SIGNOFF.md).
