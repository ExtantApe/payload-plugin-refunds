# Changelog

## Unreleased

- Repo set up.
- Proposed a plan for the first version in `docs/design.md`.
- The refunds collection, order balance fields, options and access rules. Both refuse everyone unless the site says otherwise.
- Refund rules and order totals: a refund cannot exceed what is left on the order, and saved refunds cannot be changed.

- Refund lines take product and variant IDs from the order item and ignore caller values.
- The README clarifies that tests run only on MongoDB. Postgres and SQLite are untried.

**Tested:** GitHub CI runs the typecheck, tests and build.

**Not tested:** nothing was run locally. Postgres and SQLite are untried.
