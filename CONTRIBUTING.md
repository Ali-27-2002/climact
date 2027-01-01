# Contributing to CLIMACT

المساهمة مرحّب بها بالعربية أو بالإنجليزية: افتح Issue واكتب المشكلة أو الفكرة بأي من اللغتين.

CLIMACT is open source (AGPL-3.0) and built for organizations that measure climate work, first in Iraq. Help is welcome in Arabic or English.

## Where help is most useful

- **Climate methods.** Are the methods in [docs/04-climate-data.md](docs/04-climate-data.md) right for Iraq? A review by someone who works with climate data is needed before the values may be used in reports.
- **Station data.** Comparing our values with measurements of a weather station you may share.
- **Arabic texts**, and a third language for forms, such as Kurdish.
- **Trying it** with a real project, and telling what was hard.

## Before you write code

1. Open an issue, or comment on one, so that two people do not do the same work.
2. Read [CLAUDE.md](CLAUDE.md): the commands and the rules are the same for people and for coding agents. The most important ones:
   - Never invent a climate value, a measurement or a result. Test data stays in tests.
   - Every climate value shows its source, area, period, method, and whether it is observed, modelled or estimated.
   - Never loosen row-level security to solve a permission problem.
   - Every text exists in Arabic and English.
3. [docs/08-installation.md](docs/08-installation.md) tells how to run it. Tests need no account: `npm install`, then `npm test` and `npm run test:schema`.

## Sending a change

One change per pull request, with its tests, and say what you did not test. The owner of the repository approves what is merged. Contributions are published under the same licence as the project, AGPL-3.0-only.

## Security and privacy

Do not report a security problem in a public issue. Use "Report a vulnerability" under the Security tab of the repository. Never put real names, coordinates of protected places, keys or passwords into an issue, a test or a screenshot.
