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
  type Payment,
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

export interface WalletAccount {
  readonly accountId: string;
  readonly accountIndex: number;
  readonly address: string;
  readonly ufvk: string;
}

export interface WalletPayment {
  readonly to: string;
  readonly amountZat: bigint;
  readonly memo: string | null;
}

export interface WalletGateway {
  sync(): Promise<void>;
  balance(accountId: string): Promise<{ readonly spendable: bigint; readonly total: bigint }>;
  history(accountId: string, limit?: number): Promise<readonly WalletHistory[]>;
  send(
    accountId: string,
    memo: string,
    amountZat: bigint,
    to: string,
    idempotencyKey: string
  ): Promise<string | null>;
  sendPayments(
    accountId: string,
    payments: readonly WalletPayment[],
    idempotencyKey: string
  ): Promise<string | null>;
}

const IRONWOOD_ADDRESS_REQUEST = {
  format: "unified",
  transparent: "omit",
  sapling: "omit",
  ironwood: "require"
} as const;

export class WalletService {
  private sendQueue: Promise<void> = Promise.resolve();
  private readonly attached = new Set<string>();

  private constructor(
    private readonly wallet: WalletClient,
    private readonly light: LightClient,
    private readonly config: Config,
    readonly defaultAccount: WalletAccount
  ) {
    this.attached.add(defaultAccount.accountId);
  }

  private async describeAccount(
    account: AccountRecord,
    signer: MemorySigner
  ): Promise<WalletAccount> {
    const accountIndex = account.accountIndex;
    if (accountIndex === null) throw new Error("Account has no derivation index");
    const descriptor = await signer.getAccount({
      network: this.wallet.network,
      selector: { kind: "derived", accountIndex }
    });
    let ufvk: string;
    try {
      ufvk = await viewing.export({
        account: descriptor,
        format: "ufvk",
        acknowledge: "discloses-viewing-authority"
      });
    } finally {
      await descriptor.viewing.dispose();
    }
    const record = await this.wallet.addresses.at({
      accountId: account.id,
      request: IRONWOOD_ADDRESS_REQUEST,
      index: diversifierIndex(BigInt(this.config.addressIndex))
    });
    return {
      accountId: account.id,
      accountIndex,
      address: record.address,
      ufvk
    };
  }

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
    const existing = accounts.find((item) => item.name === "zug") ?? accounts[0];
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
    const defaultAccount = await new WalletService(wallet, light, config, {
      accountId: account.id,
      accountIndex: 0,
      address: "",
      ufvk: ""
    }).describeAccount(account, signer);
    return new WalletService(wallet, light, config, defaultAccount);
  }

  async createAccount(gameId: string): Promise<WalletAccount> {
    const tip = await this.light.getTip();
    const birthday = await resolveBirthday({
      light: this.light,
      firstScanHeight: tip.height
    });
    const created = await this.wallet.accounts.create({
      mnemonic: this.config.mnemonic,
      name: `game:${gameId}`,
      birthday
    });
    await this.wallet.accounts.attachSigner({
      accountId: created.account.id,
      signer: created.signer
    });
    this.attached.add(created.account.id);
    return await this.describeAccount(created.account, created.signer);
  }

  private async ensureSigner(accountId: string): Promise<void> {
    if (this.attached.has(accountId)) return;
    const id = accountId as AccountId;
    const record = await this.wallet.accounts.get({ accountId: id });
    if (record === null) throw new Error("Wallet account not found");
    if (!record.signerAttached) {
      const signer = await this.wallet.accounts.restoreSigner({
        accountId: id,
        mnemonic: this.config.mnemonic
      });
      await this.wallet.accounts.attachSigner({ accountId: id, signer });
    }
    this.attached.add(accountId);
  }

  async removeAccount(accountId: string): Promise<void> {
    await this.wallet.accounts.remove({
      accountId: accountId as AccountId,
      acknowledge: "deletes-local-history"
    });
    this.attached.delete(accountId);
  }

  async sync(): Promise<void> {
    await this.wallet.sync();
  }

  async tip(): Promise<number> {
    const tip = await this.light.getTip();
    return tip.height;
  }

  async balance(accountId: string): Promise<{ readonly spendable: bigint; readonly total: bigint }> {
    const balance = await this.wallet.getBalance({ accountId: accountId as AccountId });
    const amounts = balance.amounts;
    if (amounts === null) return { spendable: 0n, total: 0n };
    return {
      spendable: amounts.ironwood.spendable,
      total: amounts.ironwood.total
    };
  }

  async history(accountId: string, limit = 100): Promise<readonly WalletHistory[]> {
    const page = await this.wallet.getHistory({ accountId: accountId as AccountId, limit });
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

  async sendPayments(
    accountId: string,
    payments: readonly WalletPayment[],
    idempotencyKey: string
  ): Promise<string | null> {
    const [first, ...rest] = payments;
    if (first === undefined) throw new Error("At least one payment is required");
    const toSdkPayment = (payment: WalletPayment): Payment => ({
      to: payment.to,
      amount: payment.amountZat,
      ...(payment.memo === null ? {} : { memo: { text: payment.memo } })
    });
    const sdkPayments = [toSdkPayment(first), ...rest.map(toSdkPayment)] as [
      Payment,
      ...Payment[]
    ];
    let txid: string | null = null;
    const task = this.sendQueue.then(async () => {
      await this.ensureSigner(accountId);
      const proposal = await this.wallet.propose({
        accountId: accountId as AccountId,
        payments: sdkPayments,
        idempotencyKey
      });
      const pending = await this.wallet.send({ proposal });
      const state = await pending.snapshot();
      const firstStep = state.steps[0];
      txid = firstStep?.txid === null || firstStep?.txid === undefined
        ? null
        : String(firstStep.txid);
    });
    this.sendQueue = task.catch(() => undefined);
    await task;
    return txid;
  }

  async send(
    accountId: string,
    memo: string,
    amountZat: bigint,
    to: string,
    idempotencyKey: string
  ): Promise<string | null> {
    return await this.sendPayments(accountId, [{ to, amountZat, memo }], idempotencyKey);
  }

  async close(): Promise<void> {
    await this.wallet.close().catch(() => undefined);
  }
}
