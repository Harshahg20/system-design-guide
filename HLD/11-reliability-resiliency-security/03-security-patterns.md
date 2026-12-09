# Security Patterns — Federated Identity, Gatekeeper, Valet Key (+ AuthN/AuthZ, OAuth2/OIDC, JWT, mTLS, Secrets, OWASP)

> **Roadmap node(s):** Reliability Patterns → Security (Federated Identity, Gatekeeper, Valet Key) · **Level:** Intermediate–Advanced · **Read time:** ~55 min
> **Prerequisites:** [HTTP, TCP, UDP & TLS](../03-networking-dns-cdn/03-http-tcp-udp.md), [API gateway](../04-load-balancing-and-app-layer/05-api-gateway.md), [Security & usage monitoring](../09-monitoring/02-security-and-usage-monitoring.md)

## 1. TL;DR

- **Authentication (authn)** = *who are you?* **Authorization (authz)** = *what may you do?* Design them separately; confusing them (or using an ID token as an API credential) is the #1 junior mistake.
- **Federated Identity** delegates authentication to a trusted **Identity Provider (IdP)** via **OIDC** (modern, JSON/JWT) or **SAML** (enterprise XML) → SSO, one place for MFA, no passwords in your app.
- **Gatekeeper** puts a hardened, minimal-privilege front line (WAF/gateway/reverse proxy) between untrusted clients and trusted backends: validate, sanitise, authenticate, rate limit — *then* forward.
- **Valet Key** gives clients a **short-lived, narrowly-scoped, pre-signed credential** (S3 pre-signed URL, Azure SAS) to access storage directly, keeping bulky data off your servers.
- **OAuth 2.0** is for *delegated authorization* (Authorization Code + **PKCE** for users, Client Credentials for service-to-service); **OIDC** adds identity on top. **JWTs** are signed, not encrypted — validate `alg`, `iss`, `aud`, `exp`, and keep them short-lived.
- **mTLS** authenticates both ends of a connection (zero-trust service mesh); **secrets** belong in a vault with rotation, never in code or images; design against the **OWASP Top 10** (broken access control first).

## 2. Why this matters in interviews

- Almost every case study has a "how do users log in / how is this secured?" follow-up: [API gateway](../04-load-balancing-and-app-layer/05-api-gateway.md), [Dropbox/Drive](../13-case-studies/17-dropbox-google-drive.md) (valet key uploads), [payment system](../13-case-studies/20-payment-system.md) (PCI, idempotency, secrets), [digital wallet/UPI](../13-case-studies/21-digital-wallet-upi.md), [chat](../13-case-studies/11-chat-system-whatsapp.md) (E2E, token auth for WebSockets).
- Interviewers look for **layered defences**, correct OAuth flow selection, token lifecycle thinking (expiry, rotation, revocation), and the *principle of least privilege*. They penalise "we'll just use JWT and be done" or "encrypt everything with our own scheme".
- Frequently reported at: Amazon, Google, Microsoft, Stripe, fintech/health-tech. *Implied by: API gateway, microservices, and file-upload designs.*

## 3. Core concepts (from first principles)

**CIA triad**: Confidentiality, Integrity, Availability. **AAA**: Authentication, Authorization, Accounting (audit). **Defence in depth**: assume any single layer fails.

**Trust boundaries** are where data crosses from less to more trusted — internet → edge, edge → services, service → datastore, tenant → tenant. Put validation, authn/authz and logging at each boundary.

```mermaid
flowchart LR
    U["Untrusted: browser / mobile / partner"] -->|"TLS"| WAF["Gatekeeper: WAF + gateway (authn, rate limit, validate)"]
    WAF -->|"mTLS + verified identity"| SVC["Trusted services (authz per resource)"]
    SVC -->|"least-privilege IAM role"| DB[("Datastore")]
    SVC -->|"short-lived creds from vault"| EXT["3rd-party APIs"]
    U -. "valet key (pre-signed URL)" .-> OS[("Object storage")]
    IdP["Identity Provider (OIDC/SAML)"] -. "ID/access tokens" .-> U
```

---

## Pattern 1: Federated Identity

**Problem.** Every application storing its own usernames/passwords means: password databases to protect (and breach), users juggling credentials, inconsistent MFA/lockout policies, painful onboarding/offboarding (employee leaves — revoke in 40 systems), and B2B customers demanding to use *their* corporate login.

**Solution.** **Delegate authentication to a trusted external Identity Provider (IdP)** using a standard federation protocol. The app (the **Service Provider / Relying Party**) trusts **signed assertions/tokens** issued by the IdP and never sees the password. Benefits: **Single Sign-On (SSO)**, central MFA/conditional access, central deprovisioning (SCIM), and you can federate many IdPs (Google, Okta, Entra ID, customer's AD FS).

**How it works.** OIDC **Authorization Code flow with PKCE** (browser/mobile):

```mermaid
sequenceDiagram
    participant U as User (browser)
    participant A as App (Relying Party)
    participant I as IdP (Okta / Entra / Google)
    U->>A: GET /login
    A-->>U: 302 to IdP /authorize?client_id&redirect_uri&scope=openid profile&state&nonce&code_challenge=S256(verifier)
    U->>I: authenticate (password + MFA)
    I-->>U: 302 to redirect_uri?code=XYZ&state
    U->>A: GET /callback?code=XYZ&state (verify state)
    A->>I: POST /token (code, code_verifier, client auth)
    I-->>A: id_token (JWT) + access_token + refresh_token
    A->>A: validate id_token: signature(JWKS), iss, aud, exp, nonce
    A-->>U: Set-Cookie: session (HttpOnly, Secure, SameSite)
```

**SAML 2.0** (older, XML, browser POST binding) — IdP-initiated or SP-initiated: the IdP posts a signed XML **assertion** to the SP's ACS URL; common for enterprise SaaS (Salesforce, Workday).

| | OIDC | SAML 2.0 |
|---|---|---|
| Format | JSON / JWT | XML |
| Built on | OAuth 2.0 | Standalone |
| Best for | Modern web/mobile/SPAs/APIs | Legacy enterprise SSO |
| Token | ID token (JWT) + access token | Assertion in `SAMLResponse` |
| Mobile/native | Good (PKCE) | Awkward |
| Discovery | `/.well-known/openid-configuration` + JWKS | Metadata XML exchange |
| Logout | RP-initiated / back-channel | SLO (often brittle) |

**When to use.** Any app with users, especially B2B SaaS and enterprises; microservices needing a common identity; consumer "Sign in with Google/Apple".
**When NOT to use.** You need *offline-only* or highly isolated auth (air-gapped); trivially small internal tool with 3 users (still prefer managed IdP); when the IdP becomes a single point of failure without fallback (cache JWKS, handle IdP outage with existing sessions; consider multi-IdP strategy). Federation gives **authentication**, not authorisation — you still enforce roles/permissions locally (or via claims/groups mapping).

**Real-world example.** Okta, Auth0, Microsoft Entra ID (Azure AD), Google Identity, AWS IAM Identity Center/Cognito, Keycloak (open source), Ping Identity; GitHub/Slack "Sign in with SSO"; Kubernetes API server OIDC integration; AWS IAM roles for CI via GitHub OIDC (workload identity federation — no long-lived keys).

**Code (runnable)** — what a Relying Party must validate on an ID token (claims side; signature verified first using the IdP's JWKS — see the JWT section for signature code):

```python
import time

def validate_id_token_claims(claims, *, issuer, client_id, nonce, now=None, leeway=60):
    now = now or time.time()
    errors = []
    if claims.get("iss") != issuer: errors.append("wrong issuer")
    aud = claims.get("aud"); aud = aud if isinstance(aud, list) else [aud]
    if client_id not in aud: errors.append("audience mismatch (token minted for another app)")
    if len(aud) > 1 and claims.get("azp") != client_id: errors.append("azp must equal client_id when multiple audiences")
    if claims.get("exp", 0) < now - leeway: errors.append("expired")
    if claims.get("iat", now) > now + leeway: errors.append("issued in the future")
    if claims.get("nonce") != nonce: errors.append("nonce mismatch (replay / mix-up)")
    return errors

if __name__ == "__main__":
    ok = {"iss": "https://idp.example.com", "aud": "my-app", "exp": time.time() + 300, "iat": time.time(), "nonce": "n-123", "sub": "u1"}
    bad = dict(ok, aud="other-app", exp=time.time() - 3600)
    kw = dict(issuer="https://idp.example.com", client_id="my-app", nonce="n-123")
    print("good token:", validate_id_token_claims(ok, **kw) or "VALID")
    print("bad token :", validate_id_token_claims(bad, **kw))
```

**Config sketch** (Kubernetes API server trusting an OIDC IdP; GitHub Actions → AWS via OIDC, no static keys):

```yaml
# kube-apiserver flags
--oidc-issuer-url=https://login.example.com --oidc-client-id=k8s --oidc-username-claim=email --oidc-groups-claim=groups
# AWS IAM role trust policy for GitHub Actions
Principal: {Federated: arn:aws:iam::123456789012:oidc-provider/token.actions.githubusercontent.com}
Condition: {StringEquals: {"token.actions.githubusercontent.com:sub": "repo:acme/app:ref:refs/heads/main"}}
```

**Interview questions.**
- *OIDC vs OAuth 2.0 vs SAML?* OAuth 2.0 = delegated **authorisation** (access tokens to call APIs). OIDC = identity layer on OAuth (ID token proves who the user is). SAML = older XML-based SSO. Use OIDC for new apps.
- *What if the IdP is down?* Existing sessions continue (session cookie/refresh); cache JWKS; new logins fail → degrade (read-only?), status page, optional break-glass local admin accounts stored securely, multi-IdP for critical apps.
- *How do you map federated users to local permissions?* Use stable `sub` (not email) as the key, map IdP groups/claims → roles (RBAC/ABAC), JIT provisioning or SCIM for lifecycle, re-evaluate on each token refresh.

---

## Pattern 2: Gatekeeper

**Problem.** Backend services hold sensitive data and powerful permissions. Exposing them directly to the internet means every service must defend itself against malformed input, injection, DDoS and unauthenticated access — and a vulnerability in any one gives an attacker **direct access** to credentials, storage and internal networks.

**Solution.** Put a **dedicated, hardened broker (the gatekeeper) in front of the trusted hosts**. The gatekeeper is the only component exposed to untrusted clients; it **validates and sanitises requests, authenticates callers, enforces rate limits and protocol conformance**, then forwards *only well-formed, authorised* requests to the **trusted host** over a separate, restricted channel. It has **limited privileges** — it cannot reach the data store directly, holds no business secrets — so compromising it yields little. The trusted hosts accept connections *only from* the gatekeeper (network policy/security groups/mTLS).

**How it works.**

```mermaid
flowchart LR
    I["Internet / untrusted clients"] --> GK["Gatekeeper: WAF, TLS termination, authn (JWT/API key), schema validation, rate limit, logging"]
    GK -->|"sanitised, authenticated request over mTLS/private link"| TH["Trusted host / services"]
    TH --> DB[("Data store")]
    GK -. "no direct access" .- DB
    subgraph DMZ
      GK
    end
    subgraph Private["Private subnet (no public IP)"]
      TH
      DB
    end
```

Hardening checklist: minimum privileges; separate network zone (DMZ); no secrets for downstream beyond a narrow service identity; strict input validation (allow-list, size limits, content-type); protocol normalisation (reject smuggling/ambiguous requests); central logging and alerting; independent patching/deploy cadence; run as non-root, read-only filesystem.

**When to use.** Public APIs; handling sensitive data (PII, payment); anywhere you want a single enforcement point for authn, quotas and WAF; regulatory zoning (PCI DSS network segmentation).
**When NOT to use.** Internal-only low-risk prototypes (overhead); as the **only** defence — services must still validate authz (a compromised gateway or internal attacker bypasses it → *zero trust: authenticate every hop*); when the gatekeeper becomes a performance bottleneck/SPOF (scale horizontally, multi-AZ, keep it stateless).

**Real-world example.** **AWS WAF + CloudFront + API Gateway/ALB** in front of private VPC services; **Cloudflare**/Akamai edge; **NGINX/Envoy/Kong** gateways ([API gateway](../04-load-balancing-and-app-layer/05-api-gateway.md)) with JWT and rate-limit plugins; **ModSecurity + OWASP Core Rule Set**; Azure Application Gateway with WAF; BeyondCorp's access proxy (identity-aware proxy) at Google; Istio ingress gateway + `RequestAuthentication`/`AuthorizationPolicy`.

**Code (runnable)** — a minimal gatekeeper pipeline: authenticate → validate/sanitise → rate limit → forward only a *reduced, trusted* request:

```python
import re, time

class Reject(Exception):
    def __init__(self, code, msg): super().__init__(msg); self.code = code

VALID_API_KEYS = {"key-abc": "tenant-1"}
SCHEMA = {"item_id": re.compile(r"^[A-Za-z0-9_-]{1,32}$"), "qty": re.compile(r"^[1-9][0-9]{0,2}$")}
MAX_BODY = 1024

class Gatekeeper:
    def __init__(self, trusted_backend, per_min=3, clock=time.monotonic):
        self.backend, self.per_min, self.clock, self.hits = trusted_backend, per_min, clock, {}
    def handle(self, headers, params, raw_len):
        tenant = VALID_API_KEYS.get(headers.get("x-api-key"))                      # 1) authenticate
        if not tenant: raise Reject(401, "unauthenticated")
        if raw_len > MAX_BODY: raise Reject(413, "body too large")                  # 2) size limit
        if set(params) - set(SCHEMA): raise Reject(400, "unknown parameter")        # 3) allow-list schema
        for k, rx in SCHEMA.items():
            if not rx.fullmatch(str(params.get(k, ""))): raise Reject(400, f"invalid {k}")
        now = self.clock(); window = [t for t in self.hits.get(tenant, []) if now - t < 60]   # 4) rate limit
        if len(window) >= self.per_min: raise Reject(429, "rate limited")
        self.hits[tenant] = window + [now]
        return self.backend({"tenant": tenant, **params})                            # 5) forward ONLY validated fields + verified identity

if __name__ == "__main__":
    gk = Gatekeeper(lambda req: {"status": 200, "order": req})
    tests = [({"x-api-key": "key-abc"}, {"item_id": "sku_1", "qty": "2"}),
             ({"x-api-key": "nope"}, {"item_id": "sku_1", "qty": "2"}),
             ({"x-api-key": "key-abc"}, {"item_id": "1; DROP TABLE orders", "qty": "2"}),
             ({"x-api-key": "key-abc"}, {"item_id": "sku_1", "qty": "2", "is_admin": "true"})]
    for h, p in tests:
        try: print("OK    ", gk.handle(h, p, 100))
        except Reject as e: print(f"REJECT {e.code} {e}")
    for _ in range(3):
        try: gk.handle({"x-api-key": "key-abc"}, {"item_id": "a", "qty": "1"}, 10)
        except Reject as e: print(f"REJECT {e.code} {e}")
```

**Config sketch** (Kong/NGINX-style gatekeeper + AWS security group so backends accept traffic only from it):

```hcl
resource "aws_security_group_rule" "backend_from_gateway_only" {
  type = "ingress"  from_port = 8080  to_port = 8080  protocol = "tcp"
  security_group_id        = aws_security_group.backend.id
  source_security_group_id = aws_security_group.gateway.id       # no 0.0.0.0/0 on the backend, ever
}
```

**Interview questions.**
- *Gatekeeper vs API gateway vs WAF vs reverse proxy?* They overlap: the gatekeeper is the **role** (hardened, minimal-privilege choke point); WAF inspects L7 attack signatures; API gateway adds routing/aggregation/quotas ([offloading](../10-cloud-design-patterns/01-design-and-implementation-patterns.md#pattern-7-gateway-offloading)); reverse proxy is the mechanism. Real stacks chain them: CDN/WAF → gateway → services.
- *Is it enough to secure the perimeter?* No — zero trust: mTLS between services, per-service authz, least-privilege IAM; the gatekeeper reduces attack surface but is one layer.
- *What if the gatekeeper is compromised?* It has limited credentials and network reach; logs + anomaly detection; backends re-validate identity (signed JWT/mTLS SAN) and authorisation, never trust headers set by "someone upstream" without verification.

---

## Pattern 3: Valet Key

**Problem.** Clients must upload/download large objects (photos, 5 GB videos, backups). Routing bytes through your app servers burns CPU, memory, bandwidth, ties up connections and limits scale. Handing clients your cloud credentials is a catastrophe; making the bucket public is a data breach waiting to happen.

**Solution.** Authenticate and authorise the user in your app, then **mint a valet key**: a **short-lived, narrowly scoped, cryptographically signed token or URL** (S3 pre-signed URL, Azure SAS token, GCS signed URL) that allows **one specific operation on one specific resource** until expiry. The client talks **directly to the storage service**, which verifies the signature. Your servers handle only metadata and authorisation. Like a car's valet key: starts the car, but doesn't open the trunk or glovebox. *(Data-path view in [Data management patterns → Valet Key](../10-cloud-design-patterns/02-data-management-patterns.md#pattern-8-valet-key); here: security design, S3 specifics and pitfalls.)*

**How it works** (S3 upload, with post-upload processing):

```mermaid
sequenceDiagram
    participant C as Client
    participant A as API (authenticated)
    participant IAM as IAM / STS credentials
    participant S3 as S3 bucket (private)
    participant E as S3 event -> SQS/Lambda
    C->>A: POST /uploads {filename, size, content_type} + access token
    A->>A: authz (may this user upload?), quota check, validate type/size, choose object key uploads/u42/uuid
    A->>IAM: sign with role credentials (least privilege: s3:PutObject on uploads/u42/*)
    A-->>C: pre-signed PUT URL (X-Amz-Expires=300) + required headers
    C->>S3: PUT object (signature + expiry verified by S3)
    S3-->>E: ObjectCreated event
    E->>A: scan (antivirus), validate magic bytes, thumbnail, mark READY
    C->>A: GET /files/{id} -> authz -> pre-signed GET URL (short TTL) or CDN signed URL
```

**How an S3 pre-signed URL is secured (SigV4 query signing):** the URL contains `X-Amz-Credential` (access key + scope), `X-Amz-Date`, `X-Amz-Expires` (max 7 days for IAM users; **bounded by the signing credentials' lifetime** — with STS/role credentials the URL dies when the session expires, often ≤ 1–12 h), `X-Amz-SignedHeaders`, and `X-Amz-Signature` = HMAC-SHA256 over the canonical request (method, path, query, signed headers), using a key derived from the secret via date/region/service. **Anything in the signed request can't be changed** (key, method, signed headers) without invalidating the signature. S3 also re-checks that the **signer still has permission** at request time.

**When to use.** Direct uploads/downloads of large or numerous files; offloading bandwidth; temporary sharing links; mobile apps; avoiding proxying through gateway limits (API Gateway 10 MB, Lambda 6 MB payload).
**When NOT to use.** Small payloads (extra round-trip); when content must be inspected/transformed *before* it lands (use a staging bucket + async scan, never serve unscanned uploads); when you need **instant revocation** (a pre-signed URL can't be revoked individually — keep TTL tiny, or use CDN signed cookies + deny-lists, or rotate the signing identity in an emergency); when the signing identity has broad permissions (the URL inherits **at most** the signer's rights).

**Real-world example.** **S3 pre-signed URLs/POST policies**, **CloudFront signed URLs/cookies** for premium video, **Azure Blob SAS** (service SAS, user-delegation SAS signed by Entra ID — preferred over account-key SAS), **GCS signed URLs**; Dropbox/Google Drive/Instagram/Slack direct uploads; **tus** resumable uploads; Snowflake/Databricks pre-signed stage URLs.

**Code (runnable)** — a from-scratch AWS **SigV4 pre-signed S3 URL** generator (stdlib only; I verified it produces byte-identical URLs to `boto3`'s `generate_presigned_url`), plus tamper detection:

```python
import datetime, hashlib, hmac
from urllib.parse import quote

def _hmac(key, msg): return hmac.new(key, msg.encode(), hashlib.sha256).digest()

def presign_s3(method, bucket, key, region, access_key, secret_key, expires=300, now=None):
    now = now or datetime.datetime.now(datetime.timezone.utc)
    amz_date, date = now.strftime("%Y%m%dT%H%M%SZ"), now.strftime("%Y%m%d")
    host = f"{bucket}.s3.amazonaws.com" if region == "us-east-1" else f"{bucket}.s3.{region}.amazonaws.com"
    path = "/" + quote(key, safe="/~")
    scope = f"{date}/{region}/s3/aws4_request"
    q = {"X-Amz-Algorithm": "AWS4-HMAC-SHA256", "X-Amz-Credential": f"{access_key}/{scope}",
         "X-Amz-Date": amz_date, "X-Amz-Expires": str(expires), "X-Amz-SignedHeaders": "host"}
    canon_qs = "&".join(f"{quote(k, safe='~')}={quote(v, safe='~')}" for k, v in sorted(q.items()))
    canonical = "\n".join([method, path, canon_qs, f"host:{host}\n", "host", "UNSIGNED-PAYLOAD"])
    to_sign = "\n".join(["AWS4-HMAC-SHA256", amz_date, scope, hashlib.sha256(canonical.encode()).hexdigest()])
    k = _hmac(_hmac(_hmac(_hmac(("AWS4" + secret_key).encode(), date), region), "s3"), "aws4_request")
    return f"https://{host}{path}?{canon_qs}&X-Amz-Signature={hmac.new(k, to_sign.encode(), hashlib.sha256).hexdigest()}"

if __name__ == "__main__":
    AK, SK = "AKIDEXAMPLE", "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY"        # example credentials from AWS docs
    t = datetime.datetime(2030, 1, 2, 3, 4, 5, tzinfo=datetime.timezone.utc)
    url = presign_s3("PUT", "my-bucket", "uploads/u42/abc.png", "us-east-1", AK, SK, 300, t)
    print(url)
    same = presign_s3("PUT", "my-bucket", "uploads/u42/abc.png", "us-east-1", AK, SK, 300, t)
    other_key = presign_s3("PUT", "my-bucket", "uploads/u99/evil.png", "us-east-1", AK, SK, 300, t)
    get_method = presign_s3("GET", "my-bucket", "uploads/u42/abc.png", "us-east-1", AK, SK, 300, t)
    sig = lambda u: u.rsplit("=", 1)[1][:12]
    print("deterministic:", sig(url) == sig(same), "| different key -> different sig:", sig(url) != sig(other_key),
          "| GET != PUT sig:", sig(url) != sig(get_method))
```

**Config / usage sketch** (what you'd actually run in production with the SDK, including the controls that matter):

```python
# boto3 (production usage; needs `pip install boto3` and AWS credentials/role)
import boto3
from uuid import uuid4
from botocore.config import Config

user_id, key = "u42", "uploads/u42/existing-file-id"       # server-chosen, never client-chosen
s3 = boto3.client("s3", config=Config(signature_version="s3v4"))
upload = s3.generate_presigned_post(                       # POST policy lets you enforce size & type server-side
    Bucket="media-uploads", Key=f"uploads/{user_id}/{uuid4()}",
    Fields={"Content-Type": "image/png", "x-amz-server-side-encryption": "aws:kms"},
    Conditions=[["content-length-range", 1, 10_000_000], {"Content-Type": "image/png"},
                {"x-amz-server-side-encryption": "aws:kms"}],
    ExpiresIn=300)
download = s3.generate_presigned_url("get_object", Params={"Bucket": "media-uploads", "Key": key,
            "ResponseContentDisposition": "attachment"}, ExpiresIn=60)
```

```json
{ "Sid": "DenyInsecureAndPublic", "Effect": "Deny", "Principal": "*", "Action": "s3:*",
  "Resource": ["arn:aws:s3:::media-uploads", "arn:aws:s3:::media-uploads/*"],
  "Condition": {"Bool": {"aws:SecureTransport": "false"}} }
```

(plus **S3 Block Public Access** ON, bucket CORS limited to your origins, SSE-KMS, separate "quarantine" prefix/bucket scanned before promotion.)

**Pitfalls & security checklist.**
- ⚠️ **Over-broad signer**: URL inherits signer's permissions — sign with a role limited to `uploads/${user}/*`.
- ⚠️ **Long expiry / reusable links**: use 1–5 min for uploads, ≤ 15 min for downloads; single-use isn't natively supported → add object-key uniqueness and idempotent completion step.
- ⚠️ **Path/key control**: *you* choose the key (server-generated UUID); never let the client dictate it (path traversal, overwriting others' files).
- ⚠️ **Content validation**: enforce `content-length-range`, `Content-Type`, checksum (`x-amz-checksum-sha256`); don't trust extension; scan before use; serve user content from a **separate domain** (stored-XSS isolation) with `Content-Disposition: attachment` where appropriate.
- ⚠️ **Leakage**: URLs end up in logs, referrers, chat; treat as bearer credentials; avoid logging query strings.
- ⚠️ **Revocation**: not individually possible; keep TTL short.

**Interview questions.**
- *Why is a pre-signed URL safe to hand to a client?* It carries a signature (HMAC with a secret the client never sees) bound to method, resource, expiry; S3 recomputes and compares. Client can't alter any signed field. It's a bearer token though — anyone holding it can use it until expiry.
- *Valet key vs proxying uploads through the app?* Valet key scales with the storage service and cuts your bandwidth cost; proxying lets you inline-scan/transform but needs capacity and larger timeouts. Most designs: valet key + async post-processing.
- *Multipart/large uploads?* Initiate multipart upload server-side, return per-part pre-signed URLs (each part 5 MB–5 GB, up to 10,000 parts), client uploads parts in parallel, then server calls `CompleteMultipartUpload`; abort incomplete uploads with a lifecycle rule.
- *Valet key vs OAuth access token?* OAuth tokens authorise API calls to a resource server, scopes/revocable; a valet key is a self-contained capability URL for a specific object, validated by the storage layer without calling your auth service.

---

## Authentication vs authorization

| | Authentication (authn) | Authorization (authz) |
|---|---|---|
| Question | Who are you? | What may you do? |
| Happens | Once per session/token (+ step-up) | On **every** request, per resource/action |
| Mechanisms | Passwords + MFA, passkeys/WebAuthn, OIDC/SAML, API keys, mTLS certs | RBAC, ABAC, ReBAC (Zanzibar), ACLs, OAuth scopes, policy engines (OPA, Cedar) |
| Output | Identity (`sub`) + assurance level (`acr`/`amr`) | Allow / deny (+ filters) |
| Failure code | **401 Unauthorized** (really "unauthenticated") | **403 Forbidden** (404 to hide existence) |

**Models.** **RBAC** (roles → permissions; simple; role explosion), **ABAC** (policies on attributes: user dept, resource tag, time, risk; flexible), **ReBAC** (relationship graph, e.g. Google Zanzibar / SpiceDB / OpenFGA: `doc:readme#viewer@user:alice`; fits sharing models like Drive/GitHub). Enforce authz **server-side, at the resource, every time** (the #1 OWASP issue is broken access control); centralise decisions in a policy service/library, but keep enforcement points in each service (PEP/PDP model).

**MFA & credentials.** Prefer **passkeys/WebAuthn** (phishing-resistant) over SMS OTP; hash passwords with **Argon2id/bcrypt/scrypt** (never SHA-256 alone), per-user salt, pepper in HSM/KMS; rate-limit + lockout; breached-password checks; session cookies `HttpOnly; Secure; SameSite=Lax/Strict`; rotate session id on login; absolute + idle timeouts.

**Sessions vs tokens.** Server-side sessions (opaque id in cookie → Redis) are revocable instantly and small; stateless JWTs avoid lookups but are hard to revoke. Many systems use **short-lived access tokens (5–15 min) + rotating refresh tokens** with server-side revocation list/denylist or token introspection ([stateless vs stateful](../01-foundations/03-performance-vs-scalability.md), [horizontal scaling & sessions](../04-load-balancing-and-app-layer/03-horizontal-scaling.md)).

---

## OAuth 2.0 and OIDC flows

OAuth 2.0 (RFC 6749) lets an app obtain a **scoped access token** to act on a user's behalf **without the user's password**. Roles: **Resource Owner** (user), **Client** (app), **Authorization Server** (IdP), **Resource Server** (API).

| Flow | Use for | Notes |
|---|---|---|
| **Authorization Code + PKCE** | Web apps, SPAs, mobile/native — **default for user flows** | PKCE (RFC 7636) binds the code to the client via `code_verifier` → protects against code interception; OAuth 2.1 makes it mandatory for all clients |
| **Client Credentials** | Machine-to-machine, service accounts, cron jobs | No user; client authenticates with secret/private-key JWT/mTLS |
| **Refresh Token** | Renew access tokens silently | Rotate on use; detect reuse (theft) → revoke family |
| **Device Authorization** | TVs, CLIs, IoT without browsers | User approves on second device with a code |
| **Token Exchange / On-behalf-of** | Service A calls B as the user | Downscope; audience-restrict |
| ~~Implicit~~ | **Deprecated** (tokens in URL fragment) | Use code + PKCE |
| ~~Resource Owner Password~~ | **Deprecated** | Client sees password; breaks MFA/SSO |

```mermaid
sequenceDiagram
    participant S as SPA / mobile client
    participant AS as Authorization server
    participant API as Resource server (API)
    S->>S: code_verifier = random 43-128 chars, challenge = BASE64URL(SHA256(verifier))
    S->>AS: /authorize ... code_challenge, code_challenge_method=S256, state, scope
    AS-->>S: code (via redirect)
    S->>AS: /token code + code_verifier
    AS->>AS: SHA256(verifier) == stored challenge ?
    AS-->>S: access_token (15 min), refresh_token (rotating)
    S->>API: Authorization: Bearer access_token
    API->>API: verify signature/audience/scope (or introspect) -> authorize
```

**Scopes vs claims vs roles:** *scopes* limit what the **client** may do for the user (`orders:read`); *claims* describe the **user** (`email`, `groups`); *roles/permissions* are your authz model — don't conflate scope with permission (a token with `orders:write` still requires the user to *own* that order).

**Access token vs ID token:** ID token = proof of authentication for the **client**; never send it to APIs. Access token = for the resource server (audience = API). **Opaque tokens** (introspection, instant revocation, no data leakage) vs **JWT access tokens** (local validation, scalability, stale until expiry).

**Code (runnable)** — PKCE verifier/challenge generation and server-side verification (RFC 7636 test vector included):

```python
import base64, hashlib, secrets

def b64url(b: bytes) -> str: return base64.urlsafe_b64encode(b).rstrip(b"=").decode()

def make_pkce():
    verifier = b64url(secrets.token_bytes(32))                 # 43 chars, high entropy
    return verifier, b64url(hashlib.sha256(verifier.encode()).digest())

def server_verify(stored_challenge, presented_verifier):
    return secrets.compare_digest(b64url(hashlib.sha256(presented_verifier.encode()).digest()), stored_challenge)

if __name__ == "__main__":
    # RFC 7636 appendix B test vector
    v = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"
    print("RFC vector ok:", b64url(hashlib.sha256(v.encode()).digest()) == "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM")
    verifier, challenge = make_pkce()
    print("legit client  :", server_verify(challenge, verifier))
    print("code thief    :", server_verify(challenge, b64url(secrets.token_bytes(32))))   # attacker has code but not verifier
```

---

## JWT pitfalls

A **JWT** = `base64url(header).base64url(payload).base64url(signature)`. **Signed (JWS), not encrypted** — anyone can read the payload; never put secrets/PII you wouldn't show the user. Signature gives **integrity** and authenticity.

| Pitfall | Attack / impact | Defence |
|---|---|---|
| **`alg: none`** accepted | Forged tokens with no signature | Server-side **algorithm allow-list**; reject `none` |
| **Algorithm confusion** (RS256 → HS256 using the public key as HMAC secret) | Attacker signs with public key | Pin algorithm per key; use `kid` → key with fixed alg |
| Not validating **`aud`**, **`iss`** | Token for service A replayed on B | Validate issuer + audience every time |
| Not checking **`exp`/`nbf`** or long lifetimes | Stolen token valid for days | 5–15 min access tokens, refresh rotation |
| Weak HS256 secret | Offline brute force | ≥ 256-bit random secret, or asymmetric keys |
| Storing JWT in `localStorage` | XSS steals token | `HttpOnly; Secure; SameSite` cookies (BFF pattern) or in-memory + short life |
| **No revocation** | Can't log out/ban instantly | Short TTL + denylist/`jti` + token introspection for sensitive ops |
| Trusting unsigned header params (`jku`, `x5u`, `kid` path traversal/SQLi) | Attacker points to own key | Ignore/allow-list `jku`; sanitise `kid`; fetch JWKS from configured URL only |
| Sensitive data in payload | Disclosure | Keep minimal; use JWE or opaque tokens |
| Using JWT as session without need | Complexity, revocation pain | Server sessions are fine for first-party web |
| Clock skew | Spurious expiry | Small leeway (≤ 60 s), NTP |

**Code (runnable)** — HS256 JWT with strict verification, and demonstrations of the classic attacks being rejected:

```python
import base64, hashlib, hmac, json, time

def b64u(b): return base64.urlsafe_b64encode(b).rstrip(b"=").decode()
def b64d(s): return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))

def sign_hs256(claims, secret, header=None):
    h = b64u(json.dumps(header or {"alg": "HS256", "typ": "JWT"}, separators=(",", ":")).encode())
    p = b64u(json.dumps(claims, separators=(",", ":")).encode())
    sig = b64u(hmac.new(secret, f"{h}.{p}".encode(), hashlib.sha256).digest())
    return f"{h}.{p}.{sig}"

def verify(token, secret, *, issuer, audience, allowed_algs=("HS256",), leeway=30, now=None):
    try: h, p, s = token.split(".")
    except ValueError: raise ValueError("malformed token")
    header = json.loads(b64d(h))
    if header.get("alg") not in allowed_algs: raise ValueError(f"alg {header.get('alg')!r} not allowed")   # kills alg=none / confusion
    expected = b64u(hmac.new(secret, f"{h}.{p}".encode(), hashlib.sha256).digest())
    if not hmac.compare_digest(expected, s): raise ValueError("bad signature")                            # constant-time compare
    c, now = json.loads(b64d(p)), now or time.time()
    if c.get("iss") != issuer: raise ValueError("bad issuer")
    if audience not in ([c["aud"]] if isinstance(c.get("aud"), str) else c.get("aud", [])): raise ValueError("bad audience")
    if "exp" not in c or c["exp"] < now - leeway: raise ValueError("expired or missing exp")
    if c.get("nbf", 0) > now + leeway: raise ValueError("not yet valid")
    return c

if __name__ == "__main__":
    SECRET = b"\x01" * 32; kw = dict(issuer="https://auth.example.com", audience="orders-api")
    good = sign_hs256({"sub": "u1", "iss": kw["issuer"], "aud": "orders-api", "exp": time.time() + 600, "scope": "orders:read"}, SECRET)
    print("valid:", verify(good, SECRET, **kw)["sub"])
    h, p, _ = good.split(".")
    attacks = {
        "alg=none forgery": f"{b64u(json.dumps({'alg': 'none', 'typ': 'JWT'}).encode())}.{p}.",
        "tampered payload (scope=admin)": f"{h}.{b64u(json.dumps({'sub': 'u1', 'iss': kw['issuer'], 'aud': 'orders-api', 'exp': time.time() + 600, 'scope': 'admin'}).encode())}.{good.split('.')[2]}",
        "expired": sign_hs256({"sub": "u1", "iss": kw["issuer"], "aud": "orders-api", "exp": time.time() - 3600}, SECRET),
        "wrong audience": sign_hs256({"sub": "u1", "iss": kw["issuer"], "aud": "billing-api", "exp": time.time() + 600}, SECRET),
        "wrong signing key": sign_hs256({"sub": "u1", "iss": kw["issuer"], "aud": "orders-api", "exp": time.time() + 600}, b"attacker-key"),
    }
    for name, tok in attacks.items():
        try: verify(tok, SECRET, **kw); print(f"{name:34} ACCEPTED (BUG!)")
        except ValueError as e: print(f"{name:34} rejected: {e}")
```

> In production use a vetted library (PyJWT, `jose`, `nimbus-jose-jwt`, `golang-jwt`) with an explicit `algorithms=[...]` list, JWKS caching/rotation (`kid`), and **asymmetric keys (RS256/ES256/EdDSA)** between services so verifiers can't mint tokens.

---

## mTLS and zero-trust service-to-service security

**TLS** authenticates the *server* to the client; **mutual TLS** also authenticates the *client* with a certificate — both sides prove identity, and traffic is encrypted. In a microservices fleet, mTLS gives every workload a **cryptographic identity** so "being inside the network" no longer implies trust (**zero trust**: *never trust, always verify*).

```mermaid
sequenceDiagram
    participant A as Service A (client cert: spiffe://prod/ns/shop/sa/cart)
    participant B as Service B (server cert: spiffe://prod/ns/shop/sa/orders)
    A->>B: ClientHello
    B-->>A: ServerHello + B's certificate + CertificateRequest
    A->>A: verify B's cert chain to trusted CA, check SAN/SPIFFE ID
    A-->>B: A's certificate + CertificateVerify (proves private-key possession)
    B->>B: verify A's cert chain, extract identity -> authz policy (cart may call orders:GET)
    A-->>B: encrypted application data (TLS 1.3)
```

Operational reality — the hard part is **certificate lifecycle**: issuing (internal CA / SPIFFE-SPIRE / cert-manager / AWS Private CA), **short-lived certs (hours–days) with automatic rotation**, revocation by expiry, trust bundle distribution, and identity-based **authorisation policies** layered on top (authn ≠ authz). **Service meshes** (Istio, Linkerd, Consul Connect) inject sidecars/ambient proxies that do mTLS transparently — see [Sidecar](../10-cloud-design-patterns/01-design-and-implementation-patterns.md#pattern-11-sidecar) and [service mesh](../04-load-balancing-and-app-layer/04-microservices-and-service-discovery.md).

**Config sketch** (Istio strict mTLS + identity-based authorization):

```yaml
apiVersion: security.istio.io/v1
kind: PeerAuthentication
metadata: {name: default, namespace: shop}
spec: {mtls: {mode: STRICT}}
---
apiVersion: security.istio.io/v1
kind: AuthorizationPolicy
metadata: {name: orders-allow-cart, namespace: shop}
spec:
  selector: {matchLabels: {app: orders}}
  action: ALLOW
  rules:
  - from: [{source: {principals: ["cluster.local/ns/shop/sa/cart"]}}]
    to:   [{operation: {methods: ["GET", "POST"], paths: ["/orders/*"]}}]
```

| Where | Typical choice |
|---|---|
| Browser → edge | TLS 1.2/1.3 (+ HSTS), server cert only |
| Edge → services / service ↔ service | mTLS (mesh) with SPIFFE identities |
| Partner/B2B API | mTLS or private-key JWT client auth (FAPI), IP allow-lists as extra |
| Service → database | TLS + IAM/DB auth tokens (e.g. RDS IAM auth) or mTLS |

---

## Secrets management

Secrets (DB passwords, API keys, signing keys, TLS private keys, OAuth client secrets) must be **kept out of source control, images, logs and environment dumps**, and be **rotatable, auditable, least-privilege, short-lived**.

**Hierarchy of approaches (worst → best):** hard-coded in repo ❌ → `.env` committed ❌ → baked into image ❌ → env vars from CI ⚠️ (visible in process listings/crash dumps) → **secret manager with runtime fetch** ✅ → **dynamic, short-lived credentials** (Vault DB engine, AWS STS/IAM roles, workload identity) ✅✅ → **no secret at all** (IAM roles / OIDC federation / mTLS identity) ✅✅✅.

```mermaid
flowchart LR
    APP["App (workload identity: IAM role / K8s SA / SPIFFE)"] -->|"authenticate"| V["Vault / AWS Secrets Manager / Azure Key Vault"]
    V -->|"short-lived DB creds (TTL 1h) or secret v7"| APP
    V --> KMS["KMS/HSM: envelope-encrypts secrets, signs"]
    V -->|"rotate on schedule / on demand"| DB[("Database")]
    V --> AUD["Audit log: who read what, when"]
```

Practices:
- **Envelope encryption**: data encrypted with a per-object **data key (DEK)**; DEK encrypted with a **key-encryption key (KEK)** in KMS/HSM; master keys never leave the HSM; rotate KEKs without re-encrypting all data.
- **Rotation**: automated (Secrets Manager rotation Lambdas; Vault dynamic secrets); apps must **re-read** secrets (cache with TTL, reload on auth failure); dual-credential rotation (two valid versions overlap) to avoid downtime.
- **Least privilege & scoping**: one secret per service/environment; policies by identity; no shared "prod admin" credentials.
- **Detection**: pre-commit/CI secret scanning (gitleaks, trufflehog, GitHub secret scanning); canary tokens; alert on anomalous secret reads; **assume leaks happen → revoke fast**.
- **At rest / in transit**: TLS everywhere; encrypted disks/backups; never log secrets (redaction filters).
- **Kubernetes**: base64 ≠ encryption — enable etcd encryption at rest or use External Secrets Operator / CSI Secrets Store driver with a real vault.

**Code (runnable)** — a rotation-friendly secret provider (TTL cache + refetch-on-auth-failure) so apps survive rotations:

```python
import time

class SecretProvider:
    """Cache secrets with a TTL; on auth failure force-refresh once (handles rotation without restart)."""
    def __init__(self, fetch, ttl=300, clock=time.monotonic): self.fetch, self.ttl, self.clock, self._c = fetch, ttl, clock, {}
    def get(self, name, force=False):
        v = self._c.get(name)
        if force or not v or self.clock() - v[1] > self.ttl: self._c[name] = (self.fetch(name), self.clock())
        return self._c[name][0]

class AuthError(Exception): pass

def with_db(provider, connect):
    try: return connect(provider.get("db-password"))
    except AuthError:                                            # password rotated underneath us
        return connect(provider.get("db-password", force=True))

if __name__ == "__main__":
    vault = {"db-password": "pw-v1"}; fetches = []
    def fetch(name): fetches.append(name); return vault[name]
    sp = SecretProvider(fetch, ttl=300)
    def connect(pw):
        if pw != vault["db-password"]: raise AuthError("password rejected")
        return f"connected with {pw}"
    print(with_db(sp, connect))
    vault["db-password"] = "pw-v2"                               # rotation happens in the vault + DB
    print(with_db(sp, connect), "| vault fetches:", len(fetches))   # cached v1 fails -> refresh -> v2
```

**Config sketch** (Vault dynamic database credentials; AWS Secrets Manager rotation):

```bash
vault secrets enable database
vault write database/config/pg plugin_name=postgresql-database-plugin connection_url="postgresql://{{username}}:{{password}}@pg:5432/app" \
  allowed_roles=app username=vault password=****
vault write database/roles/app db_name=pg default_ttl=1h max_ttl=24h \
  creation_statements="CREATE ROLE \"{{name}}\" LOGIN PASSWORD '{{password}}' VALID UNTIL '{{expiration}}'; GRANT SELECT,INSERT ON ALL TABLES IN SCHEMA public TO \"{{name}}\";"
vault read database/creds/app     # -> unique user/password valid 1h; revoked automatically
aws secretsmanager rotate-secret --secret-id prod/app/db --rotation-lambda-arn arn:aws:lambda:...:rotate-pg --rotation-rules AutomaticallyAfterDays=30
```

---

## OWASP top issues for system design

The [OWASP Top 10 (2021)](https://owasp.org/Top10/) is a list of the most critical web application risks. For system design the key is *where in the architecture each is mitigated*:

| OWASP (2021) | What goes wrong | Architectural mitigation |
|---|---|---|
| **A01 Broken Access Control** (#1) | IDOR (`/orders/123` of another user), missing function-level checks, privilege escalation, CORS misconfig | Server-side authz **on every resource**; deny by default; ownership checks; ReBAC/policy engine; opaque IDs (not security by themselves); tenant id in every query; automated authz tests |
| **A02 Cryptographic Failures** | Plain HTTP, weak hashing, hard-coded keys, PII unencrypted | TLS 1.2+/HSTS, Argon2id, KMS envelope encryption, data classification, minimise retention |
| **A03 Injection** (SQL/NoSQL/OS/LDAP/XSS) | Untrusted input interpreted as code | Parameterised queries/ORMs, output encoding, CSP, allow-list validation, least-privilege DB users |
| **A04 Insecure Design** | Missing threat model, no rate limits on sensitive flows (password reset, OTP) | Threat modelling (STRIDE), abuse-case reviews, secure-by-default patterns (gatekeeper, valet key) |
| **A05 Security Misconfiguration** | Default creds, open buckets, verbose errors, permissive CORS | IaC with policy-as-code, hardened images, Block Public Access, config scanning, minimal surface |
| **A06 Vulnerable & Outdated Components** | Log4Shell-type supply-chain issues | SBOM, dependency scanning (Dependabot/Snyk), pinned + signed artifacts (Sigstore), fast patching |
| **A07 Identification & Authentication Failures** | Credential stuffing, weak MFA, session fixation | Federated identity + MFA/passkeys, rate limit/lockout, breached-password checks, secure sessions |
| **A08 Software & Data Integrity Failures** | Unsigned updates, insecure deserialisation, CI/CD tampering | Signed builds (SLSA), verify signatures, never deserialise untrusted native objects, protect pipelines |
| **A09 Logging & Monitoring Failures** | Attacks undetected | Central audit logs, alerting on auth failures/anomalies ([security monitoring](../09-monitoring/02-security-and-usage-monitoring.md)), immutable log storage |
| **A10 SSRF** | Server fetches attacker-chosen URL → cloud metadata creds (169.254.169.254) | Allow-list outbound destinations, block link-local/private ranges, IMDSv2, egress proxy, no user-supplied URLs fetched raw |

**More system-design-level security topics interviewers like:** **DDoS** (CDN/Anycast absorption, rate limits, connection limits, SYN cookies, autoscale + cost caps; [CDN](../03-networking-dns-cdn/02-content-delivery-networks.md)); **CSRF** (SameSite cookies, CSRF tokens, custom headers); **XSS** (CSP, output encoding, HttpOnly); **CORS** (exact origins, no `*` with credentials); **multi-tenancy isolation** (tenant id enforced at data layer, row-level security, per-tenant keys, [stamps](01-high-availability-patterns.md#pattern-1-deployment-stamps)); **encryption** (in transit, at rest, E2E for chat; key management); **PII/GDPR** (minimisation, deletion, residency); **audit trails** (append-only); **supply chain** (SBOM, signing); **insider threat** (least privilege, break-glass with approval, JIT access).

**Code (runnable)** — the two most common design-review catches: SQL injection (parameterise) and IDOR (authorise by ownership):

```python
import sqlite3

db = sqlite3.connect(":memory:")
db.executescript("""CREATE TABLE orders(id INTEGER PRIMARY KEY, owner TEXT, item TEXT);
INSERT INTO orders VALUES (1,'alice','book'),(2,'bob','laptop');""")

def get_order_unsafe(order_id, user):                  # BAD: injection + IDOR
    return db.execute(f"SELECT * FROM orders WHERE id = {order_id}").fetchall()

def get_order_safe(order_id, user):                    # GOOD: parameterised + ownership check in the query
    return db.execute("SELECT id, item FROM orders WHERE id = ? AND owner = ?", (order_id, user)).fetchall()

if __name__ == "__main__":
    print("IDOR unsafe  (alice reads bob's order):", get_order_unsafe("2", "alice"))
    print("injection unsafe (dump all orders)     :", get_order_unsafe("1 OR 1=1", "alice"))
    print("IDOR safe                              :", get_order_safe(2, "alice"))
    try: print("injection safe                         :", get_order_safe("1 OR 1=1", "alice"))
    except Exception as e: print("injection safe                         : rejected:", type(e).__name__)
    print("legit                                  :", get_order_safe(1, "alice"))
```

---

## 7. Trade-offs & decision guide

| Question | Options | Guidance |
|---|---|---|
| Who authenticates users? | Own DB vs managed IdP | Use managed IdP/OIDC unless you have a strong reason; never DIY crypto |
| Session mechanism | Server session vs JWT vs opaque+introspection | First-party web: server session or BFF cookie; APIs/microservices: short JWT or opaque via gateway introspection |
| Revocation need | Instant vs eventual | Instant → sessions/opaque tokens/denylist; eventual OK → short-TTL JWT |
| Service-to-service auth | mTLS vs JWT vs both | mTLS for transport identity (mesh) + JWT/propagated user context for end-user authz |
| Big file transfer | Proxy vs valet key | Valet key + async scan |
| Edge protection | WAF/gateway vs app-only | Always have a gatekeeper layer + defence in depth |
| Authz model | RBAC / ABAC / ReBAC | RBAC for simple, ReBAC for sharing graphs, ABAC for contextual rules |
| Secrets | Static vs dynamic | Dynamic short-lived or no secrets (workload identity) |
| Token storage in browser | localStorage vs HttpOnly cookie | HttpOnly Secure SameSite cookie (BFF) |

## 8. Common pitfalls & anti-patterns

- ❌ **Authn without authz** (logged-in ⇒ allowed) → IDOR; missing **object-level** checks.
- ❌ **Rolling your own** crypto/auth/password hashing; unsalted/fast hashes.
- ❌ **JWT misuse**: `alg` not pinned, no `aud`/`iss`/`exp` checks, long lifetimes, tokens in localStorage, sensitive data in payload, using ID tokens for APIs.
- ❌ **Valet keys that are long-lived, wide-scope, or client-chosen paths**; unscanned uploads served from the primary domain.
- ❌ **Gatekeeper as the only layer** ("hard shell, soft centre"); trusting `X-Forwarded-User` headers from the network.
- ❌ **Secrets in code/images/env dumps/logs**; no rotation; shared long-lived admin keys.
- ❌ **Public buckets / `0.0.0.0/0` security groups / default creds.**
- ❌ **Security as a late phase**: no threat model; no rate limit on login/OTP/reset.
- ❌ **Ignoring the IdP as a dependency** (outage = nobody can log in; no JWKS caching).
- ❌ **Verbose errors/stack traces** to clients; unaudited admin actions.

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | Authentication vs authorization? Examples | Beginner | Any design | Definitions, 401 vs 403, per-request authz |
| 2 | Explain OAuth 2.0 Authorization Code flow with PKCE | Intermediate | Mobile/SPA login | Steps, why PKCE, state/nonce, tokens |
| 3 | OAuth vs OIDC vs SAML | Intermediate | SSO | Delegated authz vs identity vs XML SSO |
| 4 | What's in a JWT? Is it encrypted? | Beginner | API auth | JWS vs JWE, claims, signature, no secrets |
| 5 | List JWT security pitfalls | Intermediate | API security | alg none/confusion, aud/iss/exp, storage, revocation |
| 6 | How do you log a user out / revoke JWTs? | Intermediate | Sessions | Short TTL, denylist/jti, refresh rotation, introspection |
| 7 | Design secure file upload for 5 GB videos | Intermediate | Dropbox/YouTube | Valet key, multipart, scan, quarantine, KMS, CDN |
| 8 | Is a pre-signed URL safe? Risks? | Advanced | S3 design | Bearer cred, scope, TTL, signer perms, logging |
| 9 | What is a gatekeeper? vs API gateway/WAF | Intermediate | Edge security | Role vs product, DMZ, limited privilege, zero trust |
| 10 | How would you secure service-to-service calls? | Advanced | Microservices | mTLS/SPIFFE, mesh, authz policies, cert rotation |
| 11 | How do you manage secrets and rotation? | Intermediate | Platform | Vault/KMS, dynamic creds, envelope encryption, scanning |
| 12 | Walk through OWASP Top 10 relevant to your design | Intermediate | Security review | A01 access control first, injection, SSRF, misconfig |
| 13 | How do you prevent IDOR / broken access control? | Intermediate | Multi-tenant | Ownership checks, policy engine, deny-by-default, tests |
| 14 | Design SSO for a B2B SaaS with customers' own IdPs | Advanced | SaaS | OIDC/SAML per-tenant connections, JIT/SCIM, tenant routing |
| 15 | How do you store passwords? | Beginner | Auth | Argon2id/bcrypt, salt, pepper, rate limits, MFA |
| 16 | Prevent SSRF in a webhook/URL-fetch feature | Advanced | Webhooks | Allow-list, block private IPs, egress proxy, DNS rebinding |
| 17 | Where would you terminate TLS and why? | Intermediate | Edge | Edge offloading + re-encrypt/mTLS inside |
| 18 | DDoS protection strategy | Intermediate | Edge | CDN/Anycast, rate limits, WAF, autoscale/cost caps |

## 10. Worked answers

### Q: Design secure uploads and downloads of large private files (up to 5 GB) for 10M users.

**Model answer.**
1. **Don't proxy bytes.** API servers handle metadata and authorisation only; storage (S3) handles bytes via **valet keys**.
2. **Upload**: client calls `POST /files` (access token). Server: authz + quota + validates declared size/type (≤ 5 GB, allowed MIME) → creates `file_id`, key `uploads/{tenant}/{file_id}` (server-generated), starts a **multipart upload** and returns **per-part pre-signed URLs** (TTL 15 min; part size 16–64 MB, up to 10,000 parts) + `file_id`. Client uploads parts in parallel with retries; calls `POST /files/{id}/complete` with ETags → server calls `CompleteMultipartUpload`. Abort-incomplete lifecycle rule (1 day).
3. **Signer privilege**: signing role limited to `s3:PutObject`/multipart actions on the `uploads/` prefix only; bucket private, Block Public Access, SSE-KMS, TLS-only policy.
4. **Post-upload pipeline** (async): S3 event → queue → workers: verify checksum/size, magic-byte type check, AV scan, then **copy to the `clean/` prefix** and flip metadata state `PENDING → READY`. Until READY nobody can download (**quarantine**). QBLL + competing consumers.
5. **Download**: `GET /files/{id}` → authorise (ReBAC: owner/shared) → **short-lived pre-signed GET** (60–300 s) or **CloudFront signed URL/cookie** with the object behind OAC; `Content-Disposition: attachment`; separate download domain (isolation from app origin).
6. **Abuse controls**: per-user rate limits and storage quotas, `content-length-range`, no client-chosen keys, bucket-level events + anomaly detection (CloudTrail data events), virus-scan results, DLP if needed.
7. **Revocation**: URLs expire quickly; for immediate removal flip DB state and (if CDN) deny-list/invalidate; rotate signing identity only in emergencies.
8. **Scale numbers**: 10M users × 2 uploads/day × 5 MB avg ≈ 100 TB/day ingress → direct-to-S3 avoids 1.2 GB/s through our servers (100 TB/86,400 s ≈ 1.16 GB/s ≈ 9.3 Gbps sustained).

**Follow-ups.** *Resumable uploads on flaky mobile?* Multipart with per-part retry, or tus protocol; persist part ETags client-side. *How to deduplicate?* Client-side SHA-256, ask server if hash exists (content-addressed store); beware cross-user dedupe privacy leaks (proof-of-ownership). *E2E encryption?* Client encrypts with per-file key; server stores ciphertext; key wrapped per recipient — then no server-side scanning.

### Q: Design authentication and authorization for a microservices platform with a SPA, a mobile app, and third-party API clients.

**Model answer.**
- **Identity**: managed **IdP** (Okta/Entra/Cognito/Keycloak) via **OIDC**; MFA/passkeys; federation to enterprise IdPs for B2B tenants (OIDC/SAML per tenant, JIT + SCIM).
- **SPA**: Authorization Code + PKCE, but better via a **BFF** (backend-for-frontend) that holds tokens server-side and gives the browser an **HttpOnly, SameSite session cookie** (no tokens in JS → XSS can't exfiltrate them). **Mobile**: code + PKCE using system browser (RFC 8252), refresh tokens in Keychain/Keystore, rotating.
- **Third-party clients**: OAuth 2.0 **Client Credentials** (private_key_jwt/mTLS client auth) with narrow scopes, per-client rate limits/quotas; or auth code for delegated user access with consent screen.
- **Edge**: gatekeeper (WAF + API gateway) validates JWT signature/aud/exp via cached JWKS, enforces scopes and rate limits, strips untrusted headers, and forwards **verified identity** (signed internal token or mTLS + `x-user-id` set only by gateway).
- **Service-to-service**: **mTLS via mesh** (SPIFFE IDs), authz policies (service A may call B's `/orders` GET); user context propagated as a downscoped internal JWT (**token exchange**) with audience = the callee.
- **Authorization**: coarse (scopes) at gateway; fine-grained **resource-level checks in each service** using a policy engine/library (OPA/Cedar) or ReBAC (SpiceDB/OpenFGA) for sharing; tenant id in every query; deny by default.
- **Token lifecycle**: access 10 min, refresh 8–24 h rotating with reuse detection; denylist for emergency revocation (propagated via pub/sub); logout revokes refresh family and clears BFF session.
- **Secrets & keys**: JWKS rotation with `kid`; service secrets via vault/workload identity; signing keys in KMS/HSM.
- **Audit & monitoring**: log authn events, privilege changes, denied authz; alerts on credential stuffing/impossible travel.

**Follow-ups.** *JWT vs opaque at the gateway?* Opaque + introspection (cached 30–60 s) gives instant revocation at a latency cost; JWT local validation scales better; hybrid: JWT with short TTL + denylist for high-risk events. *How do you stop a stolen refresh token?* Rotation + reuse detection (revoke the family), device binding (DPoP/mTLS-bound tokens), anomaly detection.

### Q: A security review says "your internal services trust the API gateway completely." Is that a problem and how do you fix it?

**Model answer.** Yes — it's the *hard shell, soft centre* anti-pattern. If an attacker gets any foothold inside the network (compromised pod, SSRF, a vulnerable dependency, malicious insider), they can call internal services directly, forging headers like `X-User-Id: admin` — the gateway's checks are bypassed. Fixes, layered: (1) **mTLS everywhere** with workload identities so services only accept calls from authenticated peers; (2) **network policies/security groups** to limit who can reach each service (backend accepts only gateway + known callers); (3) **don't trust identity headers** — pass a **signed** end-user token (internal JWT from the gateway, audience-restricted, 1–5 min TTL), and verify signature in each service; (4) **per-service authorisation** — each service enforces object-level permissions rather than assuming "gateway authorised it"; (5) **least-privilege IAM** per workload; (6) **audit/logging** + anomaly detection on east-west traffic; (7) tests: red-team/pen-test with "assume breach". Cost: some latency (mTLS handshakes amortised via connection reuse ≈ negligible), ops overhead for cert rotation (mesh/SPIRE automates it).

**Follow-ups.** *Isn't validation at every hop wasteful?* Signature verification is microseconds with cached keys; the cost is small relative to breach risk. *Gatekeeper still useful then?* Yes: attack-surface reduction, DDoS/WAF, central rate limiting — it's one layer, not the only one.

## 11. Interviewer's perspective

- **What they are probing:** Layered thinking (edge, service, data), correct protocol choices, understanding of token lifecycle/revocation, least privilege, and the instinct to threat-model ("how would I attack this?"). Also whether you *separate authn from authz*.
- 🟢 **Green flags:** names Authorization Code + PKCE and explains why; pins JWT algorithms, validates `aud`/`iss`/`exp`; short-lived tokens + refresh rotation; valet key with scope/TTL/multipart/quarantine; mTLS + identity-based authz; secrets with rotation/dynamic creds; mentions IDOR/broken access control first; zero-trust framing; audit logging.
- 🔴 **Red flags:** "we'll store passwords with SHA-256", "JWT in localStorage, never expires", "gateway authenticates so services are safe", "public bucket + obscure URLs", "encrypt with our own algorithm", "401 and 403 are the same", secrets in env/config in repo, ignoring authz for object access.
- **Typical follow-up chain:** "Users log in with…?" → "Which OAuth flow?" → "Where do you store tokens?" → "How do you revoke?" → "How do services trust each other?" → "How are uploads secured?" → "What if a signing key leaks?" → "How do you detect an attack?"

## 12. Cheat sheet

- **401** = unauthenticated, **403** = authenticated but forbidden; authz on **every request, every object**.
- **OIDC for login, OAuth2 for API access.** Default flow: **Authorization Code + PKCE**; machines: **Client Credentials**; avoid Implicit/Password.
- **JWT is signed, not encrypted**: pin `alg`, check `iss`/`aud`/`exp`, short TTL, asymmetric keys between services, no secrets in payload.
- **Federated identity** = trust an IdP's signed assertion; map by `sub`; SCIM for lifecycle; plan for IdP outage.
- **Gatekeeper** = hardened minimal-privilege choke point (WAF + gateway); backends only reachable from it; still do zero trust inside.
- **Valet key** = short-lived, scoped, signed URL (S3 pre-signed/SAS); server picks the key; limit size/type; scan async; can't revoke early.
- **mTLS** = both sides present certs → workload identity; short-lived auto-rotated certs; authz policies on identity.
- **Secrets**: vault + dynamic short-lived creds + rotation + scanning; best secret is no secret (workload identity).
- **OWASP #1 = Broken Access Control**; parameterise queries; block SSRF; log and alert.
- **Passwords**: Argon2id/bcrypt + salt; prefer passkeys + MFA.

## 13. Further reading

- Azure Architecture Center — [Federated Identity](https://learn.microsoft.com/azure/architecture/patterns/federated-identity), [Gatekeeper](https://learn.microsoft.com/azure/architecture/patterns/gatekeeper), [Valet Key](https://learn.microsoft.com/azure/architecture/patterns/valet-key)
- OAuth/OIDC — [RFC 6749 (OAuth 2.0)](https://datatracker.ietf.org/doc/html/rfc6749), [RFC 7636 (PKCE)](https://datatracker.ietf.org/doc/html/rfc7636), [RFC 8252 (OAuth for native apps)](https://datatracker.ietf.org/doc/html/rfc8252), [OpenID Connect Core 1.0](https://openid.net/specs/openid-connect-core-1_0.html), [OAuth 2.0 Security BCP (RFC 9700)](https://datatracker.ietf.org/doc/html/rfc9700)
- JWT — [RFC 7519](https://datatracker.ietf.org/doc/html/rfc7519), [RFC 8725 JWT Best Current Practices](https://datatracker.ietf.org/doc/html/rfc8725)
- AWS — [Sharing objects with presigned URLs](https://docs.aws.amazon.com/AmazonS3/latest/userguide/ShareObjectPreSignedURL.html), [Signature Version 4 signing](https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_sigv.html)
- [OWASP Top 10](https://owasp.org/Top10/) · [OWASP Cheat Sheet Series](https://cheatsheetseries.owasp.org/) · [OWASP ASVS](https://owasp.org/www-project-application-security-verification-standard/)
- SPIFFE/SPIRE — [spiffe.io](https://spiffe.io/) · HashiCorp Vault — [Documentation](https://developer.hashicorp.com/vault/docs) · Google — [Zanzibar paper](https://research.google/pubs/zanzibar-googles-consistent-global-authorization-system/)
- Related: [High availability patterns](01-high-availability-patterns.md) · [Resiliency patterns](02-resiliency-patterns.md) · [Cloud design patterns](../10-cloud-design-patterns/README.md) · [Module index](README.md)
