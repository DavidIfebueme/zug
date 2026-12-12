import {
  createLightClient,
  createWalletClient,
  resolveBirthday,
  type AccountRecord
} from "@zcashlabs/zcash.js";

const endpoint = "https://testnet.lwd.zfnd.org:443";
const path = process.env.SENDER_PATH ?? "/wallets/sender";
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
let account: AccountRecord;

if (existing === undefined) {
  const birthday = await resolveBirthday({ light, firstScanHeight: tip.height - 10 });
  const created = await wallet.accounts.create({ mnemonic, name: "sender", birthday });
  account = created.account;
  await wallet.accounts.attachSigner({ accountId: account.id, signer: created.signer });
} else {
  account = existing;
  const signer = await wallet.accounts.restoreSigner({ accountId: account.id, mnemonic });
  await wallet.accounts.attachSigner({ accountId: account.id, signer });
}

const request = {
  format: "unified",
  transparent: "omit",
  sapling: "omit",
  ironwood: "require"
} as const;
const current = await wallet.addresses.current({ accountId: account.id, request });
const address =
  current ?? (await wallet.addresses.next({ accountId: account.id, request })).address;

console.log(JSON.stringify({ accountId: account.id, address, tip: tip.height }));
await wallet.close();
