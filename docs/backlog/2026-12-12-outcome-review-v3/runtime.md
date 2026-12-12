# MOD-005 · Outcome review

## Release A · rollback compatibility

Deploy A first with unchanged configuration. It creates no V3 row and exposes
no new operator action. Verify schema 083, current effective flags, backup,
health and release identity. A accepts only the initial V3 takeover matching
the existing setting. Rehearse B startup and rollback to A before switching.
The pre-A application cannot start once the V3 row exists. Never point an
automatic rollback at that release. After the first operator change retain
a runtime-aware rollback target and use forward repair on ambiguity.

## Release B · operator action

Use the existing operator module list, status, description, P-01 single row
action and P-02 ConfirmationAction with consequences and preserved actions.
Keep keyboard focus, error recovery, audit and version conflict behavior.
No customer menu, role, new surface, layout or control. Use the existing
JobCard policy for discovery even when admission is closed.
