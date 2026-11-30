# Non-Functional Requirements

Each NFR has a measurable acceptance criterion. The column *Prototype test* gives the scaled test used in A2; results are in [../traceability.md](../traceability.md).

## Performance

| ID | Name | Acceptance criterion (A1) | Prototype test |
| --- | --- | --- | --- |
| NF-P1 | Alarm latency | 99 % of high-priority alarms appear on the nurse's screen within 3 s after the delay expires, with 500 connected devices | Integration test: 497 paired devices send data, then the alarm-triggering message; time until the dashboard API returns the alarm < 3 s. The UI polls every 2 s. |
| NF-P2 | Interactive response time | 95 % of 10,000 requests within 2 s with 300 concurrent users | Integration test: 1,000 slot searches from 50 concurrent clients, p95 < 2 s (in-memory data set: 90 slots, 4 patients) |

## Reliability

| ID | Name | Acceptance criterion (A1) | Prototype |
| --- | --- | --- | --- |
| NF-R1 | Availability 99.9 % | ≤ 44 min downtime per month | Deferred (single in-memory instance). Health endpoint `/health` for monitoring is provided. |
| NF-R2 | No data loss on network failure | Gateway buffers 15 min; RPO ≤ 5 min | Deferred (simulated gateway, in-memory store). Messages carry their own timestamp so buffered values keep the correct time. |

## Security

| ID | Name | Acceptance criterion (A1) | Prototype |
| --- | --- | --- | --- |
| NF-S1 | Encryption | TLS 1.3 everywhere; AES-256 at rest | Partial: Secure cookies configurable (`SECURE_COOKIES=true`); TLS terminated by a reverse proxy in production; passwords bcrypt-hashed. Encryption at rest deferred. |
| NF-S2 | Data residency | All data in Swiss data centres | Deployment constraint, not testable in the prototype. |
| NF-S3 | Security testing | 0 open critical/high findings | Partial: security headers (CSP, X-Frame-Options, nosniff), no internals in error responses, input validation, `npm audit` in CI. |

## Usability

| ID | Name | Acceptance criterion (A1) | Prototype |
| --- | --- | --- | --- |
| NF-U1 | Ease of use | SUS ≥ 75; 90 % of test patients book without help in 3 min | E2E test books an appointment in 2 clicks after login. SUS test with users planned for the presentation week. |
| NF-U2 | Accessibility | WCAG 2.1 AA | Partial: semantic HTML, labelled form fields, keyboard focus, live regions for alarms and messages, contrast-checked colours, reduced-motion support. Full audit and 4 languages deferred (English only). |

## Interoperability

| ID | Name | Acceptance criterion (A1) | Prototype |
| --- | --- | --- | --- |
| NF-I1 | Standard interfaces | HL7 FHIR R4, IEEE 11073 SDC | Deferred. The device-data endpoint uses a simplified JSON message modelled on a FHIR Observation. |
