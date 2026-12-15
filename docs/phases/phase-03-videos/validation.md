---
kind: phase
name: phase-03-videos
status: dirty
issue_count: 3
sources_mtime:
  docs/phases/phase-03-videos/context.md: "2026-12-15T14:48:47-03:00"
  docs/decisions/technical-decisions-phase-03-videos.md: "2026-12-15T11:37:31-03:00"
issues:
  - id: AMB-1
    status: open
    summary: "Numeric limits left open: 10GB vs 10 GiB, part size, retries, throttle"
  - id: AMB-2
    status: open
    summary: "Abandoned uploads/drafts: cleanup noted as needed but not decided"
  - id: AMB-3
    status: open
    summary: "Stream/download response shape (302 vs JSON URL) left open in TD-10"
---

# phase-03-videos — Validation

## Findings

### Inconsistencies

_None._

### Ambiguities

- **AMB-1** — Several parameters that shape contracts and tests have no decided value, and the plan bullet itself says "10GB" (not "10 GiB"). `phase-03-videos/TD-02` gives "part size 64 MiB … maximum file size `10 GiB` … (limits, to confirm)"; `TD-09` gives "e.g. 3 attempts, exponential backoff"; `TD-11` says the higher limit's value "is defined in the plan" (the plan does not exist yet). `/plan-build` would have to invent these numbers with no traceable origin. Explicit choice: (a) record the values in the TDs (part size, maximum size and whether 10GB means 10 GiB or 10^10 bytes, retry attempts and backoff, throttle limit and window, presigned-URL expiry) via `/plan-resolve` (Revision of the existing TDs); or (b) accept that `/plan-build` lists them as explicit "proposed values" in the Technical Specifications, to be confirmed by the user.
- **AMB-2** — `phase-03-videos/TD-02` lists as a con that abandoned multipart uploads need a lifecycle, and `TD-09` creates a `draft` row at upload start, but no TD says whether Phase 03 includes cleanup of drafts and unfinished multipart uploads (the explicit `abort` endpoint exists; automatic expiry is not mentioned). Without a decision, `/plan-build` cannot tell whether it is a deliverable or out of scope. Explicit choice: (a) in scope — state the rule (what expires, after how long, who removes it); (b) out of scope — record it in `## Non-UI / Deferred Capabilities` or as a known limitation so it is not silently omitted.
- **AMB-3** — `phase-03-videos/TD-10` Option A says the API returns a presigned GET URL "(302 redirect or URL in the response)". The API Contracts (status codes, response bodies, Swagger decorators) and the `TD-11` throttling rationale (a 302 may be re-hit on each seek) depend on which one is used. Explicit choice: (a) 302 redirect on the stream/download routes; (b) JSON body with the presigned URL and its expiry; (c) 302 for download and JSON for stream (or the reverse), stating why.

### Missing Decisions

_None._

### Dependency Gaps

_None._

### Inherited Constraint Conflicts

_None._

### Unresolved Open Questions

_None._

### UI Coverage Gaps

_None._

## Resolved Issues

_No issues resolved yet._
