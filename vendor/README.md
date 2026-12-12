# zcash.js NU8 build

`zcashlabs-zcash.js-1.0.0-rc.2.tgz` is built from `zcashlabs/zcashjs` branch `feat/nu8-bonsai` at commit `a5a1057`, plus the local commit `18b9fe6`.

The NU8 testnet mempool pays 44,800 to 800,000 zats per transaction. The stock ZIP-317 fee is 10,000, so sends sit in the mempool.

Three changes are in this build.

1. The SDK's `bindings/crates/core/Cargo.toml` enables `non-standard-fees` on `zakura-primitives`.
2. The `wallet-libraries` cargo checkout at `10593c9` has `zcash_client_backend/src/fees.rs` using `FeeRule::non_standard(100_000, 2, P2PKH_STANDARD_INPUT_SIZE, P2PKH_STANDARD_OUTPUT_SIZE)` for `StandardFeeRule::Zip317`.
3. The build tool's source guard is relaxed so the local checkout change is used.

`nu8-fee.patch` is the SDK-side diff. The second change lives in the cargo checkout, not the SDK repo. The vendored tarball is the artifact the server installs.
