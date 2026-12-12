# Legacy Java accounting/tax ERP — integration design

**Implemented:** WalletGuard saves an immutable year-end FIFO export and ERP JSON
payload in MySQL, with an outbox event in the same transaction. Debezium captures
the outbox and the worker relays `walletguard.tax.exports.v1`.

**Design only:** the anti-corruption adapter, SOAP endpoint, on-premise Java ERP,
VPN/mTLS network and acknowledgment/reconciliation service are not deployed here.

```mermaid
sequenceDiagram
  participant UI as Tax UI
  participant BFF as WalletGuard BFF
  participant SQL as MySQL export and outbox
  participant CDC as Debezium
  participant Kafka as Kafka tax.exports
  participant Adapter as Anti-corruption adapter
  participant ERP as On-premise Java SOAP ERP
  UI->>BFF: Generate report for UTC disposal year
  BFF->>SQL: Atomic immutable export + outbox insert
  BFF-->>UI: export_id, FIFO totals, CSV/ERP downloads
  SQL->>CDC: Binlog change
  CDC->>Kafka: At-least-once event delivery
  Kafka->>Adapter: Export event (export_id = idempotency key)
  Adapter->>Adapter: Durable inbox, validate, map decimals/currency
  Adapter->>ERP: Rate-limited SOAP over mTLS + VPN
  alt ERP acknowledges
    ERP-->>Adapter: External posting ID + totals
    Adapter->>Adapter: Persist acknowledgment, commit offset
  else ERP down / timeout
    Adapter->>Adapter: Circuit breaker, durable retry with jitter
    Adapter->>Adapter: DLQ after configured budget, operator review
  end
```

## Anti-corruption contract

The adapter keeps legacy naming, rounding, account codes and XML concerns outside
the domain model. Version JSON and SOAP schemas independently. Map `export_id`, user
ERP account reference, UTC tax year, currency, cost-basis method, disposal rows, gross
proceeds, fees, basis and realized gains using exact decimal strings. Resolve ERP
account mappings from a controlled configuration, not an arbitrary client-supplied path.

Illustrative SOAP body (not a live endpoint request):

```xml
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"
               xmlns:tax="urn:legacy-accounting:tax:v1">
  <soap:Body>
    <tax:ImportCapitalGains>
      <tax:IdempotencyKey>example-export-uuid</tax:IdempotencyKey>
      <tax:Year>2025</tax:Year>
      <tax:Currency>USD</tax:Currency>
      <tax:CostBasisMethod>FIFO</tax:CostBasisMethod>
      <tax:CapitalGain>50.00</tax:CapitalGain>
    </tax:ImportCapitalGains>
  </soap:Body>
</soap:Envelope>
```

Use an XML serializer, schema validation and hardened parsing (disable external
entities/DTD resolution). Do not concatenate untrusted values into XML or translate
decimal strings through binary floats. Declare the ERP's rounding rules and currency
scale; preserve source amounts and record any rounding adjustments for reconciliation.

## Idempotency and delivery semantics

- Every export is immutable; `export_id` is the idempotency key. Retrying the same
  payload uses the same key. A corrected report creates a new version with an explicit
  relationship to the superseded export, not a silent overwrite.
- The adapter inbox has a unique export key and stores payload hash, state, attempts,
  timestamps and external posting ID. Same key/different hash is quarantined.
- The ERP should enforce the idempotency key in its own transaction. If it cannot,
  add a Java-side staging table with a unique constraint and a reconciliation lookup.
- A timeout after ERP commit is ambiguous. Query by idempotency key before re-posting.
  Kafka offset commits alone do not create exactly-once SOAP delivery.
- Commit Kafka offsets after the durable inbox state/acknowledgment is stored. Replay
  is safe because both adapter and ERP enforce the key. Preserve event/schema versions.

## ERP downtime, retries and rate limiting

Use a token bucket/concurrency cap matched to ERP capacity (for example, two imports
per second and four in flight, calibrated by measurement). Persist retries with
exponential backoff, jitter, maximum age and a circuit breaker. An extended outage
increases queue depth and lag; it does not lose accepted exports or block portfolio
reads. Bound the queue, alert operators before disk exhaustion, and surface queued,
retrying, failed and reconciled states to an operational UI.

Differentiate transient transport/5xx failures from permanent schema/account/currency
errors. Permanent errors go to operator review/DLQ without infinite retry. Re-drive
only after correction/approval, preserving the original key. Do not automatically
replay every historical message when the ERP recovers; ramp traffic gradually.

## Network and reconciliation

Place the adapter on a restricted integration subnet, use a site-to-site VPN or
private tunnel and mutually authenticated TLS with certificate rotation. Allow only
the required ERP endpoint, validate hostnames, and keep credentials/certificates in a
secret manager. Log correlation/export/posting IDs rather than full sensitive reports.

Daily reconciliation compares export IDs, row counts, currencies, basis/proceeds/fees
and total gains against ERP acknowledgment/status queries. Detect missing, duplicate,
partially posted and mismatched exports. Keep an audit trail of operator corrections,
failed payload hashes and re-drives. Recovery drills should cover ambiguous timeout,
duplicate Kafka delivery, expired certificates and multi-day ERP outages.
