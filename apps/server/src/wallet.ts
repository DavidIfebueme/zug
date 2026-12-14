import {
  createLightClient,
  createWalletClient,
  diversifierIndex,
  resolveBirthday,
  viewing,
  type AccountId,
  type AccountRecord,
  type LightClient,
  type MemorySigner,
  type WalletClient
} from "@zcashlabs/zcash.js";
import type { Config } from "./config.js";

export interface WalletNote {
  readonly txid: string;
  readonly outputIndex: number;
  readonly blockHeight: number;
  readonly valueZat: bigint;
  readonly address: string | null;
  readonly memo: string;
  readonly isChange: boolean | null;
}

export interface WalletHistory {
  readonly txid: string;
  readonly height: number;
  readonly notes: readonly WalletNote[];
}

export class WalletService {
  private sendQueue: Promise<void> = Promise.resolve();

  private constructor(
    private readonly wallet: WalletClient,
    private readonly light: LightClient,
    readonly accountId: AccountId,
    readonly address: string,
    readonly ufvk: string
  ) {}

  static async open(config: Config): Promise<WalletService> {
    const light = await createLightClient(config.endpoint, { network: config.network });
    const wallet = await createWalletClient(config.endpoint, {
      network: config.network,
      storage: {
        kind: "node-filesystem",
        path: config.walletPath,
        encryptionKey: config.walletKey
      }
    });
    await wallet.sync();
    const accounts = await wallet.accounts.list();
    const existing = accounts[0];
    let account: AccountRecord;
    let signer: MemorySigner;
    if (existing === undefined) {
      const birthday =
        config.birthdayHeight > 0
          ? await resolveBirthday({ light, firstScanHeight: config.birthdayHeight })
          : null;
      const created = await wallet.accounts.create({
        mnemonic: config.mnemonic,
        name: "zug",
        ...(birthday === null ? {} : { birthday })
      });
      account = created.account;
      signer = created.signer;
    } else {
      account = existing;
      signer = await wallet.accounts.restoreSigner({
        accountId: account.id,
        mnemonic: config.mnemonic
      });
    }
    await wallet.accounts.attachSigner({ accountId: account.id, signer });
    const accountIndex = account.accountIndex;
    if (accountIndex === null) throw new Error("Account has no derivation index");
    const descriptor = await signer.getAccount({
      network: wallet.network,
      selector: { kind: "derived", accountIndex }
    });
    const ufvk = await viewing.export({
      account: descriptor,
      format: "ufvk",
      acknowledge: "discloses-viewing-authority"
    });
    await descriptor.viewing.dispose();
    const request = {
      format: "unified",
      transparent: "omit",
      sapling: "omit",
      ironwood: "require"
    } as const;
    const record = await wallet.addresses.at({
      accountId: account.id,
      request,
      index: diversifierIndex(BigInt(config.addressIndex))
    });
    const address = record.address;
    return new WalletService(wallet, light, account.id, address, ufvk);
  }

  async sync(): Promise<void> {
    await this.wallet.sync();
  }

  async tip(): Promise<number> {
    const tip = await this.light.getTip();
    return tip.height;
  }

  async balance(): Promise<{ readonly spendable: bigint; readonly total: bigint }> {
    const balance = await this.wallet.getBalance({ accountId: this.accountId });
    const amounts = balance.amounts;
    if (amounts === null) return { spendable: 0n, total: 0n };
    return {
      spendable: amounts.ironwood.spendable,
      total: amounts.ironwood.total
    };
  }

  async history(limit = 100): Promise<readonly WalletHistory[]> {
    const page = await this.wallet.getHistory({ accountId: this.accountId, limit });
    const out: WalletHistory[] = [];
    for (const item of page.items) {
      if (item.minedHeight === null) continue;
      const transaction = await this.wallet.getTransaction({ txid: item.txid });
      if (transaction === null) continue;
      const notes: WalletNote[] = [];
      for (const output of transaction.outputs) {
        if (output.value === null) continue;
        if (output.memo.kind !== "text") continue;
        notes.push({
          txid: output.txid,
          outputIndex: output.outputIndex,
          blockHeight: item.minedHeight,
          valueZat: output.value,
          address: output.address,
          memo: output.memo.text,
          isChange: output.isChange
        });
      }
      if (notes.length > 0) {
        out.push({ txid: item.txid, height: item.minedHeight, notes });
      }
    }
    return out;
  }

  async rawHistory(limit = 30): Promise<
    readonly {
      readonly txid: string;
      readonly height: number | null;
      readonly delta: string;
      readonly received: string;
      readonly spent: string;
    }[]
  > {
    const page = await this.wallet.getHistory({ accountId: this.accountId, limit });
    return page.items.map((item) => ({
      txid: item.txid,
      height: item.minedHeight,
      delta: item.balanceDelta.toString(),
      received: item.totalReceived.toString(),
      spent: item.totalSpent.toString()
    }));
  }

  async scanState(): Promise<{
    readonly tipHeight: number | null;
    readonly maxScannedHeight: number | null;
    readonly fullyScannedHeight: number | null;
  }> {
    const page = await this.wallet.getHistory({ accountId: this.accountId, limit: 1 });
    return {
      tipHeight: page.scan.tipHeight,
      maxScannedHeight: page.scan.maxScannedHeight,
      fullyScannedHeight: page.scan.fullyScannedHeight
    };
  }

  async send(memo: string, amountZat: bigint, to: string, idempotencyKey: string): Promise<void> {
    const task = this.sendQueue.then(async () => {
      const payments = [{ to, amount: amountZat, memo: { text: memo } }] as const;
      const proposal = await this.wallet.propose({
        accountId: this.accountId,
        payments,
        idempotencyKey
      });
      await this.wallet.send({ proposal });
    });
    this.sendQueue = task.catch(() => undefined);
    await task;
  }

  async close(): Promise<void> {
    await this.wallet.close().catch(() => undefined);
  }
}
