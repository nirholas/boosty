# Security Policy

## Overview

boosty: All-in-One Solana + EVM Volume Booster with a built-in Volume Bot and Deployer. 

## Reporting a Vulnerability

If you discover a security issue, please report it responsibly:

1. **Do NOT** open a public issue
2. Email the maintainer or open a private security advisory on GitHub
3. Include steps to reproduce the vulnerability
4. Allow reasonable time for a fix before disclosure

## Supported Versions

| Version | Supported |
|---------|-----------|
| latest  | ✅        |

<!-- pq-crypto:start -->
## Cryptography and post-quantum readiness

Reviewed 2026-12-10 against NIST FIPS 203 (ML-KEM), FIPS 204 (ML-DSA) and FIPS 205 (SLH-DSA), NIST IR 8547 and NSA CNSA 2.0.

| Area | What this repository uses | Quantum status |
|---|---|---|
| Transport (Node.js) | TLS comes from the OpenSSL bundled with Node. `engines.node` is `^22.20.0 \|\| >=24.5.0`. | Node 22.20+ and 24.5+ bundle OpenSSL 3.5, which offers the hybrid X25519MLKEM768 key exchange (X25519 plus ML-KEM-768, FIPS 203) by default. Node 18 and 20 are end of life and bundle OpenSSL 3.0, which cannot negotiate it. |
| Key vault | `packages/wallet-manager` encrypts each Solana secret key with AES-256-GCM (random 12-byte IV, 16-byte tag) under a key from scrypt (N=2^17, r=8, p=1, 32-byte random salt), enforces a minimum password strength, and zeroes key buffers after use. HD wallets use a 256-bit BIP-39 mnemonic. | Symmetric and safe: AES-256 and scrypt keep their margin against quantum search. The password is the weak link, so keep it long. |
| Solana keys | Wallets sign with Ed25519 through `@solana/web3.js` and tweetnacl, as the Solana protocol requires. | Quantum-vulnerable. NIST IR 8547 deprecates EdDSA after 2030 and disallows it after 2035. Account keys can only move to a post-quantum scheme through a Solana protocol change; this repository will follow one when it ships. |
| x402 payments | `packages/mcp-server/src/payments` verifies and settles x402 payments on Base through the x402 resource server. The server holds no EVM private key. A payment session id is `x402_<uuid>` from `crypto.randomUUID()` (it came from the clock and `Math.random` before). | The buyer's secp256k1 signature is checked by the facilitator and the chain, so it follows Ethereum's account migration. The session id is symmetric and safe. |
| EVM access | The EVM code only reads (gas prices, ENS, approvals) through public RPC and holds no signing key. | Nothing to migrate. |
| Orchestrator | The orchestrator's `check-balance` task fails when no wallet manager is configured instead of returning random numbers as balances. | Not a cryptographic change. It keeps invented data out of wallet reports. |

Dates that apply: NIST IR 8547 (final, October 2026) deprecates quantum-vulnerable signatures and key establishment (RSA, ECDSA, EdDSA, ECDH) after 2030 and disallows them after 2035, and disallows 112-bit symmetric ciphers in 2030. CNSA 2.0 requires quantum-resistant algorithms in new US National Security System acquisitions from 2027-01-01. AES-256 and SHA-256 or stronger keep their security margin against quantum search.

Report a weakness in this section the same way as any other vulnerability. To re-run the scan: `node scripts/pq-scan.mjs <path-to-this-repo>` from [nirholas/three.ws](https://github.com/nirholas/three.ws).
<!-- pq-crypto:end -->
