import { createWalletClient } from "@zcashlabs/zcash.js";
import { encodeMemo, parseZatoshis } from "@zug/core";

const endpoint = "https://zaino.testnet.unsafe.zec.rocks:443";
const walletPath = process.env.ZUG_ATTEMPT_WALLET ?? "/home/david/.zug-wallet/spike2";
const mnemonic =
  "zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo vote";
const vault = process.env.ZUG_VAULT ?? "";
const quoteHeight = Number(process.env.ZUG_QUOTE ?? "0");
const feeZat = BigInt(process.env.ZUG_FEE ?? "1000");
const message = process.env.ZUG_MESSAGE ?? "A test attempt.";

async function main(): Promise<void> {
  if (vault.length === 0) throw new Error("ZUG_VAULT is required");
  const wallet = await createWalletClient(endpoint, {
    network: "testnet",
    storage: {
      kind: "node-filesystem",
      path: walletPath,
      encryptionKey: new Uint8Array(32).fill(9)
    }
  });
  const controller = new AbortController();

  try {
    await wallet.sync();
    const account = (await wallet.accounts.list())[0];
    if (account === undefined) throw new Error("No account in the attempt wallet");
    const signer = await wallet.accounts.restoreSigner({
      accountId: account.id,
      mnemonic: new TextEncoder().encode(mnemonic)
    });
    await wallet.accounts.attachSigner({ accountId: account.id, signer });
    const reply = await wallet.addresses.next({
      accountId: account.id,
      request: { format: "unified", transparent: "omit", sapling: "omit", ironwood: "require" }
    });
    const memo = encodeMemo({
      version: 1,
      quoteHeight,
      replyAddress: reply.address,
      message
    });
    const proposal = await wallet.propose({
      accountId: account.id,
      payments: [
        {
          to: vault,
          amount: parseZatoshis(feeZat),
          memo: { bytes: memo }
        }
      ],
      idempotencyKey: `live-${String(Date.now())}`
    });
    const pending = await wallet.send({ proposal });
    console.log(
      JSON.stringify({
        vault,
        reply: reply.address,
        quoteHeight,
        feeZat: feeZat.toString(),
        operationId: pending.operationId
      })
    );

    const watcher = (async () => {
      try {
        for await (const status of wallet.watchSync({ signal: controller.signal })) {
          if (status.targetReached) continue;
        }
      } catch {
        return;
      }
    })();
    const confirmation = await pending.wait({ confirmations: 1, timeoutMs: 180_000 });
    controller.abort();
    await watcher;
    const confirmed = confirmation.transactions[0];
    console.log(JSON.stringify({ txid: confirmed.txid, height: confirmed.height }));
  } finally {
    controller.abort();
    await wallet.close().catch(() => undefined);
  }
}

await main();
process.exit(0);
