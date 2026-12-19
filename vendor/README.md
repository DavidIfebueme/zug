# zcash.js NU8 build

`zcashlabs-zcash.js-1.0.0-rc.2.tgz` is built from `zcashlabs/zcashjs` branch `feat/nu8-bonsai` at commit `a5a1057`, plus local commits `18b9fe6` and `9abd233`.

The build schedules NU8 at testnet `4,726,000` and mainnet `3,685,000`. It uses the standard ZIP-317 fee. The earlier testnet fee override was removed.

`lightwallet-protocol-v0.7.patch` adds lightwalletd protocol revision `v0.7.0` to the accepted revision list so the client connects to `lwd.zfnd.org`.

`nu8-fee.patch` is the SDK-side diff.
