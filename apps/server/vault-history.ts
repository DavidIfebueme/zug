import { loadConfig } from "./src/config.js";
import { WalletService } from "./src/wallet.js";

const config = loadConfig();
const wallet = await WalletService.open(config);
console.log("vault", wallet.address);
console.log("balance", await wallet.balance());
console.log(
  "history",
  JSON.stringify(await wallet.rawHistory(8), (_key, value) =>
    typeof value === "bigint" ? value.toString() : value
  )
);
await wallet.close();
