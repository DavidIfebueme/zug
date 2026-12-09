import {
  createLightClient,
  createWalletClient,
  type AccountRecord
} from "@zcashlabs/zcash.js";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

const endpoint = process.env.ZUG_TESTNET_ENDPOINT ?? "https://zaino.testnet.unsafe.zec.rocks:443";
const walletPath = process.env.ZUG_SPIKE_WALLET ?? "/tmp/zug-spike-wallet";
const mnemonic =
  "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon art";
const mnemonicBytes = new TextEncoder().encode(mnemonic);

async function main(): Promise<void> {
  const light = await createLightClient(endpoint, { network: "testnet" });
  const tip = await light.getTip();
  mkdirSync(dirname(walletPath), { recursive: true });
  const wallet = await createWalletClient(endpoint, {
    network: "testnet",
    storage: {
      kind: "node-filesystem",
      path: walletPath,
      encryptionKey: new Uint8Array(32).fill(7)
    }
  });

  try {
    await wallet.sync();
    const accounts = await wallet.accounts.list();
    const existing = accounts[0];
    let account: AccountRecord;
    if (existing === undefined) {
      const created = await wallet.accounts.create({ mnemonic: mnemonicBytes, name: "spike" });
      account = created.account;
      await wallet.accounts.attachSigner({ accountId: account.id, signer: created.signer });
    } else {
      account = existing;
      const signer = await wallet.accounts.restoreSigner({
        accountId: account.id,
        mnemonic: mnemonicBytes
      });
      await wallet.accounts.attachSigner({ accountId: account.id, signer });
    }

    const transparent = await wallet.addresses.next({
      accountId: account.id,
      request: { format: "transparent" }
    });
    const ironwood = await wallet.addresses.next({
      accountId: account.id,
      request: { format: "unified", transparent: "omit", sapling: "omit", ironwood: "require" }
    });
    const balance = await wallet.getBalance({ accountId: account.id });
    const amounts = balance.amounts;

    console.log(
      JSON.stringify(
        {
          tip: tip.height,
          accountId: account.id,
          transparent: transparent.address,
          ironwood: ironwood.address,
          balance:
            amounts === null
              ? null
              : {
                  transparentSpendable: amounts.transparent.regular.spendable.toString(),
                  saplingSpendable: amounts.sapling.spendable.toString(),
                  ironwoodSpendable: amounts.ironwood.spendable.toString(),
                  total: amounts.total.toString()
                }
        },
        null,
        2
      )
    );
  } finally {
    await wallet.close().catch(() => undefined);
  }
}

await main();
process.exit(0);
