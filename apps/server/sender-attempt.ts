import {
  createLightClient,
  createWalletClient,
  type AccountRecord
} from "@zcashlabs/zcash.js";

const endpoint = "https://testnet.lwd.zfnd.org:443";
const path = "/wallets/sender";
const vault = "utest17rm0rdqtj0g5yjjxtf5dnvkldt70440gzflfrf8xkmahzs4hxny6lr7klqf3y0jr94460k6gy6sccc2u8cw728pa4dn3przl55q0xwk8";
const mnemonic = new TextEncoder().encode(
  "zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo vote"
);

const light = await createLightClient(endpoint, { network: "testnet" });
const tip = await light.getTip();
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
console.log("balance", balance.amounts);

const request = {
  format: "unified",
  transparent: "omit",
  sapling: "omit",
  ironwood: "require"
} as const;
const current = await wallet.addresses.current({ accountId: account.id, request });
const address =
  current ?? (await wallet.addresses.next({ accountId: account.id, request })).address;

const memo = `zug|1|${String(tip.height)}|${address}|NU8 migration test. Reply if you can read this.`;
const proposal = await wallet.propose({
  accountId: account.id,
  payments: [{ to: vault, amount: 500_000n, memo: { text: memo } }],
  idempotencyKey: "nu8-attempt-1"
});
await wallet.send({ proposal });
console.log("sent", tip.height, address);
await wallet.close();
