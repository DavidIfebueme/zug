import { createLightClient, createWalletClient } from "@zcashlabs/zcash.js";
import { encodeMemo, parseZec } from "@zug/core";

const endpoint = process.env.ZUG_TESTNET_ENDPOINT ?? "https://zaino.testnet.unsafe.zec.rocks:443";
const walletPath = process.env.ZUG_SPIKE_WALLET ?? "/home/david/.zug-wallet/spike2";
const mnemonic =
  "zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo vote";
const mnemonicBytes = new TextEncoder().encode(mnemonic);

async function main(): Promise<void> {
  const light = await createLightClient(endpoint, { network: "testnet" });
  const tip = await light.getTip();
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
    if (account === undefined) throw new Error("No account in the spike wallet");
    const signer = await wallet.accounts.restoreSigner({
      accountId: account.id,
      mnemonic: mnemonicBytes
    });
    await wallet.accounts.attachSigner({ accountId: account.id, signer });

    const recipient = await wallet.addresses.next({
      accountId: account.id,
      request: { format: "unified", transparent: "omit", sapling: "omit", ironwood: "require" }
    });
    const memo = {
      version: 1,
      quoteHeight: tip.height,
      replyAddress: recipient.address,
      message: "self-send memo proof"
    } as const;
    const memoBytes = encodeMemo(memo);

    const proposal = await wallet.propose({
      accountId: account.id,
      payments: [
        {
          to: recipient.address,
          amount: parseZec("0.0001"),
          memo: { bytes: memoBytes }
        }
      ],
      idempotencyKey: `spike-${String(Date.now())}`
    });
    const pending = await wallet.send({ proposal });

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
    const transaction = await wallet.getTransaction({ txid: confirmed.txid });

    console.log(
      JSON.stringify(
        {
          txid: confirmed.txid,
          height: confirmed.height,
          outputs:
            transaction === null
              ? null
              : transaction.outputs.map((output) => ({
                  pool: output.pool,
                  address: output.address,
                  value: output.value === null ? null : output.value.toString(),
                  memo: output.memo
                }))
        },
        null,
        2
      )
    );
  } finally {
    controller.abort();
    await wallet.close().catch(() => undefined);
  }
}

await main();
process.exit(0);
