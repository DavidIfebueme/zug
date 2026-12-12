import { loadConfig } from "./src/config.js";
import { WalletService } from "./src/wallet.js";

const config = loadConfig();
const wallet = await WalletService.open(config);

console.log("vault", wallet.address);
await wallet.send(
  "fund|nu8-test",
  2_000_000n,
  "utest1dmax7dx46nvzfj7vnwxcfmam823c8xgu67ktsqkvatwpjv666gattxm4cg93uj7d7wjsc0y5955sce5awywq43ursg5cfqcslcf9w6l8",
  "fund-nu8-test"
);
console.log("funded");
await wallet.close();
