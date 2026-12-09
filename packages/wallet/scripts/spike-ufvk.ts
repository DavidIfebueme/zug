import {
  createLightClient,
  createWalletClient,
  resolveBirthday,
  viewing,
  type TxId
} from "@zcashlabs/zcash.js";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

const endpoint = process.env.ZUG_TESTNET_ENDPOINT ?? "https://zaino.testnet.unsafe.zec.rocks:443";
const signerPath = "/home/david/.zug-wallet/spike2";
const viewPath = "/home/david/.zug-wallet/view";
const memo =
  "zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo vote";
const mnemonicBytes = new TextEncoder().encode(memo);
const memoTransactionId = "5ed59c04084aa219c9a960c6576e4f0f619ae341f22025b6c28950dab9ba981a";

async function main(): Promise<void> {
  const light = await createLightClient(endpoint, { network: "testnet" });
  mkdirSync(dirname(signerPath), { recursive: true });
  mkdirSync(dirname(viewPath), { recursive: true });

  const signerWallet = await createWalletClient(endpoint, {
    network: "testnet",
    storage: {
      kind: "node-filesystem",
      path: signerPath,
      encryptionKey: new Uint8Array(32).fill(9)
    }
  });

  let ufvk: string;
  let birthdayHeight: number;

  try {
    await signerWallet.sync();
    const account = (await signerWallet.accounts.list())[0];
    if (account === undefined) throw new Error("No account in the signer wallet");
    if (account.accountIndex === null) throw new Error("Account has no derived index");
    const signer = await signerWallet.accounts.restoreSigner({
      accountId: account.id,
      mnemonic: mnemonicBytes
    });
    await signerWallet.accounts.attachSigner({ accountId: account.id, signer });
    const descriptor = await signer.getAccount({
      network: signerWallet.network,
      selector: { kind: "derived", accountIndex: account.accountIndex }
    });
    ufvk = await viewing.export({
      account: descriptor,
      format: "ufvk",
      acknowledge: "discloses-viewing-authority"
    });
    await descriptor.viewing.dispose();
    birthdayHeight = account.birthdayHeight;
  } finally {
    await signerWallet.close().catch(() => undefined);
  }

  const birthday = await resolveBirthday({ light, firstScanHeight: birthdayHeight });
  const viewWallet = await createWalletClient(endpoint, {
    network: "testnet",
    storage: {
      kind: "node-filesystem",
      path: viewPath,
      encryptionKey: new Uint8Array(32).fill(11)
    }
  });

  try {
    const viewAccount = await viewWallet.accounts.import({
      viewingKey: ufvk,
      birthday,
      viewOnly: true,
      name: "view"
    });
    await viewWallet.sync();
    const balance = await viewWallet.getBalance({ accountId: viewAccount.id });
    const transaction = await viewWallet.getTransaction({ txid: memoTransactionId as TxId });
    const amounts = balance.amounts;

    console.log(
      JSON.stringify(
        {
          ufvk,
          birthdayHeight,
          viewAccountId: viewAccount.id,
          balance:
            amounts === null
              ? null
              : {
                  ironwoodSpendable: amounts.ironwood.spendable.toString(),
                  total: amounts.total.toString()
                },
          memos:
            transaction === null
              ? null
              : transaction.outputs
                  .map((output) => output.memo)
                  .filter((memo) => memo.kind === "text")
                  .map((memo) => memo.text)
        },
        null,
        2
      )
    );
  } finally {
    await viewWallet.close().catch(() => undefined);
  }
}

await main();
process.exit(0);
