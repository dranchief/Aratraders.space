import { Keypair, Transaction, VersionedTransaction } from '@solana/web3.js';

/**
 * Browser-safe ESM replacement for `@coral-xyz/anchor/dist/cjs/nodewallet`.
 * Avoids Node-only `require("fs")` and `require("process")` pulled in by `gamba-core-v2`.
 */
export default class BrowserNodeWalletShim {
  readonly payer: Keypair;

  constructor(payer: Keypair) {
    this.payer = payer;
  }

  static local(): never {
    throw new Error('NodeWallet.local() is not supported in browser environments.');
  }

  async signTransaction<T extends Transaction | VersionedTransaction>(tx: T): Promise<T> {
    if (tx instanceof VersionedTransaction) {
      tx.sign([this.payer]);
    } else {
      tx.partialSign(this.payer);
    }
    return tx;
  }

  async signAllTransactions<T extends Transaction | VersionedTransaction>(txs: T[]): Promise<T[]> {
    return txs.map((tx) => {
      if (tx instanceof VersionedTransaction) {
        tx.sign([this.payer]);
      } else {
        tx.partialSign(this.payer);
      }
      return tx;
    });
  }

  get publicKey() {
    return this.payer.publicKey;
  }
}
