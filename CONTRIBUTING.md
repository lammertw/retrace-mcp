# Contributing to retrace-mcp

Thanks for contributing to Retrace.

## Development setup

1. Install dependencies:

```bash
npm install
```

2. Build:

```bash
npm run build
```

3. Run tests:

```bash
npm test
```

## Pull requests

Please include:

- A clear summary of what changed and why
- Tests for behavior changes when applicable
- Documentation updates when user-facing behavior changes

Before opening a PR:

- Run `npm run build`
- Run `npm test`

## Release notes

If your change is user-facing, add a short entry in CHANGELOG.md.

## Code style

- Keep changes minimal and focused.
- Preserve existing naming and structure where possible.
- Avoid unrelated refactors in the same pull request.
- Keep commit messages specific and action-oriented.

## Reporting issues

When filing an issue, include:

- Expected behavior
- Actual behavior
- Steps to reproduce
- Node.js version and operating system
