import {
  createLightClient,
  createWalletClient,
  type AccountRecord
} from "@zcashlabs/zcash.js";

const endpoint = "https://testnet.lwd.zfnd.org:443";
const path = "/wallets/sender";
const mnemonic = new TextEncoder().encode(
  "zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo vote"
);

const light = await createLightClient(endpoint, { network: "testnet" });
const wallet = await createWalletClient(endpoint, {
  network: "testnet",
  storage: { kind: "node-filesystem", path, encryptionKey: new Uint8Array(32).fill(11) }
});
await wallet.sync();
const accounts = await wallet.accounts.list();
const existing = accounts[0];
if (existing === undefined) throw new Error("sender account missing");
const account: AccountRecord = existing;
const signer = await wallet.accounts.restoreSigner({ accountId: account.id, mnemonic });
await wallet.accounts.attachSigner({ accountId: account.id, signer });
const balance = await wallet.getBalance({ accountId: account.id });
console.log(
  JSON.stringify(balance, (_key, value) => (typeof value === "bigint" ? value.toString() : value), 2)
);
console.log("tip", (await light.getTip()).height);
await wallet.close();
