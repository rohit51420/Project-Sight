# Dependency Governance

## Upgraded dependencies

- `react-router-dom`: exact `7.18.7`
- `zod`: exact `4.6.7`

Runtime:

- Node.js `v26.13.0`
- npm `11.20.0`
- React `18.3.1`

React Router 7 and Zod 4 are present in both `package.json` and `package-lock.json`.

## Installation policy

- Installation scripts were not approved or executed.
- Existing clean installation used `npm.cmd ci --ignore-scripts`.
- No lifecycle script approval was added.
- No additional dependencies were installed during PS-01.
- No additional dependencies were installed during PS-02.

## Security audit

- `npm.cmd audit`: zero vulnerabilities.
- `npm.cmd audit --omit=dev`: zero vulnerabilities.

## Provenance and licensing

The lockfile resolves 352 package entries, including integrity hashes and registry tarballs. Registry queries returned:

- React Router DOM 7.18.7: MIT, npm OIDC/GitHub Actions provenance attestation and registry signatures.
- React Router 7.18.7: MIT, registry signatures and the React Router DOM package provenance context.
- Zod 4.6.7: MIT, GitHub Actions trusted-publisher metadata, SLSA provenance attestation and registry signatures.
- esbuild 0.25.12: MIT, registry signatures and repository metadata; no published attestation was returned for this exact version.
- mammoth 1.13.0: BSD-2-Clause, registry signatures.
- pdf-parse 1.1.4: MIT, registry signatures.
- mysql2 3.24.6: MIT, SLSA provenance attestation and registry signatures.
- word-extractor 1.0.4: MIT, registry signatures.
- fsevents 2.3.3: MIT optional macOS package metadata and registry signature.

Lockfile license counts: 308 MIT, 21 ISC, 6 Apache-2.0, 5 BSD-2-Clause, 5 BSD-3-Clause, 1 0BSD, 1 CC-BY-4.0, 1 `(MIT AND Zlib)`, 1 `(MIT OR GPL-3.0-or-later)`, and other permissive identifiers. No GPL-only direct dependency was identified. jszip is dual `(MIT OR GPL-3.0-or-later)`, so license selection/commercial-use terms should be confirmed against the distribution and bundled use case. `caniuse-lite` is CC-BY-4.0. Busboy 1.6.0 and streamsearch 1.1.0 resolve locally as MIT, although neither had a lockfile license field.

Commercial-use obligations, attribution and source-distribution notices were not independently reviewed by legal counsel. This report provides package metadata only and is not a legal guarantee.

## Compatibility

The production build succeeded with the upgraded dependencies. Migration regression tests passed for route matching/navigation and Zod validation behavior.

## MySQL integration image

The disposable PS-01 environment used the official Docker Hub `mysql` image:

- Image reference: `mysql@sha256:62fb722c78b24245ddff1796a0fcee4a49cc5b87e0aaaf20c92d1da9e0a2497b`
- Server version: `8.0.46`
- Image was resolved and pulled before container creation.
- The container was removed after testing and no image update or package dependency change was made to the repository.
