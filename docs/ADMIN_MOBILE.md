# Admin Mobile candidate API

Disabled unless ADMIN_MOBILE_ENABLED=true. Do not enable production until the
migration and integration tests pass, Android is signed with a stable protected
key, and the application is device-tested. The new audience cannot authenticate
web or Scout routes; mobile rejects browser metadata and cookies and requires
its own bearer session. Existing route services retain permission checks.
Only an explicit path and method allowlist is available. Payroll disbursement, access
management, file transfers and Scout mutations remain excluded from writes.
Explicit leave, time-entry and field-report review operations are permitted
through their existing scoped authorization and state validation.
This is not an assertion of desktop feature parity.

## v0.6 candidate additions
Explicit scoped routes for employee invitations, shift offers, crew routes, time corrections, gross payroll registers and earnings calculation workflows, and Scout grants/territory/interaction management. Existing services remain the sole authority for permissions, transitions, audit and revision validation. Tax approval, payroll payments, provider submission and filing mutations remain blocked on mobile until dedicated workflows are validated.

## Release candidate
Adds explicit reporting, website, identity, customer portal, document and payroll recording routes. No generic proxy, external transfers or automated tax filing. The existing services enforce access, state and evidence requirements. Production remains opt-in and requires stable signing and acceptance tests.

## Signed update channel
Separate Admin-only update tables, route, RSA public key and publication token. The manifest identifies the Admin app, exact native runtime and monotonic sequence. Public bundle endpoints contain only application code, never administrative records. Keep private signing credentials off the backend. Provision ADMIN_MOBILE_UPDATE_PUBLIC_KEY (DER SPKI base64) and ADMIN_MOBILE_UPDATE_PUBLISH_TOKEN separately from Scout; unconfigured channels cannot publish.
