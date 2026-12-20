# Contributing to Backtrack

Start with the [product principles](PRODUCT.md) and [architecture](docs/architecture.md).
The project license is pending. Review the [third-party inventory](THIRD_PARTY_NOTICES.md)
and discuss contribution terms with maintainers before submitting code.

## Pick a change

Search existing issues first. A reproducible bug report, a clearer setup step
or a test for a missed edge case is a useful first contribution. For a feature,
describe the maintainer decision it improves and discuss scope before building.
Keep secrets, private repository data and security-sensitive reproduction
details out of public issues. Use a private maintainer channel for vulnerabilities.

## Work locally

1. Fork the repository if needed, clone it and branch from current main with
   `git switch -c fix/short-description`.
2. Follow [local development](docs/local-development.md). Keep secrets in ignored
   files. Use disposable services and injected GitHub clients for tests.
3. Make one focused change. Follow existing TypeScript patterns and
   [design guidance](DESIGN.md). Check authorization server-side for each
   workspace and resource. Keep external writes in the worker and shadow
   evaluations side-effect free.
4. Add a regression test for a bug. Preserve applied migrations and add a new
   forward-compatible migration for schema changes. Update relevant docs.
5. Run the [checks](docs/testing.md) and `git diff --check`. Review staged files
   for credentials, generated output and unrelated edits.

## Request review

Use focused conventional commits such as `fix: preserve inbox defer state`.
Open a pull request against main with the problem, change, linked issue and
verification results. Include skipped checks, risks and migration implications.
For visible changes include sanitized desktop and mobile screenshots and
keyboard observations. Review [CI](.github/workflows/ci.yml) failures and
update the same branch with fixes.
