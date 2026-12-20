# Document Security

## Upload controls

- One file per multipart request.
- 8 MB maximum.
- Allowlist: PDF, DOC, DOCX and UTF-8 TXT.
- Signature and extension verification.
- Filename normalization and control-character removal.
- Maximum stored name length 250.
- 20 documents per tender.

## Extraction controls

- PDF maximum 200 pages.
- Extracted text maximum 100,000 characters.
- Parsing runs in a child process.
- Ten-second extraction timeout.
- Worker process termination on timeout.
- Malformed parser responses become 422/503/504 outcomes.

## Remaining limitation

The worker provides process isolation and timeout, not OS memory limits or malware sandbox guarantees.
