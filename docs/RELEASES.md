# Releases

Requested by the team on 2026-12-24: every published change gets a version, the team gets a list of what was done, and changes go out in small steps because there are no database backups.

## Numbering

`package.json`, the entry in `CHANGELOG.md` and the merged commit (`0.14.1: …`) always carry the same number. While the product is below 1.0:

- the last number grows for fixes only (`0.14.0` → `0.14.1`),
- the middle number grows when people can do something new (`0.14.1` → `0.15.0`),
- `1.0.0` stays reserved for the first commercial pilot (ROADMAP.md).

`0.14.0` (commit `65c32e9`) is the first numbered version. Earlier milestones in ROADMAP.md have no numbered commit.

## Steps

1. One branch and one pull request per release. Keep it small enough to revert as a whole.
2. Raise the version in `package.json` and `package-lock.json` (`npm version <number> --no-git-tag-version`) and add an entry on top of `CHANGELOG.md`: Czech, written for the whole team, what changed for the person using the app. Say whether the database changes. Then run `npm run news`, which prepares the entry for the page Nastavení → Co je nového (`src/domain/news.json`); a unit test fails when it is missing. Paragraphs after the lists are notes for the team and stay out of the app.
3. Wait for both GitHub checks and the Vercel preview, then squash-merge with the title `<number>: <what changed>`. One version is one commit on `main`. A push to `main` deploys production by itself.
4. When the production deployment is ready, check the site.
5. Hand the list to the team. Optionally someone with write access publishes the GitHub release `v<number>` on that commit with the text of the changelog entry, which also creates the Git tag. Automated sessions are not allowed to create tags or releases.

## Going back

- Fastest: roll the production deployment back in Vercel (needs access to the Vercel project).
- In Git: `git revert <commit of the version>` and push. That is a new release too, with its own number and changelog entry.

Neither touches the data, so the previous version must be able to read whatever the new one saved.

## Data rules while there are no backups

- New information is stored only as optional fields of quotes, orders, messages or the workspace itself. These records keep fields they do not know, so an older version loads them and saves them back unchanged. `tests/unit/newer-data.test.ts` guards that.
- A value the previous version would refuse (another VAT rate, a new unit) needs two releases: the first one only reads it, the second one starts writing it. 0.22.0 reads the VAT rates and units that work in the price list and reduced VAT need, 0.22.1 a price list without any goods.
- Never rename, remove or reinterpret an existing field in the same release that starts writing the new one.
- Products, suppliers, stock movements, vehicles and routes are strict: an older version drops or refuses unknown fields there. Extending them needs a plan of its own.
- A database migration is a separate release: additive only, installed before the application, and only after a backup exists or the owner accepts the risk again (docs/SECURITY_SIGNOFF.md). The steps are below.

## Releasing a migration

For the person with access to the Supabase project. The database address is a secret: keep it out of the repository, chats and shell history shared with others, and store the backup encrypted outside the repository, because it contains data of real customers.

1. Take the backup and make sure it can be read back. Pull request #8 has a drill that restores it into a throwaway database and compares it: `npm run restore:drill -- --report restore-drill.json --save-dump untangle-YYYY-MM-DD.dump` with `SOURCE_DATABASE_URL` set. The minimum without the drill is `pg_dump "$SOURCE_DATABASE_URL" -Fc -n public -n business_hub_private -f untangle-YYYY-MM-DD.dump` followed by `pg_restore --list untangle-YYYY-MM-DD.dump`; accounts of the people are not in it. The free plan of Supabase makes no backups by itself.
2. Install the migration file from the pull request (`supabase db push`, or its whole text at once in the SQL editor of the project). It either applies completely or not at all. The running version keeps working with it.
3. Open the site and save something small in the sample company.
4. Merge the pull request and check the new version.

To go back, roll back the application only (see Going back). Leave the migration installed; it only accepts more than before.
