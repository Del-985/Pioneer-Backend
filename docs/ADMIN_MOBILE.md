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
