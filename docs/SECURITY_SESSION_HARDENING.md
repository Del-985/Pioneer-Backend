# SEC-001 / SEC-002 session hardening

HTTP logging removes both request and response header collections. Session
cookies, authorization and other credential-bearing headers must never appear in
HTTP logs. Request method, URL, status and timing remain available.

Employee bearer login now creates an employee-audience session, valid only on
employee bearer endpoints. Web cookie fallback continues to accept only web
sessions, and the existing employee frontend response contract is unchanged.

Migration 076 revokes existing web and customer sessions. Old employee bearer
tokens were indistinguishable from web sessions. Users must sign in again.
Scout and Admin Mobile session audiences are unchanged.

Deployment: ensure migration 076 runs, retire all old backend instances, and
verify login and cross-audience denial. If old instances served traffic during
migration/cutover, revoke web and customer sessions issued before the old
instances stopped. Inspect retained HTTP logs for historical credentials without
copying or exposing them; restrict access and handle retention according to policy.
No historical log exposure is assumed merely from the source finding.
